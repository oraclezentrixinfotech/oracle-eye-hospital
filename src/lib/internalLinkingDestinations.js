import fs from "fs";
import path from "path";
import * as cheerio from "cheerio";
import { prisma } from "@/lib/prisma";
import { SITE_URL } from "@/lib/siteUrl";
import { SEO_PAGES as CODE_SEO_PAGES } from "@/app/(seo_pages)/_lib/pages";
import { getSitemapXmlEntries as getStaticPublicSitemapEntries } from "@/lib/sitemapSync";
import { getCustomSitemapEntries as getDbCustomSitemapEntries, getExcludedSitemapUrls } from "@/lib/sitemapDb";
import { resolveCanonicalAliasOwner } from "@/lib/internalLinkingCore.mjs";

export const DEFAULT_SITEMAP_URL = `${SITE_URL}/sitemap.xml`;

const ALLOWED_HOSTS = new Set(["www.oracleeyehospital.com", "oracleeyehospital.com"]);
const BLOCKED_PATH_PREFIXES = ["/admin", "/api", "/_next", "/login", "/cdn-cgi"];
const ASSET_EXT_RE = /\.(?:avif|bmp|css|docx?|eot|gif|ico|jpe?g|js|json|map|mp3|mp4|otf|pdf|png|svg|tiff?|ttf|txt|webm|webp|woff2?|xlsx?|xml|zip)$/i;

const UNRELATED_PATTERNS = [
  { pattern: /\bjigyasa\b/i, reason: "References unrelated hospital brand (Jigyasa Hospital)" },
  { pattern: /\bgastric[\s-]*bypass\b/i, reason: "Non-ophthalmology topic (Gastric Bypass Surgery)" },
  { pattern: /\bbariatric\b/i, reason: "Non-ophthalmology topic (Bariatric Surgery)" },
  { pattern: /\bnuclear[\s-]*medicine\b/i, reason: "Non-ophthalmology topic (Nuclear Medicine)" },
  { pattern: /\bpet[\s-]*ct\b/i, reason: "Non-ophthalmology topic (PET-CT)" },
  { pattern: /\bweight[\s-]*loss[\s-]*surgery\b/i, reason: "Non-ophthalmology topic (Weight Loss Surgery)" },
  { pattern: /\b(angioplasty|heart[\s-]*bypass|coronary|cardiac[\s-]*surgery)\b/i, reason: "Non-ophthalmology topic (Cardiology)" },
  { pattern: /\b(knee[\s-]*replacement|hip[\s-]*replacement|orthop[ae]dic)\b/i, reason: "Non-ophthalmology topic (Orthopedics)" },
  { pattern: /\b(kidney[\s-]*transplant|dialysis|urology|nephrology)\b/i, reason: "Non-ophthalmology topic (Nephrology / Urology)" },
  { pattern: /\b(ivf|maternity|gynecology|obstetrics)\b/i, reason: "Non-ophthalmology topic (Gynecology)" },
  { pattern: /\bdr\.?\s*rahul\s*kumar\b/i, reason: "References non-Oracle Eye specialist" },
];

const OPHTHALMOLOGY_HINT_RE = /\b(eye|eyes|eyelid|ocular|ophthalm|optometr|vision|cataract|glaucoma|retina|retinal|vitreoretinal|cornea|lasik|refractive|squint|strabismus|dry[\s-]*eye|myopia|hyperopia|astigmatism|spectacle|contact[\s-]*lens|orthoptic|pediatric[\s-]*eye|macular|uveitis|pterygium|keratoconus|phaco|iol|diabetic[\s-]*retinopathy|blur|blurred|flashes|floaters|oracle)\b/i;

export const DESTINATION_CATEGORY_LABELS = {
  homepage: "Homepage",
  seo_page: "SEO landing page",
  service: "Service page",
  blog: "Blog article",
  doctor: "Doctor profile",
  location: "Location page",
  info: "About & info page",
  other: "Other page",
};

export function normalizeDestinationUrl(rawInput, siteOrigin = SITE_URL) {
  const raw = String(rawInput ?? "").trim();
  if (!raw) {
    return { ok: false, reason: "Destination URL is required.", errorCode: "empty" };
  }
  if (/^(mailto:|tel:|javascript:|data:|#)/i.test(raw)) {
    return { ok: false, reason: "Only internal HTTP/HTTPS page URLs are allowed.", errorCode: "external" };
  }

  let candidate = raw;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^(www\.)?oracleeyehospital\.com(\/|$)/i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(candidate)) {
      return { ok: false, reason: "External domain URLs are not allowed.", errorCode: "external" };
    } else {
      candidate = `${siteOrigin}${candidate.startsWith("/") ? "" : "/"}${candidate}`;
    }
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, reason: "Invalid URL format.", errorCode: "invalid" };
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    return { ok: false, reason: "Only HTTP/HTTPS URLs are allowed.", errorCode: "external" };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(hostname)) {
    return {
      ok: false,
      reason: `External domain (${hostname}) is not allowed. Only oracleeyehospital.com URLs are valid.`,
      errorCode: "external",
    };
  }

  let pathname = parsed.pathname.replace(/\/+/g, "/").trim();
  if (!pathname.startsWith("/")) pathname = `/${pathname}`;
  if (pathname.length > 1 && pathname.endsWith("/")) {
    pathname = pathname.slice(0, -1);
  }

  const lowerPath = pathname.toLowerCase();
  if (BLOCKED_PATH_PREFIXES.some((prefix) => lowerPath === prefix || lowerPath.startsWith(`${prefix}/`))) {
    return { ok: false, reason: `Non-public system path (${pathname}) cannot be targeted.`, errorCode: "restricted" };
  }
  if (ASSET_EXT_RE.test(lowerPath)) {
    return { ok: false, reason: `Static file or asset (${pathname}) is not a valid page destination.`, errorCode: "asset" };
  }

  const canonicalUrl = pathname === "/" ? siteOrigin : `${siteOrigin}${pathname}`;
  const slug = pathname === "/" ? "" : pathname.slice(1);
  return { ok: true, path: pathname, slug, canonicalUrl };
}

