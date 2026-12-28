import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { load } from "cheerio";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { SITE_URL } from "@/lib/siteUrl";
import { parseBlogBody } from "@/lib/parseBlogBody";
import {
  canonicalTarget,
  classifyOrphanStatus,
  cleanTitleForMatching,
  describeContentLocation,
  extractPageScanSnapshot,
  extractRenderedHtmlLinks,
  findBestReverseMatchInSnapshot,
  normalizeInternalPath,
  phrasesForDestination,
  scoreContentRelevance,
  transformHtmlWithLink,
} from "@/lib/internalLinkingCore.mjs";
import {
  classifyDestination,
  ensureDestinationsBootstrapped,
  normalizeDestinationUrl,
  slugToTitle,
} from "@/lib/internalLinkingDestinations";

export const ORPHAN_THRESHOLDS_SETTING_KEY = "internal_linking_orphan_thresholds";
export const PUBLIC_CRAWL_CACHE_SETTING_KEY = "internal_linking_public_crawl_cache";
export const BLOG_LINKS_CACHE_SETTING_KEY = "internal_linking_blog_links_cache";
export const DEFAULT_ORPHAN_THRESHOLDS = {
  lowIncomingMax: 2,
  moderateIncomingMax: 5,
};

let directoryCache = null;
let directoryCacheExpiresAt = 0;
let staticLinksCache = null;
let staticLinksCacheExpiresAt = 0;
let blogLinksCache = null;
let publicCrawlCacheMemory = null;

export function invalidateOrphanDirectoryCache() {
  directoryCache = null;
  directoryCacheExpiresAt = 0;
  blogLinksCache = null;
  publicCrawlCacheMemory = null;
}

export async function getPublicCrawlCache(db = prisma) {
  if (publicCrawlCacheMemory) return publicCrawlCacheMemory;
  try {
    const row = await db.setting.findUnique({ where: { key: PUBLIC_CRAWL_CACHE_SETTING_KEY } });
    if (!row?.value) {
      return { updatedAt: null, lastCrawlStats: null, crawledPages: {} };
    }
    const parsed = JSON.parse(row.value);
    const cache = {
      updatedAt: parsed?.updatedAt || null,
      lastCrawlStats: parsed?.lastCrawlStats || null,
      crawledPages: parsed?.crawledPages && typeof parsed.crawledPages === "object" ? parsed.crawledPages : {},
    };
    publicCrawlCacheMemory = cache;
    return cache;
  } catch {
    return { updatedAt: null, lastCrawlStats: null, crawledPages: {} };
  }
}

async function savePublicCrawlCache(cache, db = prisma) {
  const payload = {
    updatedAt: new Date().toISOString(),
    lastCrawlStats: cache.lastCrawlStats || null,
    crawledPages: cache.crawledPages || {},
  };
  await db.setting.upsert({
    where: { key: PUBLIC_CRAWL_CACHE_SETTING_KEY },
    update: { value: JSON.stringify(payload) },
    create: { key: PUBLIC_CRAWL_CACHE_SETTING_KEY, value: JSON.stringify(payload) },
  });
  publicCrawlCacheMemory = payload;
  directoryCache = null;
  directoryCacheExpiresAt = 0;
  return payload;
}

export async function resetPublicCrawlCache(db = prisma) {
  const empty = { updatedAt: null, lastCrawlStats: null, crawledPages: {} };
  await db.setting.deleteMany({ where: { key: PUBLIC_CRAWL_CACHE_SETTING_KEY } });
  invalidateOrphanDirectoryCache();
  return empty;
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function runner() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, () => runner()));
  return results;
}