export function slugToTitle(slugOrPath) {
  const cleaned = String(slugOrPath || "")
    .replace(/^\/+/, "")
    .replace(/^(blog|services|doctors)\//i, "")
    .replace(/[-_]+/g, " ")
    .trim();
  if (!cleaned) return "Home — Oracle Eye Hospital";
  return cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function classifyDestination({ path: pathname, title = "", sourceType = "", seoPage = null, post = null, doctor = null }) {
  const lower = String(pathname || "/").toLowerCase();
  if (lower === "/") return "homepage";
  if (post || sourceType === "blog" || lower === "/blog" || lower.startsWith("/blog/")) return "blog";
  if (
    doctor ||
    sourceType === "doctor" ||
    lower.startsWith("/doctors/") ||
    ["/doctor-team", "/optometrist-team", "/girjesh-kain", "/rachana", "/ramesh-kumar", "/sujata-tomar"].includes(lower)
  ) {
    return "doctor";
  }
  if (
    lower === "/services" ||
    lower.startsWith("/services/") ||
    /-(service|services|clinic)$/.test(lower) ||
    lower === "/computer-vision-syndrome"
  ) {
    return "service";
  }
  if (
    [
      "/overview",
      "/chairman-message",
      "/board-of-directors",
      "/contact-us",
      "/appointment",
      "/cashless-facility",
      "/cashlessfacility",
      "/charitable-wings",
      "/community-outreach",
      "/comprehensive-internship-in-optometry",
      "/awards",
      "/publications",
      "/testimonials",
      "/career",
      "/news",
      "/photo-gallery",
      "/video-gallery",
    ].includes(lower)
  ) {
    return "info";
  }
  if (
    /\/(eye-(doctor|hospital|specialist|care|clinic)|ophthalmologist|cataract|lasik|retina)-(near|for)-/i.test(lower) ||
    /^\/eye-(hospital|doctor|care)-(near|in|for)-/i.test(lower)
  ) {
    return "location";
  }
  if (seoPage || sourceType === "db_seo_page" || sourceType === "code_seo_page") {
    return "seo_page";
  }
  if (OPHTHALMOLOGY_HINT_RE.test(`${lower} ${title}`)) {
    return "seo_page";
  }
  return "other";
}

export function detectUnrelatedDestination({ slug = "", path: pathname = "", title = "", keywords = "" }) {
  const combined = `${pathname} ${slug} ${title} ${keywords}`.trim();
  for (const rule of UNRELATED_PATTERNS) {
    if (rule.pattern.test(combined)) {
      return { needsReview: true, reviewReason: rule.reason };
    }
  }
  return { needsReview: false, reviewReason: null };
}

function discoverFilesystemRoutes() {
  const appDir = path.join(process.cwd(), "src", "app");
  if (!fs.existsSync(appDir)) return [];

  const routes = [];
  function walk(dir, segments) {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    const hasPage = entries.some((entry) => entry.isFile() && /^page\.(jsx?|tsx?)$/.test(entry.name));
    if (hasPage) {
      const publicSegs = segments.filter((seg) => !(seg.startsWith("(") && seg.endsWith(")")));
      const routePath = publicSegs.length ? `/${publicSegs.join("/")}` : "/";
      const lower = routePath.toLowerCase();
      const skip =
        lower === "/login" ||
        lower.startsWith("/admin") ||
        lower.startsWith("/api") ||
        lower === "/cashlessfacility" ||
        Boolean(resolveCanonicalAliasOwner(lower));
      if (!skip) {
        routes.push(routePath);
      }
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const name = entry.name;
      if (name.startsWith("_") || name.startsWith("[") || name === "api" || name === "admin") continue;
      walk(path.join(dir, name), [...segments, name]);
    }
  }

  walk(appDir, []);
  return routes;
}

export async function fetchAndParseSitemap(rootUrl = DEFAULT_SITEMAP_URL) {
  const normalizedRoot = normalizeDestinationUrl(rootUrl)?.ok ? rootUrl : DEFAULT_SITEMAP_URL;
  const visitedSitemaps = new Set();
  const discoveredRaw = [];
  const errors = [];

  async function walkSitemap(xmlUrl, depth = 0) {
    if (depth > 3 || visitedSitemaps.size >= 50 || visitedSitemaps.has(xmlUrl)) return;
    visitedSitemaps.add(xmlUrl);

    let response;
    try {
      response = await fetch(xmlUrl, {
        method: "GET",
        headers: {
          "User-Agent": "OracleEyeHospital-InternalLinkBot/1.0",
          Accept: "application/xml, text/xml, */*",
        },
        signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      errors.push({ url: xmlUrl, error: error?.message || "Network timeout fetching sitemap." });
      return;
    }

    if (!response.ok) {
      errors.push({ url: xmlUrl, error: `HTTP ${response.status} while fetching sitemap.` });
      return;
    }

    const xml = await response.text();
    const isSitemapIndex = /<sitemapindex[\s>]/i.test(xml);

    if (isSitemapIndex) {
      const childLocs = Array.from(xml.matchAll(/<sitemap\b[^>]*>[\s\S]*?<loc>\s*([^<\s]+)\s*<\/loc>[\s\S]*?<\/sitemap>/gi))
        .map((match) => match[1].trim())
        .filter(Boolean);
      for (const childUrl of childLocs) {
        await walkSitemap(childUrl, depth + 1);
      }
      return;
    }

    const urlBlocks = xml.match(/<url\b[^>]*>[\s\S]*?<\/url>/gi) || [];
    if (urlBlocks.length > 0) {
      for (const block of urlBlocks) {
        const locMatch = block.match(/<loc>\s*([^<\s]+)\s*<\/loc>/i);
        if (!locMatch) continue;
        const lastmodMatch = block.match(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i);
        discoveredRaw.push({
          rawUrl: locMatch[1].trim(),
          lastmod: lastmodMatch ? lastmodMatch[1].trim() : null,
          fromSitemap: xmlUrl,
        });
      }
    } else {
      const locs = Array.from(xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)).map((m) => m[1].trim());
      for (const loc of locs) {
        discoveredRaw.push({ rawUrl: loc, lastmod: null, fromSitemap: xmlUrl });
      }
    }
  }

  await walkSitemap(normalizedRoot, 0);

  return {
    ok: visitedSitemaps.size > 0 && errors.length < visitedSitemaps.size,
    sitemapUrl: normalizedRoot,
    nestedSitemaps: Math.max(0, visitedSitemaps.size - 1),
    totalDiscovered: discoveredRaw.length,
    discoveredRaw,
    errors,
  };
}

export async function validateLiveInternalUrl(canonicalUrl) {
  const norm = normalizeDestinationUrl(canonicalUrl);
  if (!norm.ok) {
    return {
      isEligible: false,
      isIndexable: false,
      validationStatus: norm.errorCode || "invalid",
      reason: norm.reason,
      httpStatus: null,
    };
  }

  let response;
  let lastFetchError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      response = await fetch(norm.canonicalUrl, {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": "OracleEyeHospital-InternalLinkBot/1.0",
          Accept: "text/html,application/xhtml+xml,*/*",
        },
        signal: AbortSignal.timeout(12000),
      });
      lastFetchError = null;
      break;
    } catch (error) {
      lastFetchError = error;
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
    }
  }

  if (lastFetchError || !response) {
    return {
      isEligible: false,
      isIndexable: false,
      validationStatus: "broken",
      reason: lastFetchError?.message || "Connection error during live URL check.",
      httpStatus: null,
    };
  }

  const httpStatus = response.status;
  if (httpStatus >= 300 && httpStatus < 400) {
    const location = response.headers.get("location") || "";
    return {
      isEligible: false,
      isIndexable: false,
      validationStatus: "redirected",
      reason: `Redirects (HTTP ${httpStatus}) to ${location || "another URL"}. Link directly to the final canonical destination instead.`,
      httpStatus,
      resolvedCanonicalUrl: location ? normalizeDestinationUrl(location)?.canonicalUrl || location : null,
    };
  }

  if (httpStatus >= 400 || httpStatus < 200) {
    return {
      isEligible: false,
      isIndexable: false,
      validationStatus: "broken",
      reason: `Returned HTTP ${httpStatus}.`,
      httpStatus,
    };
  }

  const xRobots = String(response.headers.get("x-robots-tag") || "").toLowerCase();
  if (xRobots.includes("noindex")) {
    return {
      isEligible: false,
      isIndexable: false,
      validationStatus: "noindex",
      reason: "Blocked from indexing by X-Robots-Tag: noindex header.",
      httpStatus,
    };
  }

  let html = "";
  try {
    html = await response.text();
  } catch {
    html = "";
  }

  const headSnippet = html.slice(0, 120000);
  const $ = cheerio.load(headSnippet);
  const robotsContent = [
    $('meta[name="robots"]').attr("content") || "",
    $('meta[name="googlebot"]').attr("content") || "",
  ]
    .join(" ")
    .toLowerCase();

  if (robotsContent.includes("noindex")) {
    return {
      isEligible: false,
      isIndexable: false,
      validationStatus: "noindex",
      reason: "Page declares <meta name=\"robots\" content=\"noindex\">.",
      httpStatus,
    };
  }

  const canonicalHref = ($('link[rel="canonical"]').attr("href") || "").trim();
  let resolvedCanonicalUrl = norm.canonicalUrl;
  if (canonicalHref) {
    const canonNorm = normalizeDestinationUrl(canonicalHref);
    if (!canonNorm.ok) {
      return {
        isEligible: false,
        isIndexable: false,
        validationStatus: "canonical_mismatch",
        reason: `Canonical tag points outside site (${canonicalHref}).`,
        httpStatus,
        resolvedCanonicalUrl: canonicalHref,
      };
    }
    resolvedCanonicalUrl = canonNorm.canonicalUrl;
    if (canonNorm.path !== norm.path) {
      return {
        isEligible: false,
        isIndexable: true,
        validationStatus: "canonical_mismatch",
        reason: `Canonical tag points to ${canonNorm.path} instead of ${norm.path}.`,
        httpStatus,
        resolvedCanonicalUrl: canonNorm.canonicalUrl,
      };
    }
  }

  const rawTitle = $("title").first().text().replace(/\s+/g, " ").trim();
  const h1Text = $("h1").first().text().replace(/\s+/g, " ").trim();
  const metaKeywords = ($('meta[name="keywords"]').attr("content") || "").trim();

  return {
    isEligible: true,
    isIndexable: true,
    validationStatus: "verified",
    reason: null,
    httpStatus,
    resolvedCanonicalUrl,
    liveTitle: h1Text || rawTitle || null,
    liveMetaTitle: rawTitle || null,
    liveKeywords: metaKeywords || null,
  };
}

async function runWithConcurrency(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await fn(items[current], current);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length || 1) }, () => worker());
  await Promise.all(workers);
  return results;
}

export async function buildRegistrySnapshot({ sitemapResult = null } = {}) {
  const [seoPages, posts, doctors, staticRoutes, dbCustomEntries, excludedUrls] = await Promise.all([
    prisma.seoPage.findMany({
      select: {
        id: true,
        slug: true,
        status: true,
        noindex: true,
        h1Title: true,
        metaTitle: true,
        keywords: true,
        canonicalUrl: true,
        updatedAt: true,
      },
      orderBy: { id: "asc" },
    }),
    prisma.post.findMany({
      select: {
        id: true,
        type: true,
        slug: true,
        title: true,
        subtitle: true,
        category: true,
        tags: true,
        metaTags: true,
        published: true,
      },
      orderBy: { id: "asc" },
    }),
    prisma.doctor.findMany({
      select: { id: true, name: true, role: true, qualification: true, profileHref: true, active: true },
      orderBy: { sortOrder: "asc" },
    }),
    Promise.resolve(discoverFilesystemRoutes()),
    getDbCustomSitemapEntries().catch(() => []),
    getExcludedSitemapUrls().catch(() => new Set()),
  ]);

  const byPath = new Map();
  let duplicateCount = 0;
  let invalidInputCount = 0;

  function mergeEntry(norm, patch) {
    const existing = byPath.get(norm.path);
    if (!existing) {
      byPath.set(norm.path, {
        canonicalUrl: norm.canonicalUrl,
        path: norm.path,
        slug: norm.slug,
        title: patch.title || slugToTitle(norm.path),
        keywords: patch.keywords || null,
        category: patch.category || "other",
        sourceType: patch.sourceType || "sitemap_only",
        seoPageId: patch.seoPageId ?? null,
        postId: patch.postId ?? null,
        doctorId: patch.doctorId ?? null,
        inSitemap: Boolean(patch.inSitemap),
        inDatabase: Boolean(patch.inDatabase),
        editableSource: Boolean(patch.editableSource),
        isPublished: patch.isPublished !== false,
        isIndexable: patch.isIndexable !== false,
        isEligible: patch.isEligible !== false,
        validationStatus: patch.validationStatus || "verified",
      });
      return existing;
    }

    if (patch.title && existing.sourceType === "sitemap_only") existing.title = patch.title;
    else if (patch.title && patch.preferTitle) existing.title = patch.title;

    if (patch.keywords) {
      const merged = [
        ...new Set(
          [existing.keywords, patch.keywords]
            .filter(Boolean)
            .join(", ")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        ),
      ].join(", ");
      existing.keywords = merged.slice(0, 1500);
    }
    if (patch.category && existing.category === "other") existing.category = patch.category;
    if (patch.seoPageId != null) {
      existing.seoPageId = patch.seoPageId;
      existing.sourceType = "db_seo_page";
      existing.inDatabase = true;
      existing.editableSource = Boolean(patch.editableSource);
      existing.isPublished = patch.isPublished;
      existing.isIndexable = patch.isIndexable;
      existing.isEligible = patch.isEligible;
      existing.validationStatus = patch.validationStatus;
    }
    if (patch.postId != null) {
      existing.postId = patch.postId;
      if (!existing.seoPageId) existing.sourceType = patch.sourceType;
      existing.inDatabase = true;
      existing.isPublished = patch.isPublished;
      existing.isEligible = existing.isEligible && patch.isPublished;
      if (!patch.isPublished) existing.validationStatus = "unpublished";
    }
    if (patch.doctorId != null) {
      existing.doctorId = patch.doctorId;
      if (!existing.seoPageId) existing.sourceType = "doctor";
      existing.inDatabase = true;
      existing.isPublished = existing.isPublished && patch.isPublished;
      if (!patch.isPublished) {
        existing.isEligible = false;
        existing.validationStatus = "unpublished";
      }
    }
    if (patch.inSitemap) existing.inSitemap = true;
    return existing;
  }

  // 1. Static Next.js app routes discovered on disk (including /)
  for (const routePath of staticRoutes) {
    const norm = normalizeDestinationUrl(routePath);
    if (!norm.ok) continue;
    const category = classifyDestination({ path: norm.path, sourceType: "static_page" });
    mergeEntry(norm, {
      title: slugToTitle(norm.path),
      category,
      sourceType: "static_page",
      inDatabase: false,
      editableSource: false,
      isPublished: true,
      isIndexable: true,
      isEligible: true,
    });
  }

  // Always guarantee homepage exists in registry
  const homeNorm = normalizeDestinationUrl("/");
  if (homeNorm.ok) {
    mergeEntry(homeNorm, {
      title: "Oracle Eye Hospital — Home",
      keywords: "Oracle Eye Hospital, Eye Hospital in Moradabad",
      category: "homepage",
      sourceType: "static_page",
    });
  }

  // 2. Code-based SEO landing pages ((seo_pages)/_lib/pages.js)
  for (const page of CODE_SEO_PAGES || []) {
    const norm = normalizeDestinationUrl(page.slug);
    if (!norm.ok) continue;
    mergeEntry(norm, {
      title: page.h1 || page.title || slugToTitle(page.slug),
      keywords: [page.keyword, page.category, page.doctor].filter(Boolean).join(", "),
      category: "seo_page",
      sourceType: "code_seo_page",
      preferTitle: true,
    });
  }

  // 3. Static public/sitemap.xml entries
  try {
    const staticEntries = getStaticPublicSitemapEntries();
    for (const item of staticEntries) {
      const norm = normalizeDestinationUrl(item.loc);
      if (!norm.ok) continue;
      mergeEntry(norm, {
        title: slugToTitle(norm.path),
        category: classifyDestination({ path: norm.path }),
        sourceType: norm.path === "/" ? "static_page" : "sitemap_only",
        inSitemap: true,
      });
    }
  } catch {
    // ignore missing static file
  }

  // 4. DB custom_sitemap_urls setting
  for (const item of dbCustomEntries) {
    const norm = normalizeDestinationUrl(item.loc);
    if (!norm.ok || excludedUrls.has(norm.canonicalUrl)) continue;
    mergeEntry(norm, {
      title: slugToTitle(norm.path),
      category: classifyDestination({ path: norm.path }),
      sourceType: "sitemap_only",
      inSitemap: true,
    });
  }

  // 5. DB SeoPages (track both eligible AND draft/noindex so invalid imports/URLs get rejected properly!)
  for (const page of seoPages) {
    const norm = normalizeDestinationUrl(page.slug);
    if (!norm.ok) continue;
    const isPublished = page.status === "published";
    const isIndexable = !page.noindex;
    let canonicalOk = true;
    if (page.canonicalUrl) {
      const canonNorm = normalizeDestinationUrl(page.canonicalUrl);
      canonicalOk = Boolean(canonNorm.ok && canonNorm.path === norm.path);
    }
    const isEligible = isPublished && isIndexable && canonicalOk;
    let validationStatus = "verified";
    if (!isPublished) validationStatus = "unpublished";
    else if (!isIndexable) validationStatus = "noindex";
    else if (!canonicalOk) validationStatus = "canonical_mismatch";

    mergeEntry(norm, {
      title: page.h1Title || page.metaTitle || slugToTitle(page.slug),
      keywords: [page.keywords, page.metaTitle].filter(Boolean).join(", "),
      category: classifyDestination({ path: norm.path, title: page.h1Title || "", sourceType: "db_seo_page", seoPage: page }),
      sourceType: "db_seo_page",
      seoPageId: page.id,
      inDatabase: true,
      editableSource: isPublished,
      isPublished,
      isIndexable,
      isEligible,
      validationStatus,
      preferTitle: true,
    });
  }

  // 6. DB Posts (BLOG & NEWS)
  for (const post of posts) {
    if (post.type === "NEWS") {
      // News items are listed on /news
      continue;
    }
    const customCanon = post.metaTags?.alternates?.canonical;
    const norm = normalizeDestinationUrl(customCanon || `/blog/${post.slug}`);
    if (!norm.ok) continue;
    const tagsStr = Array.isArray(post.tags) ? post.tags.join(", ") : "";
    mergeEntry(norm, {
      title: post.title || slugToTitle(post.slug),
      keywords: [post.category, tagsStr, post.subtitle].filter(Boolean).join(", "),
      category: "blog",
      sourceType: "blog",
      postId: post.id,
      inDatabase: true,
      isPublished: Boolean(post.published),
      isIndexable: true,
      isEligible: Boolean(post.published),
      validationStatus: post.published ? "verified" : "unpublished",
      preferTitle: true,
    });
  }

  // 7. DB Doctors
  for (const doc of doctors) {
    if (!doc.profileHref) continue;
    const norm = normalizeDestinationUrl(doc.profileHref);
    if (!norm.ok) continue;
    mergeEntry(norm, {
      title: `${doc.name}${doc.role ? ` — ${doc.role}` : ""}`,
      keywords: [doc.name, doc.role, doc.qualification].filter(Boolean).join(", "),
      category: "doctor",
      sourceType: "doctor",
      doctorId: doc.id,
      inDatabase: true,
      isPublished: Boolean(doc.active),
      isIndexable: true,
      isEligible: Boolean(doc.active),
      validationStatus: doc.active ? "verified" : "unpublished",
      preferTitle: true,
    });
  }

  // 8. Live fetched sitemap URLs
  const seenInSitemap = new Set();
  if (sitemapResult?.discoveredRaw?.length) {
    for (const item of sitemapResult.discoveredRaw) {
      const norm = normalizeDestinationUrl(item.rawUrl);
      if (!norm.ok) {
        invalidInputCount += 1;
        continue;
      }
      if (seenInSitemap.has(norm.path)) {
        duplicateCount += 1;
        continue;
      }
      seenInSitemap.add(norm.path);
      mergeEntry(norm, {
        title: slugToTitle(norm.path),
        category: classifyDestination({ path: norm.path }),
        sourceType: "sitemap_only",
        inSitemap: true,
      });
    }
  }

  // Finalize classification & unrelated/review flagging
  const entries = Array.from(byPath.values()).map((entry) => {
    const finalCategory = classifyDestination({
      path: entry.path,
      title: entry.title,
      sourceType: entry.sourceType,
      seoPage: entry.seoPageId ? true : null,
      post: entry.postId ? true : null,
      doctor: entry.doctorId ? true : null,
    });
    const review = detectUnrelatedDestination({
      slug: entry.slug,
      path: entry.path,
      title: entry.title,
      keywords: entry.keywords || "",
    });
    const canonicalOwnerPath = resolveCanonicalAliasOwner(entry.path);
    const ownerEntry = canonicalOwnerPath ? byPath.get(canonicalOwnerPath) : null;
    if (canonicalOwnerPath && ownerEntry && ownerEntry.isPublished && ownerEntry.isIndexable) {
      return {
        ...entry,
        category: finalCategory,
        isEligible: false,
        validationStatus: "canonical_mismatch",
        resolvedCanonicalUrl: `${SITE_URL}${canonicalOwnerPath}`,
        needsReview: true,
        reviewReason: `Canonical alias route — consolidate internal links to ${canonicalOwnerPath}`,
      };
    }
    return {
      ...entry,
      category: finalCategory,
      needsReview: review.needsReview,
      reviewReason: review.reviewReason,
    };
  });

  return {
    entries,
    duplicateCount,
    invalidInputCount,
  };
}