async function crawlSinglePublicPage(entry, { timeoutMs = 8000, retries = 1 } = {}) {
  const norm = normalizeDestinationUrl(entry.canonicalUrl || entry.path, SITE_URL);
  if (!norm.ok) {
    return {
      path: entry.path,
      status: "skipped",
      reason: norm.reason || "Disallowed or external URL",
      httpStatus: null,
      crawledAt: new Date().toISOString(),
    };
  }

  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(norm.canonicalUrl, {
        method: "GET",
        redirect: "follow",
        headers: {
          "User-Agent": "OracleEyeHospital-InternalLinkAudit/1.0 (+https://www.oracleeyehospital.com)",
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      const finalNorm = normalizeDestinationUrl(response.url || norm.canonicalUrl, SITE_URL);
      if (!finalNorm.ok) {
        return {
          path: norm.path,
          status: "skipped",
          reason: `Redirected off approved domain (${response.url})`,
          httpStatus: response.status,
          crawledAt: new Date().toISOString(),
        };
      }

      if (response.status >= 400) {
        if (response.status >= 500 && attempt < retries) {
          lastError = `HTTP ${response.status}`;
          continue;
        }
        return {
          path: norm.path,
          status: "failed",
          reason: `HTTP ${response.status}`,
          httpStatus: response.status,
          crawledAt: new Date().toISOString(),
        };
      }

      const contentType = String(response.headers.get("content-type") || "").toLowerCase();
      if (!contentType.includes("text/html") && !contentType.includes("application/xhtml")) {
        return {
          path: norm.path,
          status: "skipped",
          reason: `Non-HTML content (${contentType || "unknown"})`,
          httpStatus: response.status,
          crawledAt: new Date().toISOString(),
        };
      }

      const html = await response.text();
      const extracted = extractRenderedHtmlLinks(html, finalNorm.canonicalUrl, SITE_URL);

      return {
        path: norm.path,
        status: "ok",
        httpStatus: response.status,
        finalPath: stripTrailingSlashes(finalNorm.path),
        canonicalUrl: extracted.resolvedCanonical || finalNorm.canonicalUrl,
        isNoindex: Boolean(extracted.isNoindex),
        title: extracted.title || entry.title,
        contextOut: extracted.contextualOut,
        rawContextualCount: extracted.rawContextualCount,
        navOutCount: extracted.navOutPaths.length,
        footerOutCount: extracted.footerOutPaths.length,
        crawledAt: new Date().toISOString(),
      };
    } catch (error) {
      lastError = error?.name === "TimeoutError" ? `Request timed out after ${timeoutMs}ms` : String(error?.message || error);
      if (attempt < retries) continue;
    }
  }

  return {
    path: norm.path,
    status: "failed",
    reason: lastError || "Network fetch failed",
    httpStatus: null,
    crawledAt: new Date().toISOString(),
  };
}

export async function getPublicCrawlStatus() {
  const dir = await buildSitewideLinkDirectory();
  const crawlCache = await getPublicCrawlCache();
  const records = Object.values(crawlCache.crawledPages || {});
  const successfulPages = records.filter((r) => r.status === "ok").length;
  const failedPages = records.filter((r) => r.status === "failed").length;
  const skippedPages = records.filter((r) => r.status === "skipped").length;

  return {
    updatedAt: crawlCache.updatedAt,
    lastCrawlStats: crawlCache.lastCrawlStats,
    successfulPages,
    failedPages,
    skippedPages,
    processedUrls: records.length,
    scanCoverage: dir.scanCoverage,
  };
}

export async function runPublicHtmlCrawlBatch({
  offset = 0,
  batchSize = 15,
  forceRecrawl = false,
  concurrency = 4,
  reset = false,
} = {}) {
  await ensureDestinationsBootstrapped();

  if (reset) {
    await resetPublicCrawlCache();
  }

  const crawlCache = await getPublicCrawlCache();
  const crawledPages = { ...(crawlCache.crawledPages || {}) };

  const destinations = await prisma.internalDestination.findMany({
    where: {
      isPublished: true,
      seoPageId: null,
      postId: null,
    },
    orderBy: [{ inSitemap: "desc" }, { id: "asc" }],
  });

  // Only queue public pages on approved domain; if !forceRecrawl, include all so offset walks full list consistently,
  // or filter unscanned on client start. Better: queue every destination, and inside worker skip already "ok" unless forceRecrawl!
  const targets = destinations.filter((d) => {
    const norm = normalizeDestinationUrl(d.canonicalUrl || d.path, SITE_URL);
    return norm.ok;
  });

  const safeOffset = Math.max(0, Number(offset) || 0);
  const safeBatchSize = Math.min(25, Math.max(1, Number(batchSize) || 15));
  const slice = targets.slice(safeOffset, safeOffset + safeBatchSize);

  let batchSucceeded = 0;
  let batchFailed = 0;
  let batchSkipped = 0;
  const recentIssues = [];

  if (slice.length > 0) {
    const batchResults = await runPool(slice, concurrency, async (entry) => {
      const cleanPath = stripTrailingSlashes(entry.path);
      const existing = crawledPages[cleanPath];
      if (!forceRecrawl && existing && existing.status === "ok") {
        return existing;
      }
      return crawlSinglePublicPage(entry, { timeoutMs: 8000, retries: 1 });
    });

    for (const res of batchResults) {
      if (!res?.path) continue;
      crawledPages[stripTrailingSlashes(res.path)] = res;
      if (res.status === "ok") batchSucceeded += 1;
      else if (res.status === "failed") {
        batchFailed += 1;
        recentIssues.push({ path: res.path, status: "failed", reason: res.reason });
      } else {
        batchSkipped += 1;
        recentIssues.push({ path: res.path, status: "skipped", reason: res.reason });
      }
    }
  }

  const allRecords = Object.values(crawledPages);
  const successfulPages = allRecords.filter((r) => r.status === "ok").length;
  const failedPages = allRecords.filter((r) => r.status === "failed").length;
  const skippedPages = allRecords.filter((r) => r.status === "skipped").length;
  const nextOffset = safeOffset + slice.length;
  const done = nextOffset >= targets.length;

  const lastCrawlStats = {
    totalTargets: targets.length,
    processedUrls: allRecords.length,
    successfulPages,
    failedPages,
    skippedPages,
    lastCrawledAt: new Date().toISOString(),
  };

  await savePublicCrawlCache({
    crawledPages,
    lastCrawlStats,
  });

  const dir = await buildSitewideLinkDirectory({ forceRefresh: true });

  return {
    totalTargets: targets.length,
    processedCount: slice.length,
    nextOffset,
    done,
    batchSucceeded,
    batchFailed,
    batchSkipped,
    successfulPages,
    failedPages,
    skippedPages,
    recentIssues: recentIssues.slice(0, 10),
    scanCoverage: dir.scanCoverage,
    stats: dir.stats,
  };
}

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

function stripTrailingSlashes(rawPath) {
  const cleaned = String(rawPath || "/").replace(/\/+/g, "/").trim();
  if (!cleaned || cleaned === "/") return "/";
  return cleaned.replace(/\/+$/, "").toLowerCase() || "/";
}

export async function getOrphanThresholdSettings(db = prisma) {
  try {
    const row = await db.setting.findUnique({ where: { key: ORPHAN_THRESHOLDS_SETTING_KEY } });
    if (!row?.value) return { ...DEFAULT_ORPHAN_THRESHOLDS };
    const parsed = JSON.parse(row.value);
    const low = Number(parsed?.lowIncomingMax);
    const mod = Number(parsed?.moderateIncomingMax);
    const lowIncomingMax = Number.isInteger(low) && low >= 1 && low <= 10 ? low : DEFAULT_ORPHAN_THRESHOLDS.lowIncomingMax;
    const moderateIncomingMax =
      Number.isInteger(mod) && mod > lowIncomingMax && mod <= 30
        ? mod
        : Math.max(lowIncomingMax + 1, DEFAULT_ORPHAN_THRESHOLDS.moderateIncomingMax);
    return { lowIncomingMax, moderateIncomingMax };
  } catch {
    return { ...DEFAULT_ORPHAN_THRESHOLDS };
  }
}

export async function saveOrphanThresholdSettings({ lowIncomingMax, moderateIncomingMax }, db = prisma) {
  const low = Number(lowIncomingMax);
  const mod = Number(moderateIncomingMax);
  if (!Number.isInteger(low) || low < 1 || low > 10) {
    throw new Error("Low incoming link max must be between 1 and 10.");
  }
  if (!Number.isInteger(mod) || mod <= low || mod > 30) {
    throw new Error("Moderately linked max must be greater than low limit and at most 30.");
  }
  const value = JSON.stringify({ lowIncomingMax: low, moderateIncomingMax: mod });
  await db.setting.upsert({
    where: { key: ORPHAN_THRESHOLDS_SETTING_KEY },
    update: { value },
    create: { key: ORPHAN_THRESHOLDS_SETTING_KEY, value },
  });
  invalidateOrphanDirectoryCache();
  return { lowIncomingMax: low, moderateIncomingMax: mod };
}

function extractHrefsFromSourceCode(sourceText) {
  const found = [];
  const patterns = [
    /<(?:Link|a)\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/(?:Link|a)>/gi,
    /\bhref\s*:\s*["']([^"']+)["']/gi,
    /\bslug\s*:\s*["'](\/[^"']+)["']/gi,
  ];

  let m;
  while ((m = patterns[0].exec(sourceText)) !== null) {
    const anchor = String(m[2] || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    found.push({ href: m[1], anchorText: anchor.slice(0, 140) || m[1] });
  }
  while ((m = patterns[1].exec(sourceText)) !== null) {
    found.push({ href: m[1], anchorText: m[1] });
  }
  while ((m = patterns[2].exec(sourceText)) !== null) {
    found.push({ href: m[1], anchorText: m[1] });
  }
  return found;
}

function mapFileToRoutePath(absFile, appRoot) {
  const rel = path.relative(appRoot, absFile).replace(/\\/g, "/");
  const segments = rel.split("/");
  segments.pop(); // filename
  const publicSegs = segments.filter((s) => !(s.startsWith("(") && s.endsWith(")")));
  if (publicSegs.some((s) => s.startsWith("[") || s === "admin" || s === "api")) return null;
  const route = publicSegs.length ? `/${publicSegs.join("/")}` : "/";
  const lower = route.toLowerCase();
  if (lower === "/login" || lower.startsWith("/admin") || lower.startsWith("/api")) return null;
  return stripTrailingSlashes(route);
}

function getStaticAndNavLinks() {
  const now = Date.now();
  if (staticLinksCache && now < staticLinksCacheExpiresAt) {
    return staticLinksCache;
  }

  const navLinks = [];
  const footerLinks = [];
  const contextualStaticEdges = [];
  const scannedStaticRoutes = new Set();

  const readSafe = (filePath) => {
    try {
      return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
    } catch {
      return "";
    }
  };

  // 1. Header navigation links
  const headerCode = readSafe(path.join(process.cwd(), "src", "components", "Header.jsx"));
  if (headerCode) {
    for (const item of extractHrefsFromSourceCode(headerCode)) {
      const norm = normalizeDestinationUrl(item.href, SITE_URL);
      if (!norm.ok) continue;
      navLinks.push({
        sourcePath: "/__header_nav__",
        sourceTitle: "Global Header Navigation",
        sourceUrl: SITE_URL,
        sourceType: "navigation",
        linkContext: "navigation",
        targetPath: stripTrailingSlashes(norm.path),
        href: norm.canonicalUrl,
        anchorText: item.anchorText || norm.path,
        contentSection: "Header Menu",
      });
    }
  }

  // 2. Footer links
  const footerCode = readSafe(path.join(process.cwd(), "src", "components", "Footer.jsx"));
  if (footerCode) {
    for (const item of extractHrefsFromSourceCode(footerCode)) {
      const norm = normalizeDestinationUrl(item.href, SITE_URL);
      if (!norm.ok) continue;
      footerLinks.push({
        sourcePath: "/__footer_nav__",
        sourceTitle: "Global Site Footer",
        sourceUrl: SITE_URL,
        sourceType: "footer",
        linkContext: "footer",
        targetPath: stripTrailingSlashes(norm.path),
        href: norm.canonicalUrl,
        anchorText: item.anchorText || norm.path,
        contentSection: "Footer Quick Links",
      });
    }
  }

  // 3. Homepage (HomeClient.jsx)
  const homeCode = readSafe(path.join(process.cwd(), "src", "app", "HomeClient.jsx"));
  if (homeCode) {
    scannedStaticRoutes.add("/");
    for (const item of extractHrefsFromSourceCode(homeCode)) {
      const norm = normalizeDestinationUrl(item.href, SITE_URL);
      if (!norm.ok) continue;
      const targetPath = stripTrailingSlashes(norm.path);
      if (targetPath === "/") continue;
      contextualStaticEdges.push({
        sourcePath: "/",
        sourceTitle: "Oracle Eye Hospital — Home",
        sourceUrl: SITE_URL,
        sourceType: "homepage",
        linkContext: "contextual",
        targetPath,
        href: norm.canonicalUrl,
        anchorText: item.anchorText || norm.path,
        contentSection: "Homepage Content",
      });
    }
  }

  // 4. Static App Router page files (Services, Doctors, Code SEO pages, Info pages)
  const appRoot = path.join(process.cwd(), "src", "app");
  if (fs.existsSync(appRoot)) {
    const walk = (dir) => {
      let entries = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === "admin" || entry.name === "api" || entry.name.startsWith("_")) continue;
          walk(full);
        } else if (/^page\.(jsx?|tsx?)$/.test(entry.name)) {
          const routePath = mapFileToRoutePath(full, appRoot);
          if (!routePath) continue;
          scannedStaticRoutes.add(routePath);
          const code = readSafe(full);
          if (!code) continue;
          const sourceType = routePath === "/"
            ? "homepage"
            : classifyDestination({ path: routePath });
          const sourceTitle = slugToTitle(routePath);
          for (const item of extractHrefsFromSourceCode(code)) {
            const norm = normalizeDestinationUrl(item.href, SITE_URL);
            if (!norm.ok) continue;
            const targetPath = stripTrailingSlashes(norm.path);
            if (targetPath === routePath) continue;
            contextualStaticEdges.push({
              sourcePath: routePath,
              sourceTitle,
              sourceUrl: routePath === "/" ? SITE_URL : `${SITE_URL}${routePath}`,
              sourceType,
              linkContext: "contextual",
              targetPath,
              href: norm.canonicalUrl,
              anchorText: item.anchorText || norm.path,
              contentSection: "Page Template Content",
            });
          }
        }
      }
    };
    walk(appRoot);
  }

  staticLinksCache = {
    navLinks,
    footerLinks,
    contextualStaticEdges,
    scannedStaticRoutes,
  };
  staticLinksCacheExpiresAt = now + 5 * 60 * 1000;
  return staticLinksCache;
}

function getBlogLocations(post) {
  const locations = [];
  const structured =
    post.fullContent &&
    typeof post.fullContent === "object" &&
    (Boolean(post.fullContent.introduction) ||
      (Array.isArray(post.fullContent.sections) && post.fullContent.sections.length > 0))
      ? post.fullContent
      : null;

  if (structured) {
    if (typeof structured.introduction === "string" && structured.introduction.trim()) {
      locations.push({
        location: { kind: "blog_intro" },
        sectionName: "Introduction",
        html: structured.introduction,
      });
    }
    const sections = Array.isArray(structured.sections) ? structured.sections : [];
    sections.forEach((sec, sIdx) => {
      const heading = String(sec?.heading || `Section #${sIdx + 1}`).trim();
      const blocks = Array.isArray(sec?.content) ? sec.content : [];
      blocks.forEach((blk, bIdx) => {
        if (blk?.type === "bullets" && Array.isArray(blk.items)) {
          blk.items.forEach((itemHtml, iIdx) => {
            if (typeof itemHtml === "string" && itemHtml.trim()) {
              locations.push({
                location: { kind: "blog_section_bullet", sectionIndex: sIdx, blockIndex: bIdx, itemIndex: iIdx },
                sectionName: `${heading} (Bullet #${iIdx + 1})`,
                html: itemHtml,
              });
            }
          });
        } else if (typeof blk?.text === "string" && blk.text.trim()) {
          locations.push({
            location: { kind: "blog_section", sectionIndex: sIdx, blockIndex: bIdx },
            sectionName: heading,
            html: blk.text,
          });
        }
      });
    });
  } else if (post.body) {
    const parsedBlocks = parseBlogBody(post.body);
    if (parsedBlocks.length > 0) {
      parsedBlocks.forEach((blk, idx) => {
        const html = blk.html || blk.text || (Array.isArray(blk.items) ? blk.items.map((x) => `<p>${x}</p>`).join("") : "");
        if (html) {
          locations.push({
            location: { kind: "blog_body_block", blockIndex: idx },
            sectionName: blk.heading || `Article Block #${idx + 1}`,
            html,
          });
        }
      });
    } else {
      locations.push({
        location: { kind: "blog_body" },
        sectionName: "Article Body",
        html: post.body,
      });
    }
  }

  const faqs = Array.isArray(post.faqs) ? post.faqs : [];
  faqs.forEach((faq, fIdx) => {
    if (typeof faq?.answer === "string" && faq.answer.trim()) {
      locations.push({
        location: { kind: "blog_faq", faqIndex: fIdx },
        sectionName: `FAQ #${fIdx + 1}`,
        html: faq.answer,
      });
    }
  });

  return locations;
}