export async function syncUnifiedDestinations({
  sitemapUrl = DEFAULT_SITEMAP_URL,
  validateLive = true,
  revalidateAll = false,
  includeRemoteSitemap = true,
} = {}) {
  const startedAt = Date.now();
  const targetSitemapUrl = normalizeDestinationUrl(sitemapUrl)?.ok ? sitemapUrl.trim() : DEFAULT_SITEMAP_URL;

  const sitemapResult = includeRemoteSitemap
    ? await fetchAndParseSitemap(targetSitemapUrl)
    : {
        ok: true,
        sitemapUrl: targetSitemapUrl,
        nestedSitemaps: 0,
        totalDiscovered: 0,
        discoveredRaw: [],
        errors: [],
      };
  const { entries, duplicateCount, invalidInputCount } = await buildRegistrySnapshot({ sitemapResult });

  const existingRows = await prisma.internalDestination.findMany({
    select: {
      id: true,
      path: true,
      canonicalUrl: true,
      seoPageId: true,
      title: true,
      keywords: true,
      httpStatus: true,
      validationStatus: true,
      resolvedCanonicalUrl: true,
      lastValidatedAt: true,
      isEligible: true,
      isIndexable: true,
    },
  });
  const existingByPath = new Map(existingRows.map((row) => [row.path, row]));

  const now = new Date();
  const staleCutoffMs = 24 * 60 * 60 * 1000;

  // Determine which entries need live HTTP validation
  const toValidate = [];
  if (validateLive) {
    for (const entry of entries) {
      if (!entry.isPublished || !entry.isIndexable || entry.validationStatus === "canonical_mismatch") {
        continue;
      }
      const prev = existingByPath.get(entry.path);
      const isFresh =
        prev?.lastValidatedAt &&
        now.getTime() - new Date(prev.lastValidatedAt).getTime() < staleCutoffMs &&
        typeof prev.httpStatus === "number";
      if (revalidateAll || !prev || !isFresh) {
        toValidate.push(entry);
      } else {
        entry.httpStatus = prev.httpStatus;
        entry.validationStatus = prev.validationStatus;
        entry.resolvedCanonicalUrl = prev.resolvedCanonicalUrl;
        entry.lastValidatedAt = prev.lastValidatedAt;
        entry.isEligible = prev.isEligible;
        entry.isIndexable = prev.isIndexable;
        if (entry.sourceType === "sitemap_only" && prev.title) {
          entry.title = prev.title;
          if (prev.keywords && !entry.keywords) entry.keywords = prev.keywords;
        }
      }
    }
  }

  if (toValidate.length > 0) {
    await runWithConcurrency(toValidate, 8, async (entry) => {
      const check = await validateLiveInternalUrl(entry.canonicalUrl);
      entry.httpStatus = check.httpStatus;
      entry.lastValidatedAt = now;
      entry.resolvedCanonicalUrl = check.resolvedCanonicalUrl || entry.canonicalUrl;
      entry.isIndexable = check.isIndexable;
      entry.validationStatus = check.validationStatus;
      entry.isEligible = entry.isPublished && check.isEligible;
      if (check.liveTitle && (entry.sourceType === "sitemap_only" || entry.sourceType === "static_page")) {
        entry.title = check.liveTitle.slice(0, 390);
      }
      if (check.liveKeywords) {
        entry.keywords = [entry.keywords, check.liveKeywords].filter(Boolean).join(", ").slice(0, 1500);
      }
      // Re-run unrelated check with enriched live title
      const review = detectUnrelatedDestination({
        slug: entry.slug,
        path: entry.path,
        title: entry.title,
        keywords: entry.keywords || "",
      });
      entry.needsReview = review.needsReview;
      entry.reviewReason = review.reviewReason;
    });
  }

  // Persist into internal_destinations in batches (1 batch createMany + concurrent updates)
  const toCreate = [];
  const toUpdate = [];
  const seenSeoPageIds = new Set(existingRows.map((r) => r.seoPageId).filter(Boolean));
  const seenCanonUrls = new Set(existingRows.map((r) => r.canonicalUrl).filter(Boolean));
  for (const entry of entries) {
    const cleanCanon = String(entry.canonicalUrl || "").slice(0, 500);
    const cleanPath = String(entry.path || "/").slice(0, 400);
    const cleanSlug = String(entry.slug || "").slice(0, 300);
    const safeSeoPageId = entry.seoPageId && !seenSeoPageIds.has(entry.seoPageId) ? entry.seoPageId : null;
    if (safeSeoPageId) seenSeoPageIds.add(safeSeoPageId);

    const payload = {
      canonicalUrl: cleanCanon,
      path: cleanPath,
      slug: cleanSlug,
      title: String(entry.title || "").slice(0, 390),
      keywords: entry.keywords ? String(entry.keywords).slice(0, 2000) : null,
      category: String(entry.category || "other").slice(0, 32),
      sourceType: String(entry.sourceType || "sitemap_only").slice(0, 32),
      seoPageId: existingByPath.get(entry.path) ? entry.seoPageId : safeSeoPageId,
      postId: entry.postId ? String(entry.postId).slice(0, 64) : null,
      doctorId: entry.doctorId ?? null,
      inSitemap: Boolean(entry.inSitemap),
      inDatabase: Boolean(entry.inDatabase),
      editableSource: Boolean(entry.editableSource),
      isPublished: Boolean(entry.isPublished),
      isIndexable: Boolean(entry.isIndexable),
      isEligible: Boolean(entry.isEligible),
      needsReview: Boolean(entry.needsReview),
      reviewReason: entry.reviewReason ? String(entry.reviewReason).slice(0, 300) : null,
      validationStatus: String(entry.validationStatus || "verified").slice(0, 32),
      httpStatus: entry.httpStatus ?? null,
      resolvedCanonicalUrl: String(entry.resolvedCanonicalUrl ?? cleanCanon).slice(0, 500),
      lastValidatedAt: entry.lastValidatedAt ?? now,
      lastSyncedAt: now,
    };
    const existing = existingByPath.get(entry.path);
    if (existing) {
      toUpdate.push({ id: existing.id, payload });
    } else if (!seenCanonUrls.has(cleanCanon)) {
      seenCanonUrls.add(cleanCanon);
      toCreate.push(payload);
    }
  }

  if (toCreate.length > 0) {
    await prisma.internalDestination.createMany({
      data: toCreate,
      skipDuplicates: true,
    });
  }
  if (toUpdate.length > 0) {
    await runWithConcurrency(toUpdate, 20, async ({ id, payload }) => {
      await prisma.internalDestination.update({
        where: { id },
        data: payload,
      });
    });
  }

  // Backfill destinationId on any rules/suggestions pointing to SeoPage without destinationId yet
  const linkedSeoDests = await prisma.internalDestination.findMany({
    where: { seoPageId: { not: null } },
    select: { id: true, seoPageId: true },
  });
  for (const dest of linkedSeoDests) {
    await prisma.internalLinkRule.updateMany({
      where: { targetPageId: dest.seoPageId, destinationId: null },
      data: { destinationId: dest.id },
    });
  }

  const validCount = entries.filter((e) => e.isEligible).length;
  const invalidCount = invalidInputCount + entries.filter((e) => !e.isEligible).length;
  const reviewFlaggedCount = entries.filter((e) => e.needsReview).length;

  const sourceBreakdown = {};
  for (const entry of entries) {
    sourceBreakdown[entry.category] = (sourceBreakdown[entry.category] || 0) + 1;
  }

  const stats = {
    sitemapUrl: targetSitemapUrl,
    sitemapReachable: sitemapResult.ok,
    sitemapErrors: sitemapResult.errors,
    lastSyncAt: now.toISOString(),
    nestedSitemaps: sitemapResult.nestedSitemaps,
    totalDiscovered: sitemapResult.totalDiscovered,
    totalRegistry: entries.length,
    validCount,
    invalidCount,
    duplicateCount,
    reviewFlaggedCount,
    liveCheckedCount: toValidate.length,
    durationMs: Date.now() - startedAt,
    sourceBreakdown,
  };

  await prisma.internalLinkSettings.upsert({
    where: { id: 1 },
    update: {
      sitemapUrl: targetSitemapUrl,
      lastSitemapSyncAt: now,
      lastSyncStats: stats,
    },
    create: {
      id: 1,
      sitemapUrl: targetSitemapUrl,
      lastSitemapSyncAt: now,
      lastSyncStats: stats,
    },
  });

  return stats;
}