async function getPublishedBlogLinkData(cachedSettingRow = null) {
  if (blogLinksCache && Date.now() < (blogLinksCache.expiresAt || 0)) {
    return blogLinksCache;
  }

  const agg = await prisma.post.aggregate({
    where: { type: "BLOG", published: true },
    _count: { id: true },
    _max: { updatedAt: true },
  });
  const cacheSig = `${agg._count.id}:${agg._max.updatedAt ? new Date(agg._max.updatedAt).getTime() : 0}`;

  if (cachedSettingRow?.value) {
    try {
      const persisted = JSON.parse(cachedSettingRow.value);
      if (persisted?.cacheSig === cacheSig && Array.isArray(persisted.blogEdges)) {
        blogLinksCache = {
          cacheSig,
          totalBlogs: persisted.totalBlogs ?? agg._count.id,
          blogEdges: persisted.blogEdges,
          expiresAt: Date.now() + 2 * 60 * 1000,
        };
        return blogLinksCache;
      }
    } catch {
      // ignore corrupted cache row
    }
  }

  const posts = await prisma.post.findMany({
    where: { type: "BLOG", published: true },
    select: {
      id: true,
      slug: true,
      title: true,
      body: true,
      fullContent: true,
      faqs: true,
    },
  });

  const blogEdges = [];
  for (const post of posts) {
    const sourcePath = stripTrailingSlashes(`/blog/${post.slug}`);
    const sourceUrl = `${SITE_URL}${sourcePath}`;
    const locations = getBlogLocations(post);
    for (const loc of locations) {
      const htmlStr = String(loc.html || "");
      if (!htmlStr.toLowerCase().includes("<a")) continue;
      const $ = load(htmlStr, null, false);
      $("a").each((_, el) => {
        const href = String($(el).attr("href") || "").trim();
        if (!href || href.startsWith("#") || /^(mailto:|tel:|sms:|javascript:)/i.test(href)) return;
        const targetPath = normalizeInternalPath(href, SITE_URL);
        if (!targetPath) return;
        const cleanTarget = stripTrailingSlashes(targetPath);
        if (cleanTarget === sourcePath) return;
        blogEdges.push({
          sourcePath,
          sourceTitle: post.title,
          sourceUrl,
          sourceType: "blog",
          postId: post.id,
          linkContext: "contextual",
          targetPath: cleanTarget,
          href,
          anchorText: $(el).text().trim() || cleanTarget,
          contentSection: loc.sectionName,
        });
      });
    }
  }

  const payload = { cacheSig, totalBlogs: posts.length, blogEdges };
  prisma.setting
    .upsert({
      where: { key: BLOG_LINKS_CACHE_SETTING_KEY },
      update: { value: JSON.stringify(payload) },
      create: { key: BLOG_LINKS_CACHE_SETTING_KEY, value: JSON.stringify(payload) },
    })
    .catch(() => {});

  blogLinksCache = { ...payload, expiresAt: Date.now() + 2 * 60 * 1000 };
  return blogLinksCache;
}

const KNOWN_ALIAS_GROUPS = [
  ["/cashless-facility", "/cashlessfacility"],
  ["/cataract-service", "/services/cataract-service", "/services/cataract"],
  ["/cornea-refractive-service", "/services/cornea-refractive-service", "/services/cornea-refractive"],
  ["/computer-vision-syndrome", "/services/computer-vision-syndrome"],
  ["/dry-eyes-clinic", "/services/dry-eyes-clinic", "/services/dry-eyes"],
  ["/contact-lens-service", "/services/contact-lens-service", "/services/contact-lens"],
  ["/myopia-clinic", "/services/myopia-clinic", "/services/myopia"],
  ["/pediatric-eye-service", "/services/pediatric-eye-service", "/services/pediatric-eye"],
  ["/orthoptics-service", "/services/orthoptics-service", "/services/orthoptics"],
  ["/vitreoretinal-service", "/services/vitreoretinal-service", "/services/vitreoretinal"],
  ["/glaucoma-service", "/services/glaucoma-service", "/services/glaucoma"],
  ["/girjesh-kain", "/doctors/girjesh-kain"],
  ["/rachana", "/doctors/rachana"],
  ["/ramesh-kumar", "/doctors/ramesh-kumar"],
  ["/sujata-tomar", "/doctors/sujata-tomar"],
];

const ALIAS_CANONICAL_LOOKUP = new Map();
for (const group of KNOWN_ALIAS_GROUPS) {
  for (const p of group) {
    ALIAS_CANONICAL_LOOKUP.set(p, group);
  }
}