let bootstrapPromise = null;

export async function ensureDestinationsBootstrapped() {
  const count = await prisma.internalDestination.count();
  if (count > 0) return false;
  // Fast local DB + codebase bootstrap without blocking dashboard requests on self-HTTP sitemap fetch
  if (!bootstrapPromise) {
    bootstrapPromise = syncUnifiedDestinations({
      validateLive: false,
      includeRemoteSitemap: false,
    }).finally(() => {
      bootstrapPromise = null;
    });
  }
  await bootstrapPromise;
  return true;
}

export async function queryDestinations({
  search = "",
  category = "all",
  eligibleOnly = true,
  needsReview = "all",
  includeIds = [],
  page = 1,
  pageSize = 25,
} = {}) {
  await ensureDestinationsBootstrapped();

  const where = {};
  if (eligibleOnly) {
    where.isEligible = true;
  }
  if (category && category !== "all") {
    where.category = category;
  }
  if (needsReview === "only" || needsReview === true) {
    where.needsReview = true;
  } else if (needsReview === "clean") {
    where.needsReview = false;
  }

  const trimmed = String(search || "").trim();
  if (trimmed) {
    where.OR = [
      { title: { contains: trimmed, mode: "insensitive" } },
      { slug: { contains: trimmed, mode: "insensitive" } },
      { canonicalUrl: { contains: trimmed, mode: "insensitive" } },
      { path: { contains: trimmed, mode: "insensitive" } },
      { keywords: { contains: trimmed, mode: "insensitive" } },
    ];
  }

  const safePage = Math.max(1, Number(page) || 1);
  const safePageSize = Math.min(100, Math.max(1, Number(pageSize) || 25));

  const [rows, total, groupedCategories, eligibleTotal, reviewTotal, invalidTotal, settings] = await Promise.all([
    prisma.internalDestination.findMany({
      where,
      orderBy: [{ needsReview: "asc" }, { inDatabase: "desc" }, { title: "asc" }],
      skip: (safePage - 1) * safePageSize,
      take: safePageSize,
    }),
    prisma.internalDestination.count({ where }),
    prisma.internalDestination.groupBy({
      by: ["category"],
      where: eligibleOnly ? { isEligible: true } : undefined,
      _count: true,
    }),
    prisma.internalDestination.count({ where: { isEligible: true } }),
    prisma.internalDestination.count({ where: { needsReview: true } }),
    prisma.internalDestination.count({ where: { isEligible: false } }),
    prisma.internalLinkSettings.findUnique({ where: { id: 1 } }),
  ]);

  let pinned = [];
  if (Array.isArray(includeIds) && includeIds.length > 0) {
    const cleanIds = includeIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (cleanIds.length > 0) {
      pinned = await prisma.internalDestination.findMany({ where: { id: { in: cleanIds } } });
    }
  }

  const categoryCounts = {};
  for (const item of groupedCategories) {
    categoryCounts[item.category] = item._count;
  }

  return {
    rows,
    pinned,
    pagination: {
      page: safePage,
      pageSize: safePageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / safePageSize)),
    },
    counts: {
      eligibleTotal,
      reviewTotal,
      invalidTotal,
      categoryCounts,
    },
    syncInfo: {
      sitemapUrl: settings?.sitemapUrl || DEFAULT_SITEMAP_URL,
      lastSitemapSyncAt: settings?.lastSitemapSyncAt || null,
      lastSyncStats: settings?.lastSyncStats || null,
    },
  };
}