export async function buildSitewideLinkDirectory({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && directoryCache && now < directoryCacheExpiresAt) {
    return directoryCache;
  }

  const destSelect = {
    id: true,
    canonicalUrl: true,
    path: true,
    slug: true,
    title: true,
    keywords: true,
    category: true,
    sourceType: true,
    seoPageId: true,
    postId: true,
    doctorId: true,
    inSitemap: true,
    isPublished: true,
    isIndexable: true,
    isEligible: true,
    validationStatus: true,
    httpStatus: true,
    needsReview: true,
    reviewReason: true,
    lastSyncedAt: true,
    updatedAt: true,
  };

  // Run in two compact waves to minimize round-trips without exhausting DB pool
  let [destinations, seoPages, edgeGroups, suggestionGroups] = await Promise.all([
    prisma.internalDestination.findMany({ select: destSelect }),
    prisma.seoPage.findMany({
      select: {
        id: true,
        slug: true,
        status: true,
        noindex: true,
        h1Title: true,
        canonicalUrl: true,
        keywords: true,
        updatedAt: true,
        internalLinkMetric: { select: { inboundLinks: true, outboundLinks: true, lastScannedAt: true } },
      },
    }),
    prisma.internalLinkEdge.groupBy({
      by: ["sourcePageId", "targetPageId", "destinationId"],
      _count: { id: true },
    }),
    prisma.internalLinkSuggestion.groupBy({
      by: ["destinationId", "targetPageId", "sourcePageId", "status"],
      where: { status: { in: ["pending", "applied"] } },
      _count: { id: true },
    }),
  ]);

  if (destinations.length === 0) {
    await ensureDestinationsBootstrapped();
    destinations = await prisma.internalDestination.findMany({ select: destSelect });
  }

  const [openIssuesCount, doctors, completedFullScan, settingRows] = await Promise.all([
    prisma.internalLinkIssue.count({ where: { status: "open" } }),
    prisma.doctor.findMany({
      where: { active: true },
      select: { id: true, name: true, profileHref: true },
    }),
    prisma.internalLinkScan.findFirst({
      where: { status: "completed", isFull: true },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    }),
    prisma.setting.findMany({
      where: {
        key: {
          in: [
            ORPHAN_THRESHOLDS_SETTING_KEY,
            PUBLIC_CRAWL_CACHE_SETTING_KEY,
            BLOG_LINKS_CACHE_SETTING_KEY,
          ],
        },
      },
    }),
  ]);

  const settingsByKey = new Map(settingRows.map((r) => [r.key, r]));

  let thresholds = { ...DEFAULT_ORPHAN_THRESHOLDS };
  try {
    const tRow = settingsByKey.get(ORPHAN_THRESHOLDS_SETTING_KEY);
    if (tRow?.value) {
      const parsed = JSON.parse(tRow.value);
      const low = Number(parsed?.lowIncomingMax);
      const mod = Number(parsed?.moderateIncomingMax);
      const lowIncomingMax = Number.isInteger(low) && low >= 1 && low <= 10 ? low : DEFAULT_ORPHAN_THRESHOLDS.lowIncomingMax;
      const moderateIncomingMax =
        Number.isInteger(mod) && mod > lowIncomingMax && mod <= 30
          ? mod
          : Math.max(lowIncomingMax + 1, DEFAULT_ORPHAN_THRESHOLDS.moderateIncomingMax);
      thresholds = { lowIncomingMax, moderateIncomingMax };
    }
  } catch {
    thresholds = { ...DEFAULT_ORPHAN_THRESHOLDS };
  }

  let crawlCache = { updatedAt: null, lastCrawlStats: null, crawledPages: {} };
  try {
    const cRow = settingsByKey.get(PUBLIC_CRAWL_CACHE_SETTING_KEY);
    if (cRow?.value) {
      const parsed = JSON.parse(cRow.value);
      crawlCache = {
        updatedAt: parsed?.updatedAt || null,
        lastCrawlStats: parsed?.lastCrawlStats || null,
        crawledPages: parsed?.crawledPages && typeof parsed.crawledPages === "object" ? parsed.crawledPages : {},
      };
      publicCrawlCacheMemory = crawlCache;
    }
  } catch {
    // keep empty crawlCache
  }

  const blogData = await getPublishedBlogLinkData(settingsByKey.get(BLOG_LINKS_CACHE_SETTING_KEY) || null);

  const staticData = getStaticAndNavLinks();
  const crawledPagesMap = crawlCache?.crawledPages || {};

  // Build unified page directory keyed by normalized lowercase path
  const pageByPath = new Map();
  const pageByDestId = new Map();
  const pageBySeoId = new Map();

  for (const dest of destinations) {
    const cleanPath = stripTrailingSlashes(dest.path);
    const row = {
      key: `dest-${dest.id}`,
      destinationId: dest.id,
      seoPageId: dest.seoPageId ?? null,
      postId: dest.postId ?? null,
      doctorId: dest.doctorId ?? null,
      title: dest.title || slugToTitle(cleanPath),
      path: cleanPath,
      slug: dest.slug || "",
      canonicalUrl: dest.canonicalUrl,
      keywords: dest.keywords || "",
      pageType: dest.category || "other",
      sourceType: dest.sourceType || "sitemap_only",
      editableSource: Boolean(dest.seoPageId),
      isPublished: Boolean(dest.isPublished),
      status: dest.isPublished ? "published" : "draft",
      isIndexable: Boolean(dest.isIndexable),
      isEligible: Boolean(dest.isEligible),
      validationStatus: dest.validationStatus || "verified",
      httpStatus: dest.httpStatus ?? null,
      needsReview: Boolean(dest.needsReview),
      reviewReason: dest.reviewReason || null,
      inSitemap: Boolean(dest.inSitemap),
      lastScannedAt: dest.lastSyncedAt || null,
      updatedAt: dest.updatedAt,
    };
    pageByPath.set(cleanPath, row);
    pageByDestId.set(dest.id, row);
    if (row.seoPageId) pageBySeoId.set(row.seoPageId, row);
  }

  for (const seo of seoPages) {
    const norm = normalizeDestinationUrl(seo.slug, SITE_URL);
    const cleanPath = norm.ok ? stripTrailingSlashes(norm.path) : stripTrailingSlashes(`/${seo.slug}`);
    const existing = pageBySeoId.get(seo.id) || pageByPath.get(cleanPath);
    const isPublished = seo.status === "published";
    const isIndexable = !seo.noindex;
    const isEligible = Boolean(isPublished && isIndexable && canonicalTarget(seo, SITE_URL));
    if (existing) {
      existing.seoPageId = seo.id;
      existing.editableSource = true;
      existing.status = seo.status;
      existing.isPublished = isPublished;
      existing.isIndexable = isIndexable;
      existing.isEligible = isEligible;
      existing.title = seo.h1Title || existing.title;
      existing.keywords = seo.keywords || existing.keywords;
      existing.updatedAt = seo.updatedAt;
      existing.lastScannedAt = seo.internalLinkMetric?.lastScannedAt || existing.lastScannedAt;
      pageBySeoId.set(seo.id, existing);
    } else {
      const created = {
        key: `seo-${seo.id}`,
        destinationId: null,
        seoPageId: seo.id,
        postId: null,
        doctorId: null,
        title: seo.h1Title || slugToTitle(cleanPath),
        path: cleanPath,
        slug: seo.slug,
        canonicalUrl: seo.canonicalUrl || (norm.ok ? norm.canonicalUrl : `${SITE_URL}${cleanPath}`),
        keywords: seo.keywords || "",
        pageType: classifyDestination({ path: cleanPath, title: seo.h1Title || "", sourceType: "db_seo_page", seoPage: seo }),
        sourceType: "db_seo_page",
        editableSource: true,
        isPublished,
        status: seo.status,
        isIndexable,
        isEligible,
        validationStatus: isEligible ? "verified" : isPublished ? (isIndexable ? "canonical_mismatch" : "noindex") : "unpublished",
        httpStatus: null,
        needsReview: false,
        reviewReason: null,
        inSitemap: false,
        lastScannedAt: seo.internalLinkMetric?.lastScannedAt || null,
        updatedAt: seo.updatedAt,
      };
      pageByPath.set(cleanPath, created);
      pageBySeoId.set(seo.id, created);
    }
  }

  // Flag duplicate titles & canonical / route alias conflicts
  const titleMap = new Map();
  for (const page of pageByPath.values()) {
    if (!page.isPublished || !page.isIndexable) continue;
    const normTitle = cleanTitleForMatching(page.title).toLowerCase();
    if (normTitle.length >= 8) {
      if (!titleMap.has(normTitle)) titleMap.set(normTitle, []);
      titleMap.get(normTitle).push(page);
    }
  }

  for (const page of pageByPath.values()) {
    const conflicts = [];
    if (page.validationStatus === "canonical_mismatch") {
      conflicts.push("Canonical URL does not match page slug.");
    }
    const normTitle = cleanTitleForMatching(page.title).toLowerCase();
    const sameTitlePages = titleMap.get(normTitle) || [];
    if (sameTitlePages.length > 1) {
      const others = sameTitlePages.filter((p) => p.path !== page.path).map((p) => p.path);
      if (others.length) {
        conflicts.push(`Duplicate title with: ${others.slice(0, 2).join(", ")}`);
      }
    }
    const aliasGroup = ALIAS_CANONICAL_LOOKUP.get(page.path);
    if (aliasGroup) {
      const activeAliases = aliasGroup.filter((p) => p !== page.path && pageByPath.get(p)?.isEligible);
      if (activeAliases.length) {
        conflicts.push(`Duplicate alias route exists (${activeAliases.join(", ")})`);
      }
    }
    page.conflictWarning = conflicts.length ? conflicts.join(" · ") : null;
  }

  // Initialize link graph accumulators
  const contextualInByPath = new Map();
  const contextualOutByPath = new Map();
  const navInByPath = new Map();
  const uniqueContextSourcesByTarget = new Map();
  const uniqueContextTargetsBySource = new Map();
  const appliedSourcesByTarget = new Map();
  const seoMetaLookup = new Map(seoPages.map((p) => [p.id, p]));

  const pushInbound = (targetPath, item, isContextual) => {
    const map = isContextual ? contextualInByPath : navInByPath;
    if (!map.has(targetPath)) map.set(targetPath, []);
    map.get(targetPath).push(item);
    if (isContextual) {
      if (!uniqueContextSourcesByTarget.has(targetPath)) uniqueContextSourcesByTarget.set(targetPath, new Set());
      uniqueContextSourcesByTarget.get(targetPath).add(item.sourcePath);
    }
  };

  const pushOutbound = (sourcePath, item, isValidTarget) => {
    if (!contextualOutByPath.has(sourcePath)) contextualOutByPath.set(sourcePath, []);
    contextualOutByPath.get(sourcePath).push(item);
    if (isValidTarget) {
      if (!uniqueContextTargetsBySource.has(sourcePath)) uniqueContextTargetsBySource.set(sourcePath, new Set());
      uniqueContextTargetsBySource.get(sourcePath).add(item.targetPath);
    }
  };

  const resolveKnownPath = (rawTargetPath) => {
    const clean = stripTrailingSlashes(rawTargetPath);
    if (pageByPath.has(clean)) return clean;
    const aliasGroup = ALIAS_CANONICAL_LOOKUP.get(clean);
    if (aliasGroup) {
      for (const alt of aliasGroup) {
        if (pageByPath.has(alt)) return alt;
      }
    }
    return clean;
  };

  // Track pending & applied suggestion counts per destination using compact groupBy rows
  const pendingSuggestionsByTargetPath = new Map();
  let pendingSuggestionsCount = 0;
  for (const sug of suggestionGroups) {
    const count = sug._count?.id || 0;
    if (sug.status === "pending") pendingSuggestionsCount += count;

    const dest = sug.destinationId ? pageByDestId.get(sug.destinationId) : sug.targetPageId ? pageBySeoId.get(sug.targetPageId) : null;
    if (!dest) continue;
    const targetPath = dest.path;
    const srcPage = sug.sourcePageId ? pageBySeoId.get(sug.sourcePageId) : null;
    if (!srcPage) continue;

    if (sug.status === "pending") {
      if (!srcPage.isPublished || !srcPage.isIndexable) continue;
      if (!pendingSuggestionsByTargetPath.has(targetPath)) pendingSuggestionsByTargetPath.set(targetPath, []);
      pendingSuggestionsByTargetPath.get(targetPath).push({
        sourcePageId: sug.sourcePageId,
        sourceTitle: srcPage.title,
        sourcePath: srcPage.path,
        count,
      });
    } else if (sug.status === "applied") {
      if (!appliedSourcesByTarget.has(targetPath)) appliedSourcesByTarget.set(targetPath, new Set());
      appliedSourcesByTarget.get(targetPath).add(srcPage.path);
    }
  }

  // 1. Add DB SeoPage edges from compact groupBy (zero location JSON downloads)
  let internalLinksCount = 0;
  const rawDbEdgeCountsByTarget = new Map();
  for (const edge of edgeGroups) {
    const edgeCount = edge._count?.id || 0;
    internalLinksCount += edgeCount;
    const src = pageBySeoId.get(edge.sourcePageId);
    if (!src) continue;
    const rawTarget = edge.destinationId
      ? pageByDestId.get(edge.destinationId)
      : edge.targetPageId
      ? pageBySeoId.get(edge.targetPageId)
      : null;
    if (!rawTarget || rawTarget.path === src.path) continue;
    const targetPath = rawTarget.path;
    const isValidTarget = Boolean(rawTarget.isEligible);

    if (isValidTarget) {
      if (!uniqueContextSourcesByTarget.has(targetPath)) uniqueContextSourcesByTarget.set(targetPath, new Set());
      uniqueContextSourcesByTarget.get(targetPath).add(src.path);
      if (!uniqueContextTargetsBySource.has(src.path)) uniqueContextTargetsBySource.set(src.path, new Set());
      uniqueContextTargetsBySource.get(src.path).add(targetPath);
      rawDbEdgeCountsByTarget.set(targetPath, (rawDbEdgeCountsByTarget.get(targetPath) || 0) + edgeCount);
    }
  }

  // 2. Add Published Blog contextual edges
  const seenBlogPairs = new Set();
  for (const edge of blogData.blogEdges) {
    const targetPath = resolveKnownPath(edge.targetPath);
    if (!targetPath || targetPath === edge.sourcePath) continue;
    const destPage = pageByPath.get(targetPath);
    const isValidTarget = Boolean(!destPage || destPage.isEligible);
    const pairKey = `${edge.sourcePath}->${targetPath}`;
    const isDuplicateEdge = seenBlogPairs.has(pairKey);
    seenBlogPairs.add(pairKey);

    pushOutbound(
      edge.sourcePath,
      {
        targetPath,
        destinationTitle: destPage?.title || slugToTitle(targetPath),
        destinationUrl: destPage?.canonicalUrl || `${SITE_URL}${targetPath}`,
        destinationCategory: destPage?.pageType || "other",
        anchorText: edge.anchorText,
        contentSection: edge.contentSection,
        httpStatus: destPage?.httpStatus ?? null,
        validationStatus: destPage?.validationStatus || "verified",
        linkStatus: isValidTarget ? (isDuplicateEdge ? "Duplicate edge (same source)" : "Active (Blog)") : "Ineligible target",
        isDuplicateEdge,
      },
      isValidTarget
    );

    if (isValidTarget) {
      pushInbound(
        targetPath,
        {
          sourcePath: edge.sourcePath,
          sourceTitle: edge.sourceTitle,
          sourceUrl: edge.sourceUrl,
          sourceType: "blog",
          linkContext: "contextual",
          anchorText: edge.anchorText,
          contentSection: edge.contentSection,
          linkStatus: isDuplicateEdge ? "Duplicate edge (same source)" : "Active (Blog)",
          isDuplicateEdge,
        },
        true
      );
    }
  }

  // 3. Add Static Page contextual links + Doctor team links (skip static JSX if live HTML was crawled for that path)
  const staticPairs = new Set();
  const staticAndDoctorEdges = [...staticData.contextualStaticEdges].filter(
    (edge) => crawledPagesMap[edge.sourcePath]?.status !== "ok"
  );
  for (const doc of doctors) {
    if (!doc.profileHref) continue;
    if (crawledPagesMap["/doctor-team"]?.status === "ok") continue;
    const norm = normalizeDestinationUrl(doc.profileHref, SITE_URL);
    if (!norm.ok) continue;
    staticAndDoctorEdges.push({
      sourcePath: "/doctor-team",
      sourceTitle: "Doctor's Team",
      sourceUrl: `${SITE_URL}/doctor-team`,
      sourceType: "doctor",
      linkContext: "contextual",
      targetPath: stripTrailingSlashes(norm.path),
      href: norm.canonicalUrl,
      anchorText: doc.name,
      contentSection: "Doctor Directory Grid",
    });
  }

  for (const edge of staticAndDoctorEdges) {
    const targetPath = resolveKnownPath(edge.targetPath);
    if (!targetPath || targetPath === edge.sourcePath) continue;
    const destPage = pageByPath.get(targetPath);
    const isValidTarget = Boolean(!destPage || destPage.isEligible);
    const pairKey = `${edge.sourcePath}->${targetPath}`;
    const isDuplicateEdge = staticPairs.has(pairKey);
    staticPairs.add(pairKey);

    pushOutbound(
      edge.sourcePath,
      {
        targetPath,
        destinationTitle: destPage?.title || slugToTitle(targetPath),
        destinationUrl: destPage?.canonicalUrl || `${SITE_URL}${targetPath}`,
        destinationCategory: destPage?.pageType || "other",
        anchorText: edge.anchorText,
        contentSection: edge.contentSection,
        httpStatus: destPage?.httpStatus ?? null,
        validationStatus: destPage?.validationStatus || "verified",
        linkStatus: isValidTarget ? (isDuplicateEdge ? "Duplicate edge" : "Active (Static Page)") : "Ineligible target",
        isDuplicateEdge,
      },
      isValidTarget
    );

    if (isValidTarget) {
      pushInbound(
        targetPath,
        {
          sourcePath: edge.sourcePath,
          sourceTitle: edge.sourceTitle,
          sourceUrl: edge.sourceUrl,
          sourceType: edge.sourceType,
          linkContext: "contextual",
          anchorText: edge.anchorText,
          contentSection: edge.contentSection,
          linkStatus: isDuplicateEdge ? "Duplicate edge" : "Active (Static Page)",
          isDuplicateEdge,
        },
        true
      );
    }
  }

  // 3b. Add Production Crawled Public HTML contextual links (read-only link graph participation)
  const crawledPairs = new Set();
  for (const [srcPathRaw, crawlRec] of Object.entries(crawledPagesMap)) {
    if (!crawlRec || crawlRec.status !== "ok") continue;
    const srcPath = stripTrailingSlashes(srcPathRaw);
    const srcPage = pageByPath.get(srcPath);
    if (!srcPage || srcPage.seoPageId || srcPage.postId) continue;

    if (crawlRec.canonicalUrl) {
      const crawledCanonPath = normalizeInternalPath(crawlRec.canonicalUrl, SITE_URL);
      if (crawledCanonPath && stripTrailingSlashes(crawledCanonPath) !== srcPath && !srcPage.conflictWarning) {
        srcPage.conflictWarning = `Live HTML canonical points to ${crawledCanonPath}`;
      }
    }
    if (crawlRec.isNoindex && !srcPage.conflictWarning) {
      srcPage.conflictWarning = "Live HTML meta robots reports noindex";
    }

    for (const outItem of crawlRec.contextOut || []) {
      const targetPath = resolveKnownPath(outItem.targetPath);
      if (!targetPath || targetPath === srcPath) continue;
      const destPage = pageByPath.get(targetPath);
      const isValidTarget = Boolean(!destPage || destPage.isEligible);
      const pairKey = `${srcPath}->${targetPath}`;
      const isDuplicateEdge = crawledPairs.has(pairKey);
      crawledPairs.add(pairKey);

      pushOutbound(
        srcPath,
        {
          targetPath,
          destinationTitle: destPage?.title || slugToTitle(targetPath),
          destinationUrl: destPage?.canonicalUrl || `${SITE_URL}${targetPath}`,
          destinationCategory: destPage?.pageType || "other",
          anchorText: outItem.anchorText || targetPath,
          contentSection: outItem.section || "Rendered Body Content",
          httpStatus: destPage?.httpStatus ?? null,
          validationStatus: destPage?.validationStatus || "verified",
          linkStatus: isValidTarget
            ? (isDuplicateEdge ? "Duplicate edge" : "Active (Crawled HTML · Read-only)")
            : "Ineligible target",
          isDuplicateEdge,
        },
        isValidTarget
      );

      if (isValidTarget) {
        pushInbound(
          targetPath,
          {
            sourcePath: srcPath,
            sourceTitle: crawlRec.title || srcPage.title,
            sourceUrl: srcPage.canonicalUrl,
            sourceType: srcPage.pageType,
            linkContext: "contextual",
            anchorText: outItem.anchorText || targetPath,
            contentSection: outItem.section || "Rendered Body Content",
            linkStatus: isDuplicateEdge ? "Duplicate edge" : "Active (Crawled HTML · Read-only)",
            isDuplicateEdge,
          },
          true
        );
      }
    }
  }

  // 4. Add Header & Footer Navigation links (kept separate from contextual counts!)
  for (const edge of [...staticData.navLinks, ...staticData.footerLinks]) {
    const targetPath = resolveKnownPath(edge.targetPath);
    if (!targetPath) continue;
    pushInbound(
      targetPath,
      {
        sourcePath: edge.sourcePath,
        sourceTitle: edge.sourceTitle,
        sourceUrl: edge.sourceUrl,
        sourceType: edge.sourceType,
        linkContext: edge.linkContext,
        anchorText: edge.anchorText,
        contentSection: edge.contentSection,
        linkStatus: edge.linkContext === "navigation" ? "Sitewide Header Link" : "Sitewide Footer Link",
        isDuplicateEdge: false,
      },
      false
    );
  }

  // Assemble enriched entries & consistent coverage + dashboard stats
  const priorityOrder = { Critical: 0, High: 1, Medium: 2, Low: 3 };
  const pendingEntries = [];
  let totalPublishedPages = 0;
  let totalEligiblePublished = 0;
  let totalScannedPublished = 0;

  for (const page of pageByPath.values()) {
    const crawlRec = crawledPagesMap[page.path];
    const sourceWasScanned = Boolean(
      (page.seoPageId && seoMetaLookup.get(page.seoPageId)?.internalLinkMetric) ||
      page.sourceType === "blog" ||
      staticData.scannedStaticRoutes.has(page.path) ||
      crawlRec?.status === "ok"
    );
    if (crawlRec?.status === "ok" && crawlRec.crawledAt) {
      page.lastScannedAt = crawlRec.crawledAt;
      page.httpStatus = crawlRec.httpStatus ?? page.httpStatus;
    }
    page.crawlStatus = crawlRec?.status || (sourceWasScanned ? "db_or_static" : "not_crawled");
    page.crawlReason = crawlRec?.reason || null;
    page.sourceWasScanned = sourceWasScanned;

    if (page.isPublished) {
      totalPublishedPages += 1;
      if (page.isEligible) {
        totalEligiblePublished += 1;
        if (sourceWasScanned) totalScannedPublished += 1;
      }
    }
    pendingEntries.push(page);
  }

  const publishedSeoCount = seoPages.filter((p) => p.status === "published" && !p.noindex).length;
  const scannedSeoCount = seoPages.filter((p) => p.status === "published" && !p.noindex && p.internalLinkMetric).length;
  const crawlRecords = Object.values(crawledPagesMap);
  const crawledPublicSucceeded = crawlRecords.filter((r) => r.status === "ok").length;
  const crawledPublicFailed = crawlRecords.filter((r) => r.status === "failed").length;
  const crawledPublicSkipped = crawlRecords.filter((r) => r.status === "skipped").length;
  const sitemapOnlyUnscannedCount = pendingEntries.filter(
    (p) => p.isPublished && p.isEligible && !p.sourceWasScanned
  ).length;
  const coveragePercent = totalEligiblePublished
    ? Number(((totalScannedPublished / totalEligiblePublished) * 100).toFixed(1))
    : 0;
  const fullCoverage = Boolean(completedFullScan) && sitemapOnlyUnscannedCount === 0 && coveragePercent >= 95;

  const coverageLimitations = [];
  if (!completedFullScan || scannedSeoCount < publishedSeoCount) {
    coverageLimitations.push(`Only ${scannedSeoCount} of ${publishedSeoCount} published DB SEO pages have completed a content scan.`);
  }
  if (sitemapOnlyUnscannedCount > 0) {
    coverageLimitations.push(
      `${sitemapOnlyUnscannedCount} production URL(s) have not been HTML-crawled yet (${coveragePercent}% sitewide coverage). Run "Crawl Production HTML" for full site-wide link graph accuracy.`
    );
  }

  const scanCoverage = {
    fullCoverage,
    coveragePercent,
    totalEligiblePublished,
    totalScannedPublished,
    seoPagesScanned: scannedSeoCount,
    seoPagesTotal: publishedSeoCount,
    blogsScanned: blogData.totalBlogs,
    staticPagesScanned: staticData.scannedStaticRoutes.size,
    crawledPublicPages: crawledPublicSucceeded,
    crawlFailedPages: crawledPublicFailed,
    crawlSkippedPages: crawledPublicSkipped,
    lastCrawledAt: crawlCache?.updatedAt || null,
    navLinksCount: new Set(staticData.navLinks.map((n) => n.targetPath)).size,
    footerLinksCount: new Set(staticData.footerLinks.map((n) => n.targetPath)).size,
    sitemapOnlyUnscannedCount,
    limitations: coverageLimitations,
  };

  const allEntries = [];
  let totalOrphanPages = 0;
  let lowIncomingPages = 0;
  let moderatelyLinkedPages = 0;
  let wellLinkedPages = 0;
  let zeroOutgoingPages = 0;
  let unscannedOutgoingPages = 0;
  let totalIncomingLinks = 0;
  let totalOutgoingLinks = 0;
  let resolvedOrphanPages = 0;

  for (const page of pendingEntries) {
    const contextSources = uniqueContextSourcesByTarget.get(page.path);
    const contextTargets = uniqueContextTargetsBySource.get(page.path);
    const navItems = navInByPath.get(page.path) || [];
    const navFooterLinks = new Set(navItems.map((i) => `${i.linkContext}:${i.contentSection}`)).size;

    const inboundLinks = contextSources ? contextSources.size : 0;
    const outboundLinks = contextTargets ? contextTargets.size : 0;
    const rawInboundEdges = (contextualInByPath.get(page.path) || []).length + (rawDbEdgeCountsByTarget.get(page.path) || 0);
    const pendingList = pendingSuggestionsByTargetPath.get(page.path) || [];
    const availableOpportunities = pendingList.reduce((acc, item) => acc + (item.count || 1), 0);
    const appliedSources = appliedSourcesByTarget.get(page.path) || new Set();

    const orphan = classifyOrphanStatus({
      inboundLinks,
      navFooterLinks,
      isPublished: page.isPublished,
      isIndexable: page.isIndexable,
      isEligible: page.isEligible,
      scanCoverageComplete: fullCoverage,
      coveragePercent,
      lowIncomingMax: thresholds.lowIncomingMax,
      moderateIncomingMax: thresholds.moderateIncomingMax,
      category: page.pageType,
    });

    const hasManualInbound = contextSources
      ? [...contextSources].some((srcPath) => !appliedSources.has(srcPath))
      : false;
    const isResolvedOrphan = Boolean(
      page.isPublished &&
        page.isEligible &&
        inboundLinks >= 1 &&
        appliedSources.size >= 1 &&
        !hasManualInbound
    );

    if (page.isPublished) {
      if (page.isEligible) {
        totalIncomingLinks += inboundLinks;
        if (inboundLinks === 0) totalOrphanPages += 1;
        else if (inboundLinks <= thresholds.lowIncomingMax) lowIncomingPages += 1;
        else if (inboundLinks <= thresholds.moderateIncomingMax) moderatelyLinkedPages += 1;
        else wellLinkedPages += 1;

        if (isResolvedOrphan) resolvedOrphanPages += 1;
      }
      if (page.sourceWasScanned) {
        totalOutgoingLinks += outboundLinks;
        if (outboundLinks === 0) zeroOutgoingPages += 1;
      } else {
        unscannedOutgoingPages += 1;
      }
    }

    const uniqueSuggestedSources = [];
    const seenSuggestedPath = new Set();
    for (const s of pendingList) {
      if (seenSuggestedPath.has(s.sourcePath)) continue;
      seenSuggestedPath.add(s.sourcePath);
      uniqueSuggestedSources.push(s);
    }

    allEntries.push({
      ...page,
      inboundLinks,
      outboundLinks: page.sourceWasScanned ? outboundLinks : null,
      rawInboundEdges,
      navFooterLinks,
      orphanStatus: orphan,
      priority: orphan.priority,
      priorityRank: priorityOrder[orphan.priority] ?? 3,
      availableOpportunities,
      suggestedSourcePages: uniqueSuggestedSources.slice(0, 6),
      isResolvedOrphan,
      hasNavLink: navItems.some((n) => n.linkContext === "navigation"),
      hasFooterLink: navItems.some((n) => n.linkContext === "footer"),
    });
  }

  const orphanPercentage = totalEligiblePublished
    ? Number(((totalOrphanPages / totalEligiblePublished) * 100).toFixed(1))
    : 0;

  const stats = {
    totalPublishedPages,
    totalEligiblePublished,
    totalOrphanPages,
    lowIncomingPages,
    moderatelyLinkedPages,
    wellLinkedPages,
    zeroOutgoingPages,
    unscannedOutgoingPages,
    totalIncomingLinks,
    totalOutgoingLinks,
    orphanPercentage,
    resolvedOrphanPages,
  };

  const publishedSeoPages = seoPages.filter((p) => p.status === "published").length;
  const indexableSeoPages = seoPages.filter((p) => p.status === "published" && !p.noindex && canonicalTarget(p, SITE_URL)).length;

  const dashboardSummary = {
    publishedSeoPages,
    indexableSeoPages,
    eligibleDestinations: destinations.filter((d) => d.isEligible).length,
    totalDestinations: destinations.length,
    reviewFlaggedDestinations: destinations.filter((d) => d.needsReview).length,
    invalidDestinations: destinations.filter((d) => !d.isEligible).length,
    internalLinksCount,
    pendingSuggestionsCount,
    openIssuesCount,
    completedFullScan: Boolean(completedFullScan),
  };

  const result = {
    entries: allEntries,
    pageByKey: new Map(allEntries.map((e) => [e.key, e])),
    pageByPath: new Map(allEntries.map((e) => [e.path, e])),
    pageByDestId: new Map(allEntries.filter((e) => e.destinationId).map((e) => [e.destinationId, e])),
    pageBySeoId: new Map(allEntries.filter((e) => e.seoPageId).map((e) => [e.seoPageId, e])),
    contextualInByPath,
    contextualOutByPath,
    navInByPath,
    stats,
    dashboardSummary,
    thresholds,
    scanCoverage,
  };

  directoryCache = result;
  directoryCacheExpiresAt = Date.now() + 60 * 1000;
  return result;
}

export async function queryOrphanDirectory({
  search = "",
  status = "published",
  linkHealth = "all",
  pageType = "all",
  sort = "priority",
  page = 1,
  pageSize = 20,
  exportAll = false,
  forceRefresh = false,
} = {}) {
  const dir = await buildSitewideLinkDirectory({ forceRefresh });
  const { thresholds } = dir;
  const q = String(search || "").trim().toLowerCase();

  let filtered = dir.entries.filter((item) => {
    if (status === "published" && !item.isPublished) return false;
    if (status === "draft" && item.isPublished) return false;
    if (pageType && pageType !== "all" && item.pageType !== pageType) return false;

    if (linkHealth === "orphan") {
      if (!item.isPublished || !item.isEligible || item.inboundLinks !== 0) return false;
    } else if (linkHealth === "low") {
      if (!item.isPublished || !item.isEligible || item.inboundLinks < 1 || item.inboundLinks > thresholds.lowIncomingMax) {
        return false;
      }
    } else if (linkHealth === "moderate") {
      if (
        !item.isPublished ||
        !item.isEligible ||
        item.inboundLinks <= thresholds.lowIncomingMax ||
        item.inboundLinks > thresholds.moderateIncomingMax
      ) {
        return false;
      }
    } else if (linkHealth === "well") {
      if (!item.isPublished || !item.isEligible || item.inboundLinks <= thresholds.moderateIncomingMax) return false;
    } else if (linkHealth === "zero_outbound") {
      if (!item.isPublished || !item.sourceWasScanned || item.outboundLinks !== 0) return false;
    }

    if (q) {
      const hay = `${item.title} ${item.path} ${item.canonicalUrl} ${item.keywords || ""} ${item.pageType}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered = filtered.sort((a, b) => {
    if (sort === "inbound_asc") {
      return a.inboundLinks - b.inboundLinks || b.availableOpportunities - a.availableOpportunities || a.title.localeCompare(b.title);
    }
    if (sort === "inbound_desc") {
      return b.inboundLinks - a.inboundLinks || a.title.localeCompare(b.title);
    }
    if (sort === "outbound_asc") {
      const aOut = a.outboundLinks ?? 999999;
      const bOut = b.outboundLinks ?? 999999;
      return aOut - bOut || a.title.localeCompare(b.title);
    }
    if (sort === "updated_desc") {
      return new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime();
    }
    return (
      a.priorityRank - b.priorityRank ||
      Number(b.editableSource) - Number(a.editableSource) ||
      a.inboundLinks - b.inboundLinks ||
      b.availableOpportunities - a.availableOpportunities ||
      a.title.localeCompare(b.title)
    );
  });

  const total = filtered.length;
  const safePage = exportAll ? 1 : Math.max(1, Number(page) || 1);
  const safePageSize = exportAll ? Math.max(1, total) : Math.min(100, Math.max(1, Number(pageSize) || 20));
  const rows = exportAll ? filtered : filtered.slice((safePage - 1) * safePageSize, safePage * safePageSize);

  return {
    rows,
    pagination: {
      page: safePage,
      pageSize: safePageSize,
      total,
      totalPages: exportAll ? 1 : Math.max(1, Math.ceil(total / safePageSize)),
    },
    stats: dir.stats,
    thresholds: dir.thresholds,
    scanCoverage: dir.scanCoverage,
  };
}

export async function getPageLinkDetails(keyOrId) {
  const dir = await buildSitewideLinkDirectory();
  const raw = String(keyOrId || "").trim();
  let target = dir.pageByKey.get(raw) || null;
  if (!target && /^dest-(\d+)$/.test(raw)) {
    target = dir.pageByDestId.get(Number(RegExp.$1)) || null;
  } else if (!target && /^seo-(\d+)$/.test(raw)) {
    target = dir.pageBySeoId.get(Number(RegExp.$1)) || null;
  } else if (!target && /^\d+$/.test(raw)) {
    target = dir.pageByDestId.get(Number(raw)) || dir.pageBySeoId.get(Number(raw)) || null;
  }
  if (!target) return null;

  // Fetch detailed DB SeoPage edges & open issues on-demand only for this inspected page
  const edgeOrConditions = [];
  if (target.seoPageId) {
    edgeOrConditions.push({ sourcePageId: target.seoPageId });
    edgeOrConditions.push({ targetPageId: target.seoPageId });
  }
  if (target.destinationId) {
    edgeOrConditions.push({ destinationId: target.destinationId });
  }

  const [dbEdgesForPage, openIssuesForPage] = await Promise.all([
    edgeOrConditions.length
      ? prisma.internalLinkEdge.findMany({
          where: { OR: edgeOrConditions },
          select: { sourcePageId: true, targetPageId: true, destinationId: true, href: true, anchorText: true, location: true },
        })
      : [],
    target.seoPageId
      ? prisma.internalLinkIssue.findMany({
          where: { status: "open", sourcePageId: target.seoPageId },
          select: { sourcePageId: true, href: true, anchorText: true, location: true, reason: true },
        })
      : [],
  ]);

  const relatedSeoIds = new Set(dbEdgesForPage.map((e) => e.sourcePageId).filter(Boolean));
  if (target.seoPageId && openIssuesForPage.length) relatedSeoIds.add(target.seoPageId);
  const relatedSeoPages = relatedSeoIds.size
    ? await prisma.seoPage.findMany({
        where: { id: { in: [...relatedSeoIds] } },
        select: { id: true, slug: true, h1Title: true, sections: true, faqs: true },
      })
    : [];
  const seoWithSectionsMap = new Map(relatedSeoPages.map((p) => [p.id, p]));

  const dbContextualIn = [];
  const dbContextualOut = [];
  const seenDbInPairs = new Set();
  const seenDbOutPairs = new Set();

  for (const edge of dbEdgesForPage) {
    const src = dir.pageBySeoId.get(edge.sourcePageId);
    if (!src) continue;
    const rawTarget = edge.destinationId
      ? dir.pageByDestId.get(edge.destinationId)
      : edge.targetPageId
      ? dir.pageBySeoId.get(edge.targetPageId)
      : null;
    const normHref = normalizeInternalPath(edge.href, SITE_URL);
    const targetPath = rawTarget?.path || (normHref ? stripTrailingSlashes(normHref) : null);
    if (!targetPath || targetPath === src.path) continue;

    const destPage = dir.pageByPath.get(targetPath);
    const seoRow = seoWithSectionsMap.get(edge.sourcePageId);
    const locDesc = describeContentLocation(seoRow || src, edge.location);
    const sectionLabel = `${locDesc.sectionName} · ${locDesc.paragraphLabel}`;

    if (targetPath === target.path && (!destPage || destPage.isEligible)) {
      const pairKey = `${src.path}->${targetPath}`;
      const isDuplicateEdge = seenDbInPairs.has(pairKey);
      seenDbInPairs.add(pairKey);
      dbContextualIn.push({
        sourcePath: src.path,
        sourceTitle: src.title,
        sourceUrl: src.canonicalUrl,
        sourceType: src.pageType,
        linkContext: "contextual",
        anchorText: edge.anchorText || targetPath,
        contentSection: sectionLabel,
        linkStatus: isDuplicateEdge ? "Duplicate edge (same source)" : "Active / Canonical",
        isDuplicateEdge,
      });
    }

    if (src.path === target.path) {
      const pairKey = `${src.path}->${targetPath}`;
      const isDuplicateEdge = seenDbOutPairs.has(pairKey);
      seenDbOutPairs.add(pairKey);
      const linkStatus = !destPage
        ? "Valid internal link"
        : !destPage.isPublished
        ? "Unpublished target"
        : !destPage.isIndexable
        ? "Noindex target"
        : !destPage.isEligible
        ? `Excluded (${destPage.validationStatus})`
        : isDuplicateEdge
        ? "Duplicate edge (same source)"
        : "Active / Canonical";
      dbContextualOut.push({
        targetPath,
        destinationTitle: destPage?.title || slugToTitle(targetPath),
        destinationUrl: destPage?.canonicalUrl || `${SITE_URL}${targetPath}`,
        destinationCategory: destPage?.pageType || "other",
        anchorText: edge.anchorText || targetPath,
        contentSection: sectionLabel,
        httpStatus: destPage?.httpStatus ?? null,
        validationStatus: destPage?.validationStatus || "verified",
        linkStatus,
        isDuplicateEdge,
      });
    }
  }

  for (const issue of openIssuesForPage) {
    const seoRow = seoWithSectionsMap.get(issue.sourcePageId);
    const locDesc = describeContentLocation(seoRow || target, issue.location);
    const issueTargetPath = normalizeInternalPath(issue.href, SITE_URL) || issue.href;
    dbContextualOut.push({
      targetPath: issueTargetPath,
      destinationTitle: slugToTitle(issueTargetPath),
      destinationUrl: issue.href,
      destinationCategory: "issue",
      anchorText: issue.anchorText || "(empty)",
      contentSection: `${locDesc.sectionName} · ${locDesc.paragraphLabel}`,
      httpStatus: issue.reason === "redirected" ? 301 : issue.reason === "missing_target" ? 404 : null,
      validationStatus: issue.reason,
      linkStatus: `Issue: ${issue.reason.replaceAll("_", " ")}`,
      isDuplicateEdge: false,
    });
  }

  const contextualIn = [...dbContextualIn, ...(dir.contextualInByPath.get(target.path) || [])];
  const navIn = dir.navInByPath.get(target.path) || [];
  const outgoing = [...dbContextualOut, ...(dir.contextualOutByPath.get(target.path) || [])];

  return {
    page: target,
    scanCoverage: dir.scanCoverage,
    incomingLinks: [...contextualIn, ...navIn],
    outgoingLinks: outgoing,
  };
}

async function resolveTargetEntries(dir, { destinationKeys = [], allOrphans = false } = {}) {
  const selected = [];
  const seenKey = new Set();

  if (allOrphans) {
    for (const entry of dir.entries) {
      if (entry.isPublished && entry.isEligible && entry.inboundLinks === 0 && !seenKey.has(entry.key)) {
        seenKey.add(entry.key);
        selected.push(entry);
      }
    }
    return selected;
  }

  for (const rawKey of destinationKeys) {
    const key = String(rawKey || "").trim();
    let entry = dir.pageByKey.get(key) || null;
    if (!entry && /^\d+$/.test(key)) {
      entry = dir.pageByDestId.get(Number(key)) || dir.pageBySeoId.get(Number(key)) || null;
    }
    if (entry && !seenKey.has(entry.key)) {
      seenKey.add(entry.key);
      selected.push(entry);
    }
  }
  return selected;
}

export async function findIncomingOpportunitiesForDestinations({
  destinationKeys = [],
  allOrphans = false,
  offset = 0,
  batchSize = 5,
  includeBlogs = true,
} = {}) {
  const dir = await buildSitewideLinkDirectory();
  const orderedTargets = await resolveTargetEntries(dir, { destinationKeys, allOrphans });
  const totalTargets = orderedTargets.length;
  const safeOffset = Math.max(0, Number(offset) || 0);
  const safeBatchSize = Math.min(10, Math.max(1, Number(batchSize) || 5));
  const batchTargets = orderedTargets.slice(safeOffset, safeOffset + safeBatchSize);

  if (!batchTargets.length) {
    return {
      totalTargets,
      processedCount: 0,
      nextOffset: safeOffset,
      done: true,
      createdSuggestionsCount: 0,
      destinationSummaries: [],
      suggestions: [],
      blogMatches: [],
    };
  }

  // Ensure every batch target backed by seoPageId has an InternalDestination row
  for (const target of batchTargets) {
    if (!target.destinationId && target.seoPageId && target.isEligible) {
      const upserted = await prisma.internalDestination.upsert({
        where: { path: target.path },
        update: { seoPageId: target.seoPageId, isEligible: true, isPublished: true, isIndexable: true },
        create: {
          canonicalUrl: target.canonicalUrl,
          path: target.path,
          slug: target.slug || target.path.slice(1),
          title: target.title.slice(0, 390),
          keywords: target.keywords || null,
          category: target.pageType || "seo_page",
          sourceType: "db_seo_page",
          seoPageId: target.seoPageId,
          inDatabase: true,
          editableSource: true,
          isPublished: true,
          isIndexable: true,
          isEligible: true,
          validationStatus: "verified",
        },
      });
      target.destinationId = upserted.id;
    }
  }

  const destIds = batchTargets.map((t) => t.destinationId).filter(Boolean);
  const seoTargetIds = batchTargets.map((t) => t.seoPageId).filter(Boolean);

  const [settingsRow, publishedSeoSources, activeRules, existingSuggestions, publishedBlogs] = await Promise.all([
    prisma.internalLinkSettings.findUnique({ where: { id: 1 } }),
    prisma.seoPage.findMany({
      where: { status: "published", noindex: false },
      select: {
        id: true,
        slug: true,
        status: true,
        noindex: true,
        h1Title: true,
        keywords: true,
        canonicalUrl: true,
        sections: true,
        faqs: true,
      },
    }),
    prisma.internalLinkRule.findMany({
      where: {
        active: true,
        OR: [
          ...(destIds.length ? [{ destinationId: { in: destIds } }] : []),
          ...(seoTargetIds.length ? [{ targetPageId: { in: seoTargetIds } }] : []),
        ],
      },
    }),
    prisma.internalLinkSuggestion.findMany({
      where: {
        OR: [
          ...(destIds.length ? [{ destinationId: { in: destIds } }] : []),
          ...(seoTargetIds.length ? [{ targetPageId: { in: seoTargetIds } }] : []),
        ],
      },
      select: { dedupeKey: true, sourcePageId: true, destinationId: true, targetPageId: true, status: true },
    }),
    includeBlogs
      ? prisma.post.findMany({
          where: { type: "BLOG", published: true },
          select: { id: true, slug: true, title: true, category: true, tags: true, body: true, fullContent: true, faqs: true },
        })
      : [],
  ]);

  const settings = settingsRow || { maxLinksPerPage: 5, relevanceThreshold: 0.55 };
  const threshold = Number(settings.relevanceThreshold ?? 0.55);
  const maxLinksPerPage = Math.max(1, Number(settings.maxLinksPerPage ?? 5));

  // Pre-build snapshots for all published SEO sources once
  const seoSourceSnapshots = [];
  for (const src of publishedSeoSources) {
    if (!canonicalTarget(src, SITE_URL)) continue;
    const snap = extractPageScanSnapshot(src, SITE_URL);
    if (snap.currentInternalCount >= maxLinksPerPage) continue;
    seoSourceSnapshots.push({
      page: src,
      path: stripTrailingSlashes(`/${src.slug}`),
      snap,
    });
  }

  // Group rules & existing keys
  const existingKeys = new Set(existingSuggestions.map((s) => s.dedupeKey));
  const pendingPairs = new Set(
    existingSuggestions
      .filter((s) => s.status === "pending" || s.status === "applied")
      .map((s) => `${s.sourcePageId}:${s.destinationId || s.targetPageId}`)
  );

  const newSuggestionRecords = [];
  const createdCandidates = [];
  const destinationSummaries = [];
  const blogMatches = [];

  for (const target of batchTargets) {
    if (!target.isPublished || !target.isIndexable || !target.isEligible) {
      destinationSummaries.push({
        key: target.key,
        title: target.title,
        path: target.path,
        generatedCount: 0,
        skippedReason: `Destination is ${target.validationStatus || "unpublished/noindex"} and cannot receive new links.`,
        conflictWarning: target.conflictWarning || null,
      });
      continue;
    }

    const matchingRules = activeRules.filter(
      (r) => (target.destinationId && r.destinationId === target.destinationId) || (target.seoPageId && r.targetPageId === target.seoPageId)
    );
    const phrases = phrasesForDestination(target, matchingRules, { includeSynonyms: true });
    const cleanSlug = String(target.slug || "").replace(/^\/+|\/+$/g, "").toLowerCase();
    let targetGenerated = 0;

    if (phrases.length > 0 && target.destinationId) {
      for (const srcEntry of seoSourceSnapshots) {
        const { page: src, path: srcPath, snap } = srcEntry;
        if (target.seoPageId && src.id === target.seoPageId) continue;
        if (srcPath === target.path) continue;
        if (pendingPairs.has(`${src.id}:${target.destinationId}`)) continue;

        const alreadyLinked =
          snap.existingInternalPaths.has(target.path) ||
          (cleanSlug &&
            (snap.existingInternalPaths.has(`/${cleanSlug}`) ||
              snap.existingInternalPaths.has(`/services/${cleanSlug}`)));
        if (alreadyLinked) continue;

        const best = findBestReverseMatchInSnapshot(snap.blockSnapshots, phrases);
        if (!best) continue;

        const relevance = scoreContentRelevance(target, src, best.matchedPhrase, {
          baseRelevance: best.relevance,
          isRuleMatch: Boolean(best.ruleId),
        });
        if (relevance < threshold) continue;

        const dedupeKey = digest([
          src.id,
          target.destinationId || target.seoPageId || target.canonicalUrl,
          JSON.stringify(best.location),
          best.matchedPhrase.toLowerCase(),
        ].join("|"));

        if (existingKeys.has(dedupeKey)) continue;
        existingKeys.add(dedupeKey);
        pendingPairs.add(`${src.id}:${target.destinationId}`);

        const record = {
          targetPageId: target.seoPageId ?? null,
          destinationId: target.destinationId,
          sourcePageId: src.id,
          matchedPhrase: best.matchedPhrase.slice(0, 160),
          anchorText: best.anchorText.slice(0, 200),
          location: best.location,
          relevance,
          ruleId: best.ruleId ?? null,
          scanId: null,
          dedupeKey,
          status: "pending",
        };
        newSuggestionRecords.push(record);
        createdCandidates.push({ dedupeKey, target, src });
        targetGenerated += 1;
      }

      // Also inspect published Blog posts as contextual source candidates (read-only guidance + preview)
      for (const blog of publishedBlogs) {
        const blogPath = stripTrailingSlashes(`/blog/${blog.slug}`);
        if (blogPath === target.path) continue;
        const locations = getBlogLocations(blog);
        let alreadyLinkedInBlog = false;
        let firstBlogMatch = null;
        for (const loc of locations) {
          const $ = load(String(loc.html || ""), null, false);
          $("a").each((_, el) => {
            const norm = normalizeInternalPath(String($(el).attr("href") || ""), SITE_URL);
            if (norm && stripTrailingSlashes(norm) === target.path) {
              alreadyLinkedInBlog = true;
            }
          });
          if (alreadyLinkedInBlog) break;
          if (!firstBlogMatch) {
            for (const entry of phrases) {
              const tx = transformHtmlWithLink(loc.html, entry.phrase, target.canonicalUrl);
              if (tx.ok) {
                const rel = scoreContentRelevance(target, { title: blog.title, keywords: blog.category }, entry.phrase, {
                  baseRelevance: entry.baseRelevance,
                  isRuleMatch: Boolean(entry.ruleId),
                });
                if (rel >= threshold) {
                  firstBlogMatch = {
                    postId: blog.id,
                    blogTitle: blog.title,
                    blogUrl: `${SITE_URL}${blogPath}`,
                    blogPath,
                    destinationTitle: target.title,
                    destinationUrl: target.canonicalUrl,
                    sectionName: loc.sectionName,
                    matchedPhrase: entry.phrase,
                    anchorText: tx.matchedText || entry.phrase,
                    relevance: rel,
                    beforeHtml: loc.html,
                    afterHtml: tx.html,
                  };
                  break;
                }
              }
            }
          }
        }
        if (!alreadyLinkedInBlog && firstBlogMatch) {
          blogMatches.push(firstBlogMatch);
        }
      }
    }

    destinationSummaries.push({
      key: target.key,
      title: target.title,
      path: target.path,
      generatedCount: targetGenerated,
      conflictWarning: target.conflictWarning || null,
      skippedReason: targetGenerated === 0 && !phrases.length ? "No matchable title or keywords configured." : null,
    });
  }

  let insertedCount = 0;
  let savedSuggestions = [];
  if (newSuggestionRecords.length > 0) {
    const created = await prisma.internalLinkSuggestion.createMany({
      data: newSuggestionRecords,
      skipDuplicates: true,
    });
    insertedCount = created.count;
    invalidateOrphanDirectoryCache();
  }

  if (destIds.length) {
    savedSuggestions = await prisma.internalLinkSuggestion.findMany({
      where: {
        status: "pending",
        OR: [
          { destinationId: { in: destIds } },
          ...(seoTargetIds.length ? [{ targetPageId: { in: seoTargetIds } }] : []),
        ],
      },
      select: {
        id: true,
        sourcePageId: true,
        targetPageId: true,
        destinationId: true,
        matchedPhrase: true,
        anchorText: true,
        location: true,
        relevance: true,
        status: true,
        createdAt: true,
        sourcePage: { select: { id: true, slug: true, h1Title: true, status: true, noindex: true } },
        targetPage: { select: { id: true, slug: true, h1Title: true, canonicalUrl: true, status: true, noindex: true } },
        destination: { select: { id: true, path: true, slug: true, title: true, canonicalUrl: true, category: true, isEligible: true } },
      },
      orderBy: [{ relevance: "desc" }, { id: "desc" }],
      take: 60,
    });
  }

  const nextOffset = safeOffset + batchTargets.length;
  return {
    totalTargets,
    processedCount: batchTargets.length,
    nextOffset,
    done: nextOffset >= totalTargets,
    createdSuggestionsCount: insertedCount,
    destinationSummaries,
    suggestions: savedSuggestions,
    blogMatches: blogMatches.slice(0, 30),
  };
}

export async function buildOrphanPagesWorkbookBuffer(filters = {}, format = "xlsx") {
  const exportedAt = new Date().toISOString();
  const result = await queryOrphanDirectory({
    ...filters,
    page: 1,
    exportAll: true,
  });

  const exportRows = result.rows.map((row) => ({
    "Page title": row.title,
    "Page URL": row.canonicalUrl,
    "Page type": row.pageType.replace(/_/g, " "),
    "Publication status": `${row.status}${row.isIndexable ? "" : " (noindex)"}`,
    "Incoming links": row.inboundLinks,
    "Outgoing links": row.sourceWasScanned ? row.outboundLinks : "Not scanned",
    "Orphan status": row.orphanStatus?.label || "Unknown",
    "Suggested source pages": row.suggestedSourcePages?.length
      ? row.suggestedSourcePages.map((s) => `${s.sourceTitle} (${s.sourcePath})`).join("; ")
      : "None queued (run Find Opportunities)",
    "Available opportunities": row.availableOpportunities,
    Priority: row.priority,
    "Last scanned date": row.sourceWasScanned && row.lastScannedAt
      ? new Date(row.lastScannedAt).toISOString().slice(0, 10)
      : "Not scanned",
  }));

  const worksheet = XLSX.utils.json_to_sheet(
    exportRows.length
      ? exportRows
      : [
          {
            "Page title": "No matching pages found",
            "Page URL": "",
            "Page type": "",
            "Publication status": "",
            "Incoming links": 0,
            "Outgoing links": "Not scanned",
            "Orphan status": "",
            "Suggested source pages": "",
            "Available opportunities": 0,
            Priority: "",
            "Last scanned date": "",
          },
        ]
  );
  worksheet["!cols"] = [
    { wch: 38 },
    { wch: 48 },
    { wch: 16 },
    { wch: 18 },
    { wch: 15 },
    { wch: 16 },
    { wch: 30 },
    { wch: 48 },
    { wch: 22 },
    { wch: 12 },
    { wch: 18 },
  ];

  const summaryRows = [
    { Metric: "Export timestamp (UTC)", Value: exportedAt },
    { Metric: "Exported record count", Value: exportRows.length },
    { Metric: "Filter - Link health", Value: filters.linkHealth || "orphan" },
    { Metric: "Filter - Publication status", Value: filters.status || "published" },
    { Metric: "Filter - Page type", Value: filters.pageType || "all" },
    { Metric: "Filter - Search query", Value: filters.search || "(none)" },
    { Metric: "Sitewide coverage %", Value: `${result.scanCoverage?.coveragePercent ?? 0}%` },
    { Metric: "DB SEO pages scanned", Value: `${result.scanCoverage?.seoPagesScanned ?? 0} / ${result.scanCoverage?.seoPagesTotal ?? 0}` },
    { Metric: "Published blogs scanned", Value: result.scanCoverage?.blogsScanned ?? 0 },
    { Metric: "Static templates scanned", Value: result.scanCoverage?.staticPagesScanned ?? 0 },
    { Metric: "Public HTML URLs crawled", Value: result.scanCoverage?.crawledPublicPages ?? 0 },
    { Metric: "Unscanned eligible URLs", Value: result.scanCoverage?.sitemapOnlyUnscannedCount ?? 0 },
    { Metric: "Total published pages", Value: result.stats?.totalPublishedPages ?? 0 },
    { Metric: "Total orphan pages (0 incoming)", Value: result.stats?.totalOrphanPages ?? 0 },
    { Metric: "Orphan page percentage", Value: `${result.stats?.orphanPercentage ?? 0}%` },
    { Metric: `Low incoming links (1–${result.thresholds?.lowIncomingMax ?? 2})`, Value: result.stats?.lowIncomingPages ?? 0 },
    { Metric: `Moderately linked (${(result.thresholds?.lowIncomingMax ?? 2) + 1}–${result.thresholds?.moderateIncomingMax ?? 5})`, Value: result.stats?.moderatelyLinkedPages ?? 0 },
    { Metric: `Well-linked (${(result.thresholds?.moderateIncomingMax ?? 5) + 1}+)`, Value: result.stats?.wellLinkedPages ?? 0 },
    { Metric: "Confirmed zero outgoing links (scanned only)", Value: result.stats?.zeroOutgoingPages ?? 0 },
    { Metric: "Unscanned outgoing pages", Value: result.stats?.unscannedOutgoingPages ?? 0 },
    { Metric: "Total unique contextual incoming links", Value: result.stats?.totalIncomingLinks ?? 0 },
    { Metric: "Total unique contextual outgoing links", Value: result.stats?.totalOutgoingLinks ?? 0 },
    { Metric: "Resolved orphan pages", Value: result.stats?.resolvedOrphanPages ?? 0 },
  ];
  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  summarySheet["!cols"] = [{ wch: 42 }, { wch: 42 }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Orphan Pages Report");
  XLSX.utils.book_append_sheet(workbook, summarySheet, "Export Summary");

  if (format === "csv") {
    return {
      buffer: Buffer.from(XLSX.utils.sheet_to_csv(worksheet), "utf8"),
      contentType: "text/csv; charset=utf-8",
      ext: "csv",
      exportedCount: exportRows.length,
      exportedAt,
    };
  }

  return {
    buffer: Buffer.from(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" })),
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ext: "xlsx",
    exportedCount: exportRows.length,
    exportedAt,
  };
}