export async function validateAndUpsertCustomDestination(rawUrl, { save = true } = {}) {
  const norm = normalizeDestinationUrl(rawUrl);
  if (!norm.ok) {
    return { ok: false, error: norm.reason, errorCode: norm.errorCode };
  }

  // Enforce DB unpublished / noindex checks first
  const [seoPage, post] = await Promise.all([
    prisma.seoPage.findFirst({ where: { slug: norm.slug } }),
    norm.path.startsWith("/blog/")
      ? prisma.post.findFirst({ where: { slug: norm.path.replace(/^\/blog\//, ""), type: "BLOG" } })
      : null,
  ]);

  if (seoPage && (seoPage.status !== "published" || seoPage.noindex)) {
    return {
      ok: false,
      error: seoPage.noindex
        ? "Destination SEO page is marked noindex in the database."
        : `Destination SEO page is currently ${seoPage.status} (must be published).`,
      errorCode: seoPage.noindex ? "noindex" : "unpublished",
    };
  }
  if (post && !post.published) {
    return {
      ok: false,
      error: "Destination blog post is unpublished (draft).",
      errorCode: "unpublished",
    };
  }

  const existing = await prisma.internalDestination.findUnique({ where: { path: norm.path } });
  const live = await validateLiveInternalUrl(norm.canonicalUrl);
  if (!live.isEligible) {
    return {
      ok: false,
      error: live.reason || `Destination failed validation (${live.validationStatus}).`,
      errorCode: live.validationStatus,
      httpStatus: live.httpStatus,
      resolvedCanonicalUrl: live.resolvedCanonicalUrl || null,
    };
  }

  const title = seoPage?.h1Title || post?.title || live.liveTitle || existing?.title || slugToTitle(norm.path);
  const keywords = seoPage?.keywords || live.liveKeywords || existing?.keywords || null;
  const category = classifyDestination({ path: norm.path, title, seoPage, post });
  const review = detectUnrelatedDestination({ slug: norm.slug, path: norm.path, title, keywords: keywords || "" });

  if (!save && existing) {
    return { ok: true, destination: existing, live };
  }

  const now = new Date();
  const destination = await prisma.internalDestination.upsert({
    where: { path: norm.path },
    update: {
      canonicalUrl: norm.canonicalUrl,
      title: title.slice(0, 390),
      keywords: keywords ? keywords.slice(0, 2000) : null,
      category,
      sourceType: seoPage ? "db_seo_page" : post ? "blog" : existing?.sourceType || "custom",
      seoPageId: seoPage?.id ?? existing?.seoPageId ?? null,
      postId: post?.id ?? existing?.postId ?? null,
      inDatabase: Boolean(seoPage || post || existing?.inDatabase),
      editableSource: Boolean(seoPage && seoPage.status === "published"),
      isPublished: true,
      isIndexable: true,
      isEligible: true,
      needsReview: review.needsReview,
      reviewReason: review.reviewReason,
      validationStatus: "verified",
      httpStatus: live.httpStatus,
      resolvedCanonicalUrl: live.resolvedCanonicalUrl || norm.canonicalUrl,
      lastValidatedAt: now,
    },
    create: {
      canonicalUrl: norm.canonicalUrl,
      path: norm.path,
      slug: norm.slug,
      title: title.slice(0, 390),
      keywords: keywords ? keywords.slice(0, 2000) : null,
      category,
      sourceType: seoPage ? "db_seo_page" : post ? "blog" : "custom",
      seoPageId: seoPage?.id ?? null,
      postId: post?.id ?? null,
      inSitemap: false,
      inDatabase: Boolean(seoPage || post),
      editableSource: Boolean(seoPage && seoPage.status === "published"),
      isPublished: true,
      isIndexable: true,
      isEligible: true,
      needsReview: review.needsReview,
      reviewReason: review.reviewReason,
      validationStatus: "verified",
      httpStatus: live.httpStatus,
      resolvedCanonicalUrl: live.resolvedCanonicalUrl || norm.canonicalUrl,
      lastValidatedAt: now,
    },
  });

  return { ok: true, destination, live };
}

export async function resolveRuleDestinationInput({ destinationId, destinationUrl, targetPageId } = {}) {
  await ensureDestinationsBootstrapped();

  if (destinationId !== undefined && destinationId !== null && destinationId !== "") {
    const id = Number(destinationId);
    if (!Number.isInteger(id) || id < 1) {
      return { ok: false, error: "Invalid destination ID.", status: 400 };
    }
    const dest = await prisma.internalDestination.findUnique({ where: { id } });
    if (!dest) return { ok: false, error: "Selected destination was not found in registry.", status: 404 };
    if (!dest.isPublished || !dest.isIndexable || !dest.isEligible) {
      return {
        ok: false,
        error: `Destination is not eligible (${dest.validationStatus}). Choose a published, indexable canonical URL.`,
        status: 400,
      };
    }
    return { ok: true, destination: dest, targetPageId: dest.seoPageId ?? null };
  }

  if (typeof destinationUrl === "string" && destinationUrl.trim()) {
    const norm = normalizeDestinationUrl(destinationUrl.trim());
    if (!norm.ok) return { ok: false, error: norm.reason, status: 400 };
    let dest = await prisma.internalDestination.findUnique({ where: { path: norm.path } });
    if (!dest) {
      const checked = await validateAndUpsertCustomDestination(norm.canonicalUrl, { save: true });
      if (!checked.ok) return { ok: false, error: checked.error, status: 422 };
      dest = checked.destination;
    }
    if (!dest.isPublished || !dest.isIndexable || !dest.isEligible) {
      return {
        ok: false,
        error: `Destination URL (${dest.path}) is ${dest.validationStatus} and cannot be targeted.`,
        status: 400,
      };
    }
    return { ok: true, destination: dest, targetPageId: dest.seoPageId ?? null };
  }

  if (targetPageId !== undefined && targetPageId !== null && targetPageId !== "") {
    const seoId = Number(targetPageId);
    if (!Number.isInteger(seoId) || seoId < 1) {
      return { ok: false, error: "Invalid destination SEO page ID.", status: 400 };
    }
    const seoPage = await prisma.seoPage.findUnique({ where: { id: seoId } });
    if (!seoPage || seoPage.status !== "published" || seoPage.noindex) {
      return { ok: false, error: "Destination SEO page must be published and indexable.", status: 400 };
    }
    const norm = normalizeDestinationUrl(seoPage.slug);
    if (!norm.ok) return { ok: false, error: norm.reason, status: 400 };
    let dest = await prisma.internalDestination.findUnique({ where: { path: norm.path } });
    if (!dest) {
      dest = await prisma.internalDestination.upsert({
        where: { path: norm.path },
        update: { seoPageId: seoPage.id, isEligible: true, isPublished: true, isIndexable: true },
        create: {
          canonicalUrl: norm.canonicalUrl,
          path: norm.path,
          slug: norm.slug,
          title: seoPage.h1Title || seoPage.metaTitle || slugToTitle(norm.path),
          keywords: seoPage.keywords || null,
          category: classifyDestination({ path: norm.path, title: seoPage.h1Title || "", sourceType: "db_seo_page", seoPage }),
          sourceType: "db_seo_page",
          seoPageId: seoPage.id,
          inDatabase: true,
          editableSource: true,
          isPublished: true,
          isIndexable: true,
          isEligible: true,
          validationStatus: "verified",
        },
      });
    }
    return { ok: true, destination: dest, targetPageId: seoPage.id };
  }

  return { ok: false, error: "Choose a destination page or enter a valid internal destination URL.", status: 400 };
}
