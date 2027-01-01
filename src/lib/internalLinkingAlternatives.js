import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { load } from "cheerio";
import { prisma } from "@/lib/prisma";
import { SITE_URL } from "@/lib/siteUrl";
import { parseBlogBody } from "@/lib/parseBlogBody";
import { sanitizeHtml } from "@/lib/sanitizeHtml";
import { getOrphanCacheStore, invalidateOrphanDirectoryCache } from "@/lib/internalLinkingCache";
import {
  canonicalTarget,
  expandAliasPaths,
  extractPageScanSnapshot,
  findBestReverseMatchInSnapshot,
  normalizeInternalPath,
  phrasesForDestination,
  resolvePageLinkCapacity,
  transformHtmlWithLink,
} from "@/lib/internalLinkingCore.mjs";
import {
  buildDestinationTopicProfile,
  DEFAULT_SCORING_CONFIG,
  evaluateSuggestionRelevance,
  stripHtmlToText,
} from "@/lib/internalLinkingRelevance.mjs";
import {
  evaluateAndTransformSuggestion,
  evaluateSuggestionRowsAuthoritative,
  getCapacityPolicy,
  getInternalLinkSettings,
  getScoringConfig,
} from "@/lib/internalLinkingService";
import { classifyDestination, slugToTitle } from "@/lib/internalLinkingDestinations";
import { buildSitewideLinkDirectory, getPublicCrawlCache } from "@/lib/internalLinkingOrphans";

const cacheStore = getOrphanCacheStore();

function stripTrailingSlashes(p) {
  const s = String(p || "/").replace(/\/+$/, "").toLowerCase();
  return s || "/";
}

function digest(value) {
  return createHash("sha256").update(value).digest("hex").slice(0, 48);
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildBlogLocationsForSearch(post) {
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
        sectionHeading: "Introduction",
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
                sectionHeading: `${heading} (Bullet #${iIdx + 1})`,
                html: itemHtml,
              });
            }
          });
        } else if (typeof blk?.text === "string" && blk.text.trim()) {
          locations.push({
            location: { kind: "blog_section", sectionIndex: sIdx, blockIndex: bIdx },
            sectionHeading: heading,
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
            sectionHeading: blk.heading || `Article Block #${idx + 1}`,
            html,
          });
        }
      });
    } else {
      locations.push({
        location: { kind: "blog_body" },
        sectionHeading: "Article Body",
        html: post.body,
      });
    }
  }

  const faqs = Array.isArray(post.faqs) ? post.faqs : [];
  faqs.forEach((faq, fIdx) => {
    if (typeof faq?.answer === "string" && faq.answer.trim()) {
      locations.push({
        location: { kind: "blog_faq", faqIndex: fIdx },
        sectionHeading: `FAQ #${fIdx + 1}`,
        html: faq.answer,
      });
    }
  });

  return locations;
}

/**
 * Extracts readable paragraph & heading blocks from static Next.js template files (read-only).
 * Cached in memory for 5 minutes so Vercel and local discovery stay fast.
 */
export function extractStaticSourceParagraphs() {
  const now = Date.now();
  if (cacheStore.staticParagraphSourcesCache && now < cacheStore.staticParagraphSourcesExpiresAt) {
    return cacheStore.staticParagraphSourcesCache;
  }

  const sources = [];
  const appRoot = path.join(process.cwd(), "src", "app");
  if (!fs.existsSync(appRoot)) {
    cacheStore.staticParagraphSourcesCache = [];
    cacheStore.staticParagraphSourcesExpiresAt = now + 5 * 60 * 1000;
    return [];
  }

  const seenPaths = new Set();
  const candidates = [];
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
        if (["admin", "api"].includes(entry.name) || entry.name.startsWith("_")) continue;
        walk(full);
      } else if (/^page\.(jsx?|tsx?)$/.test(entry.name)) {
        const rel = path.relative(appRoot, full).replace(/\\/g, "/");
        const segs = rel.split("/");
        segs.pop();
        const pubSegs = segs.filter((s) => !(s.startsWith("(") && s.endsWith(")")));
        if (pubSegs.some((s) => s.startsWith("[") || s === "login")) continue;
        const routePath = stripTrailingSlashes(pubSegs.length ? `/${pubSegs.join("/")}` : "/");
        candidates.push({ file: full, relFile: path.relative(process.cwd(), full).replace(/\\/g, "/"), routePath });
      }
    }
  };
  walk(appRoot);

  const homeClientFile = path.join(appRoot, "HomeClient.jsx");
  if (fs.existsSync(homeClientFile)) {
    candidates.push({
      file: homeClientFile,
      relFile: "src/app/HomeClient.jsx",
      routePath: "/",
    });
  }

  for (const item of candidates) {
    let code = "";
    try {
      code = fs.readFileSync(item.file, "utf8");
    } catch {
      continue;
    }
    if (!code || (!code.includes("<p") && !code.includes("<li"))) continue;

    // Normalize JSX Link/comments lightly before Cheerio parsing
    const cleanedMarkup = code
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, " ")
      .replace(/\{\s*["']\s*["']\s*\}/g, " ")
      .replace(/<Link\b/gi, "<a")
      .replace(/<\/Link>/gi, "</a>");

    const $ = load(cleanedMarkup, null, false);
    const existingInternalPaths = new Set();
    let currentInternalCount = 0;

    $("a[href]").each((_, el) => {
      const href = String($(el).attr("href") || "").trim();
      const norm = normalizeInternalPath(href, SITE_URL);
      if (norm) {
        const cleanNorm = stripTrailingSlashes(norm);
        if (cleanNorm !== item.routePath) {
          existingInternalPaths.add(cleanNorm);
          currentInternalCount += 1;
        }
      }
    });

    const h1Title = stripHtmlToText($("h1").first().html() || "") || slugToTitle(item.routePath);
    const blocks = [];
    let currentHeading = h1Title;

    $("h1, h2, h3, h4, p, li").each((idx, el) => {
      const tag = String(el.tagName || "").toLowerCase();
      if (["h1", "h2", "h3", "h4"].includes(tag)) {
        const txt = stripHtmlToText($(el).html() || "");
        if (txt && txt.length >= 3 && !/[{};()=>]/.test(txt)) {
          currentHeading = txt;
        }
        return;
      }
      const rawHtml = $(el).html() || "";
      const text = stripHtmlToText(rawHtml);
      // Skip JSX expressions or overly short nav items
      if (!text || text.length < 40 || /(?:\{|\}|className=|export default|=>)/.test(text)) return;
      blocks.push({
        location: { kind: "static_block", index: idx, tag },
        locationKey: `static:${item.routePath}:${idx}`,
        sectionHeading: currentHeading,
        paragraphText: text,
        rawHtml: `<${tag}>${rawHtml}</${tag}>`,
      });
    });

    if (!blocks.length) continue;

    // If duplicate routePath (e.g. page.jsx wrapper + HomeClient.jsx), keep richest block count
    if (seenPaths.has(item.routePath)) {
      const prevIdx = sources.findIndex((s) => s.path === item.routePath);
      if (prevIdx >= 0 && sources[prevIdx].blocks.length < blocks.length) {
        sources[prevIdx] = {
          sourceKey: `static:${item.routePath}`,
          sourceMode: "static_template",
          sourceLabel: "Read-Only Static Template",
          editable: false,
          filePath: item.relFile,
          path: item.routePath,
          slug: item.routePath.slice(1),
          title: h1Title,
          canonicalUrl: item.routePath === "/" ? SITE_URL : `${SITE_URL}${item.routePath}`,
          category: item.routePath === "/" ? "homepage" : classifyDestination({ path: item.routePath }),
          existingInternalPaths,
          currentInternalCount,
          blocks,
        };
      }
      continue;
    }

    seenPaths.add(item.routePath);
    sources.push({
      sourceKey: `static:${item.routePath}`,
      sourceMode: "static_template",
      sourceLabel: "Read-Only Static Template",
      editable: false,
      filePath: item.relFile,
      path: item.routePath,
      slug: item.routePath.slice(1),
      title: h1Title,
      canonicalUrl: item.routePath === "/" ? SITE_URL : `${SITE_URL}${item.routePath}`,
      category: item.routePath === "/" ? "homepage" : classifyDestination({ path: item.routePath }),
      existingInternalPaths,
      currentInternalCount,
      blocks,
    });
  }

  cacheStore.staticParagraphSourcesCache = sources;
  cacheStore.staticParagraphSourcesExpiresAt = now + 5 * 60 * 1000;
  return sources;
}

/**
 * Preloads & parses all eligible published content sources once per alternative-search request:
 * - Editable DB SEO pages (status=published, noindex=false, below maxLinksPerPage)
 * - Published Blogs (type=BLOG, published=true)
 * - Static Service / Doctor / Info templates (from codebase, read-only)
 */
async function loadEligibleAlternativeSources(settings, capacityPolicy = null) {
  const effectivePolicy = capacityPolicy || (await getCapacityPolicy(prisma, settings));
  const [seoPages, blogs] = await Promise.all([
    prisma.seoPage.findMany({
      where: { status: "published", noindex: false },
      select: {
        id: true,
        slug: true,
        h1Title: true,
        keywords: true,
        canonicalUrl: true,
        status: true,
        noindex: true,
        sections: true,
        faqs: true,
      },
      orderBy: { id: "asc" },
    }),
    prisma.post.findMany({
      where: { type: "BLOG", published: true },
      select: {
        id: true,
        slug: true,
        title: true,
        category: true,
        tags: true,
        body: true,
        fullContent: true,
        faqs: true,
      },
      orderBy: { id: "desc" },
    }),
  ]);

  const staticSources = extractStaticSourceParagraphs();
  const sources = [];

  for (const seo of seoPages) {
    if (!canonicalTarget(seo, SITE_URL)) continue;
    const snap = extractPageScanSnapshot(seo, SITE_URL, {
      excludeNonContextualFromLimit: effectivePolicy.excludeNonContextualFromLimit !== false,
    });
    const cap = resolvePageLinkCapacity(seo, effectivePolicy, snap);
    const maxLinksPerPage = cap.maxLinks;
    const remainingCapacity = Math.max(0, maxLinksPerPage - snap.currentInternalCount);
    const seoPath = stripTrailingSlashes(`/${seo.slug}`);

    sources.push({
      sourceKey: `seo:${seo.id}`,
      sourceMode: "editable_db_seo",
      sourceLabel: "Editable DB SEO Page",
      editable: true,
      seoPageId: seo.id,
      postId: null,
      filePath: null,
      page: seo,
      path: seoPath,
      slug: seo.slug,
      title: seo.h1Title,
      keywords: seo.keywords || "",
      canonicalUrl: seo.canonicalUrl || `${SITE_URL}${seoPath}`,
      category: "seo_page",
      existingInternalPaths: snap.existingInternalPaths,
      currentInternalCount: snap.currentInternalCount,
      maxLinks: maxLinksPerPage,
      remainingCapacity,
      overLinkLimit: snap.currentInternalCount >= maxLinksPerPage,
      blockSnapshots: snap.blockSnapshots,
      blocks: snap.blockSnapshots.map((b) => ({
        location: b.location,
        locationKey: b.locationKey,
        sectionHeading: b.sectionHeading,
        paragraphText: b.paragraphText,
        rawHtml: b.rawHtml || null,
      })),
    });
  }

  for (const blog of blogs) {
    const blogPath = stripTrailingSlashes(`/blog/${blog.slug}`);
    const locations = buildBlogLocationsForSearch(blog);
    const existingInternalPaths = new Set();
    let currentInternalCount = 0;
    const blocks = [];

    for (const loc of locations) {
      const $ = load(String(loc.html || ""), null, false);
      $("a").each((_, el) => {
        const norm = normalizeInternalPath(String($(el).attr("href") || ""), SITE_URL);
        if (norm) {
          const cleanNorm = stripTrailingSlashes(norm);
          if (cleanNorm !== blogPath) {
            existingInternalPaths.add(cleanNorm);
            currentInternalCount += 1;
          }
        }
      });
      const text = $.root().text().replace(/\s+/g, " ").trim() || stripHtmlToText(loc.html);
      if (text && text.length >= 35) {
        blocks.push({
          location: loc.location,
          locationKey: `blog:${blog.id}:${JSON.stringify(loc.location)}`,
          sectionHeading: loc.sectionHeading,
          paragraphText: text,
          rawHtml: loc.html,
        });
      }
    }

    if (!blocks.length) continue;

    const blogWords = blocks.map((b) => b.paragraphText).join(" ").split(/\s+/).filter(Boolean).length;
    const blogCap = resolvePageLinkCapacity({ path: blogPath, slug: `blog/${blog.slug}` }, effectivePolicy, { wordCount: blogWords });
    const tagsStr = Array.isArray(blog.tags) ? blog.tags.join(", ") : String(blog.category || "");
    sources.push({
      sourceKey: `blog:${blog.id}`,
      sourceMode: "db_blog",
      sourceLabel: "Published Blog (Blog Admin)",
      editable: false,
      editableInBlogAdmin: true,
      seoPageId: null,
      postId: blog.id,
      filePath: `/admin/blog/${blog.id}/edit`,
      page: { id: blog.id, slug: `blog/${blog.slug}`, h1Title: blog.title, keywords: tagsStr, category: "blog", sourceType: "blog" },
      path: blogPath,
      slug: `blog/${blog.slug}`,
      title: blog.title,
      keywords: tagsStr,
      canonicalUrl: `${SITE_URL}${blogPath}`,
      category: "blog",
      existingInternalPaths,
      currentInternalCount,
      maxLinks: blogCap.maxLinks,
      remainingCapacity: Math.max(0, blogCap.maxLinks - currentInternalCount),
      overLinkLimit: currentInternalCount >= blogCap.maxLinks,
      blocks,
    });
  }

  for (const st of staticSources) {
    const stWords = (st.blocks || []).map((b) => b.paragraphText).join(" ").split(/\s+/).filter(Boolean).length;
    const stCap = resolvePageLinkCapacity({ path: st.path, slug: st.slug }, effectivePolicy, { wordCount: stWords });
    sources.push({
      ...st,
      page: { slug: st.slug, path: st.path, h1Title: st.title, keywords: "", category: st.category, sourceType: "static_page" },
      maxLinks: stCap.maxLinks,
      remainingCapacity: Math.max(0, stCap.maxLinks - st.currentInternalCount),
      overLinkLimit: st.currentInternalCount >= stCap.maxLinks,
    });
  }

  return sources;
}

function generateContentOpportunityRecommendation(destination, destProfile) {
  const cleanTitle = destProfile.cleanTitle || destination?.title || "this page";
  const kw = destProfile.primaryKeyword || cleanTitle;
  const clusterLabel = destProfile.topicCluster.replaceAll("_", " ");
  const isClinical = !["hospital_location", "doctor", "commercial"].includes(destProfile.pageRole);

  const suggestedParagraph = isClinical
    ? `Patients experiencing symptoms or seeking specialist guidance for ${kw} can consult Oracle Eye Hospital's ${clusterLabel} specialists for diagnostic evaluation and evidence-based care tailored to their visual needs.`
    : `Patients looking for ${kw} at Oracle Eye Hospital can review clinic facilities, specialist availability, and appointment guidance in our hospital overview.`;

  const suggestedBlogTopic = isClinical
    ? `Complete Patient Guide to ${cleanTitle}: Symptoms, Evaluation & Treatment Options at Oracle Eye Hospital`
    : `${cleanTitle} at Oracle Eye Hospital Moradabad: Patient Care & Service Overview`;

  return {
    statusLabel: "Content opportunity — no suitable source found",
    recommendedSectionTarget: `Add a dedicated 2–3 sentence subsection inside a related ${isClinical ? clusterLabel : "overview/service"} page or write a focused supporting article.`,
    recommendedParagraph: suggestedParagraph,
    recommendedBlogTopic: suggestedBlogTopic,
  };
}

function buildManualRecommendation(source, matchedText, destinationUrl, sectionHeading) {
  const snippetHtml = `<a href="${escapeHtml(destinationUrl)}">${escapeHtml(matchedText)}</a>`;
  const jsxSnippet = `<Link href="${escapeHtml(new URL(destinationUrl).pathname)}">${escapeHtml(matchedText)}</Link>`;

  if (source.sourceMode === "db_blog") {
    return {
      mode: "db_blog",
      instruction: `Open Blog Post #${source.postId} in Blog Admin, locate section "${sectionHeading || "Article Body"}", and link "${matchedText}" to ${destinationUrl}.`,
      editHref: `/admin/blog/${source.postId}/edit`,
      snippetHtml,
      snippetLabel: "HTML Snippet",
    };
  }
  return {
    mode: source.sourceMode,
    instruction: `Read-only static template (${source.filePath || source.path}). Update section "${sectionHeading || "Page Content"}" in code to link "${matchedText}" to ${new URL(destinationUrl).pathname}.`,
    editHref: null,
    snippetHtml: jsxSnippet,
    snippetLabel: "Next.js <Link> Snippet",
  };
}

/**
 * Pure alternative finder across loaded content sources with source diversity weighting,
 * link-limit & already-linked exclusion, rejected/duplicate protection, and manual instructions.
 */
export function searchAlternativeSourcesForTarget({
  destination,
  rules = [],
  allActiveRules = null,
  allSources = [],
  blockedSourcePageIds = new Set(),
  existingSuggestionsForDest = [],
  sourceUsageCounts = new Map(),
  settings = { maxLinksPerPage: 5 },
  scoringConfig = DEFAULT_SCORING_CONFIG,
  maxResults = 5,
}) {
  const destProfile = buildDestinationTopicProfile(destination);
  const targetUrl = destination?.canonicalUrl || `${SITE_URL}${destProfile.path}`;
  const targetPath = stripTrailingSlashes(destProfile.path);
  const cleanSlug = String(destination?.slug || targetPath.slice(1)).replace(/^\/+|\/+$/g, "").toLowerCase();
  const minThreshold = Math.max(scoringConfig.reviewMin ?? 80, Math.round(Number(settings?.relevanceThreshold ?? 0.8) * 100));
  const effScoring = { ...scoringConfig, reviewMin: minThreshold };

  const phrases = phrasesForDestination(destination, rules, { includeSynonyms: true, allActiveRules });
  if (!phrases.length) {
    return {
      destination: {
        id: destination.id ?? null,
        seoPageId: destination.seoPageId ?? null,
        title: destination.title || destProfile.cleanTitle,
        path: targetPath,
        canonicalUrl: targetUrl,
        topicCluster: destProfile.topicCluster,
        primaryKeyword: destProfile.primaryKeyword,
      },
      alternatives: [],
      noSuitableSource: true,
      contentOpportunity: generateContentOpportunityRecommendation(destination, destProfile),
    };
  }

  // Track existing queued / applied / rejected records so we NEVER duplicate or regenerate rejected items
  const rejectedDedupeKeys = new Set();
  const rejectedSourcePhraseKeys = new Set();
  const existingQueuedPairs = new Set();
  const activeQueuedKeyByPair = new Map();

  for (const sug of existingSuggestionsForDest) {
    if (sug.dedupeKey && sug.status === "rejected") rejectedDedupeKeys.add(sug.dedupeKey);
    if (sug.status === "rejected" && sug.sourcePageId && sug.matchedPhrase) {
      rejectedSourcePhraseKeys.add(`${sug.sourcePageId}:${sug.matchedPhrase.toLowerCase()}`);
    }
    if (sug.sourcePageId && ["pending", "needs_review", "applied"].includes(sug.status)) {
      existingQueuedPairs.add(sug.sourcePageId);
      if (sug.status !== "applied") {
        activeQueuedKeyByPair.set(`${sug.sourcePageId}:${String(sug.matchedPhrase || "").toLowerCase()}`, sug.id);
      }
    }
  }

  const candidateMatches = [];

  for (const src of allSources) {
    // Exclude self-links
    if (src.path === targetPath) continue;
    if (destination.seoPageId && src.seoPageId === destination.seoPageId) continue;

    // Requirement 6: Exclude source pages that reached maxLinksPerPage (strictly enforced for editable & static)
    if (src.overLinkLimit) continue;

    // Exclude original blocked source page(s) when finding *alternative* sources
    if (src.seoPageId && blockedSourcePageIds.has(src.seoPageId)) continue;

    // Requirement 7: Exclude pages where destination URL (or any canonical alias) is already linked
    const targetAliases = expandAliasPaths(targetPath);
    let alreadyLinkedOnPage = false;
    for (const aliasPath of targetAliases) {
      if (src.existingInternalPaths.has(aliasPath)) {
        alreadyLinkedOnPage = true;
        break;
      }
    }
    if (alreadyLinkedOnPage) continue;

    // Exclude editable DB SEO sources that already have an active applied/valid suggestion to this dest
    if (src.seoPageId && existingQueuedPairs.has(src.seoPageId)) continue;

    let bestForSource = null;

    if (src.sourceMode === "editable_db_seo" && src.blockSnapshots) {
      const match = findBestReverseMatchInSnapshot(src.blockSnapshots, phrases, {
        source: src.page,
        destination,
        scoringConfig: effScoring,
      });
      if (match && match.evaluation?.valid) {
        const dKey = digest([
          src.seoPageId,
          destination.id || destination.seoPageId || targetUrl,
          JSON.stringify(match.location),
          match.matchedPhrase.toLowerCase(),
        ].join("|"));
        if (
          !rejectedDedupeKeys.has(dKey) &&
          !rejectedSourcePhraseKeys.has(`${src.seoPageId}:${match.matchedPhrase.toLowerCase()}`)
        ) {
          const previewEval = transformHtmlWithLink(
            src.page ? match.rawHtml || findHtmlFromSourceBlock(src.page, match.location) : "",
            match.matchedPhrase,
            targetUrl
          );
          if (previewEval.ok) {
            bestForSource = {
              src,
              location: match.location,
              dedupeKey: dKey,
              matchedPhrase: match.matchedPhrase,
              anchorText: previewEval.matchedText || match.anchorText,
              sectionHeading: match.sectionHeading,
              paragraphText: match.paragraphText,
              beforeHtml: sanitizeHtml(findHtmlFromSourceBlock(src.page, match.location) || ""),
              afterHtml: sanitizeHtml(previewEval.html),
              evaluation: match.evaluation,
              queuedSuggestionId: activeQueuedKeyByPair.get(`${src.seoPageId}:${match.matchedPhrase.toLowerCase()}`) || null,
            };
          }
        }
      }
    } else {
      // Blog or static read-only template blocks
      for (const blk of src.blocks || []) {
        for (const entry of phrases) {
          const evalRes = evaluateSuggestionRelevance({
            source: src.page,
            destination,
            anchorPhrase: entry.phrase,
            paragraphText: blk.paragraphText,
            sectionHeading: blk.sectionHeading || "",
            matchType: entry.matchType || (entry.isRuleMatch ? "explicit_rule" : "title_topic"),
            isRuleMatch: Boolean(entry.isRuleMatch || entry.ruleId),
            scoringConfig: effScoring,
          });
          if (!evalRes.valid) continue;

          const tx = transformHtmlWithLink(blk.rawHtml || `<p>${escapeHtml(blk.paragraphText)}</p>`, entry.phrase, targetUrl);
          if (!tx.ok) continue;

          if (
            !bestForSource ||
            evalRes.score > bestForSource.evaluation.score ||
            (evalRes.score === bestForSource.evaluation.score && entry.phrase.length > bestForSource.matchedPhrase.length)
          ) {
            bestForSource = {
              src,
              location: blk.location,
              dedupeKey: null,
              matchedPhrase: entry.phrase,
              anchorText: tx.matchedText || entry.phrase,
              sectionHeading: blk.sectionHeading,
              paragraphText: blk.paragraphText,
              beforeHtml: sanitizeHtml(blk.rawHtml || `<p>${escapeHtml(blk.paragraphText)}</p>`),
              afterHtml: sanitizeHtml(tx.html),
              evaluation: evalRes,
              queuedSuggestionId: null,
            };
          }
          break; // top priority phrase for this block
        }
      }
    }

    if (bestForSource) {
      // Diversity adjustment: penalize repeatedly reusing the exact same source page across blocked items,
      // and slightly favor exact keyword/rule matches & editable DB pages when scores are close.
      const reuseCount = sourceUsageCounts.get(src.sourceKey) || 0;
      const matchPriorityBonus =
        bestForSource.evaluation.matchType === "explicit_rule" || bestForSource.evaluation.matchType === "exact_primary"
          ? 4
          : bestForSource.evaluation.matchType === "medical_synonym"
          ? 2
          : 0;
      const editableBonus = src.editable ? 3 : 0;
      const diversityPenalty = reuseCount * 12;
      const rankScore = bestForSource.evaluation.score + matchPriorityBonus + editableBonus - diversityPenalty;

      candidateMatches.push({
        ...bestForSource,
        rankScore,
        reuseCount,
      });
    }
  }

  candidateMatches.sort(
    (a, b) =>
      b.rankScore - a.rankScore ||
      b.evaluation.score - a.evaluation.score ||
      a.src.currentInternalCount - b.src.currentInternalCount
  );

  // Pick top 3 to 5 distinct diverse sources
  const selected = candidateMatches.slice(0, Math.max(3, Math.min(5, Number(maxResults) || 5)));

  // Increment usage count for chosen primary alternative so subsequent blocked items in bulk prefer fresh sources
  if (selected.length > 0) {
    const primarySrcKey = selected[0].src.sourceKey;
    sourceUsageCounts.set(primarySrcKey, (sourceUsageCounts.get(primarySrcKey) || 0) + 1);
  }

  const alternatives = selected.map((c) => {
    const { src, evaluation } = c;
    return {
      id: `${src.sourceKey}->${targetPath}:${c.matchedPhrase}`,
      sourceKey: src.sourceKey,
      sourceMode: src.sourceMode,
      sourceLabel: src.sourceLabel,
      editable: Boolean(src.editable),
      seoPageId: src.seoPageId ?? null,
      postId: src.postId ?? null,
      sourceTitle: src.title,
      sourcePath: src.path,
      sourceUrl: src.canonicalUrl,
      sourceCurrentLinks: src.currentInternalCount,
      sourceMaxLinks: src.maxLinks ?? Number(settings?.maxLinksPerPage ?? 5),
      destinationId: destination.id ?? null,
      targetPageId: destination.seoPageId ?? null,
      destinationTitle: destination.title || destProfile.cleanTitle,
      destinationPath: targetPath,
      destinationUrl: targetUrl,
      location: c.location,
      sectionHeading: c.sectionHeading || "Main Content",
      matchedPhrase: c.matchedPhrase,
      anchorText: c.anchorText,
      paragraphPreview: c.paragraphText.slice(0, 260),
      beforeHtml: c.beforeHtml,
      afterHtml: c.afterHtml,
      score: evaluation.score,
      confidenceBadge: evaluation.badgeLabel,
      badgeColor: evaluation.badgeColor,
      matchType: evaluation.matchType,
      validationReason: evaluation.explanation,
      dedupeKey: c.dedupeKey,
      queuedSuggestionId: c.queuedSuggestionId,
      manualRecommendation: src.editable ? null : buildManualRecommendation(src, c.anchorText, targetUrl, c.sectionHeading),
    };
  });

  return {
    destination: {
      id: destination.id ?? null,
      seoPageId: destination.seoPageId ?? null,
      title: destination.title || destProfile.cleanTitle,
      path: targetPath,
      canonicalUrl: targetUrl,
      topicCluster: destProfile.topicCluster,
      primaryKeyword: destProfile.primaryKeyword,
    },
    alternatives,
    noSuitableSource: alternatives.length === 0,
    contentOpportunity:
      alternatives.length === 0 ? generateContentOpportunityRecommendation(destination, destProfile) : null,
  };
}

function findHtmlFromSourceBlock(page, location) {
  if (!page || !location) return "";
  if (location.kind === "faq") return page.faqs?.[location.faqIndex]?.answer || "";
  const sections = Array.isArray(page.sections) ? page.sections : [];
  const sec = location.sectionId
    ? sections.find((s) => String(s?.id) === String(location.sectionId))
    : sections[location.sectionIndex];
  if (!sec) return "";
  if (["content", "customHtml"].includes(location.field)) return sec[location.field] || "";
  if (["items", "steps"].includes(location.field)) return sec[location.field]?.[location.itemIndex] || "";
  return "";
}

/**
 * Finds alternative sources either for a single blocked suggestionId or in controlled batches
 * across all blocked opportunities grouped cleanly by unique destination.
 */
export async function findAlternativesForBlocked({
  suggestionId = null,
  destinationId = null,
  offset = 0,
  batchSize = 5,
} = {}) {
  const [settings, scoringConfig, capacityPolicy] = await Promise.all([
    getInternalLinkSettings(),
    getScoringConfig(),
    getCapacityPolicy(),
  ]);

  if (destinationId && !suggestionId) {
    const dest = await prisma.internalDestination.findUnique({
      where: { id: Number(destinationId) },
    });
    if (!dest) throw new Error("Destination not found.");
    const [allSources, activeRules, existingDestSuggestions] = await Promise.all([
      loadEligibleAlternativeSources(settings, capacityPolicy),
      prisma.internalLinkRule.findMany({
        where: {
          active: true,
          OR: [{ destinationId: dest.id }, ...(dest.seoPageId ? [{ targetPageId: dest.seoPageId }] : [])],
        },
      }),
      prisma.internalLinkSuggestion.findMany({
        where: { OR: [{ destinationId: dest.id }, ...(dest.seoPageId ? [{ targetPageId: dest.seoPageId }] : [])] },
        select: { id: true, sourcePageId: true, destinationId: true, targetPageId: true, matchedPhrase: true, dedupeKey: true, status: true },
      }),
    ]);

    const found = await searchSingleWithCrawledFallback({
      destination: dest,
      rules: activeRules,
      allSources,
      blockedSourcePageIds: new Set(),
      existingSuggestionsForDest: existingDestSuggestions,
      settings,
      scoringConfig,
    });

    return {
      totalBlockedCount: 0,
      totalUniqueDestinations: 1,
      processedCount: 1,
      nextOffset: 1,
      done: true,
      summary: {
        destinationsWithAlternatives: found.noSuitableSource ? 0 : 1,
        destinationsNoSuitableSource: found.noSuitableSource ? 1 : 0,
        editableAlternativesCount: found.alternatives.filter((a) => a.editable).length,
        readOnlyAlternativesCount: found.alternatives.filter((a) => !a.editable).length,
      },
      results: [
        {
          destKey: `dest:${dest.id}`,
          destination: found.destination,
          blockedItems: [],
          alternatives: found.alternatives,
          noSuitableSource: found.noSuitableSource,
          contentOpportunity: found.contentOpportunity,
        },
      ],
    };
  }

  const queueRawRows = await prisma.internalLinkSuggestion.findMany({
    where: suggestionId
      ? { id: Number(suggestionId) }
      : { status: { in: ["pending", "needs_review", "invalid", "stale"] } },
    include: {
      sourcePage: { select: { id: true, slug: true, h1Title: true, keywords: true, status: true, noindex: true } },
      targetPage: {
        select: {
          id: true,
          slug: true,
          h1Title: true,
          keywords: true,
          status: true,
          noindex: true,
          canonicalUrl: true,
        },
      },
      destination: {
        select: {
          id: true,
          path: true,
          slug: true,
          title: true,
          canonicalUrl: true,
          keywords: true,
          category: true,
          sourceType: true,
          seoPageId: true,
          isEligible: true,
          isPublished: true,
          isIndexable: true,
          validationStatus: true,
          httpStatus: true,
        },
      },
    },
    orderBy: { id: "asc" },
  });

  if (suggestionId && !queueRawRows.length) {
    throw new Error("Suggestion not found.");
  }

  const { evaluatedRows } = await evaluateSuggestionRowsAuthoritative(queueRawRows, {
    settings,
    scoringConfig,
    capacityPolicy,
  });

  const blockedRows = suggestionId
    ? evaluatedRows
    : evaluatedRows.filter((e) => !e.authoritative?.canApprove || e.row.status === "invalid" || e.row.status === "stale");

  if (!blockedRows.length) {
    return {
      totalBlockedCount: 0,
      totalUniqueDestinations: 0,
      processedCount: 0,
      nextOffset: 0,
      done: true,
      summary: {
        destinationsWithAlternatives: 0,
        destinationsNoSuitableSource: 0,
        editableAlternativesCount: 0,
        readOnlyAlternativesCount: 0,
      },
      results: [],
    };
  }

  // Group blocked opportunities by canonical destination so multiple blocked anchors to the same dest get unified results
  const groupedByDest = new Map();
  for (const entry of blockedRows) {
    const { row, evalResult, authoritative } = entry;
    const destObj =
      row.destination ||
      (row.targetPage
        ? {
            id: row.destinationId ?? null,
            seoPageId: row.targetPage.id,
            title: row.targetPage.h1Title,
            slug: row.targetPage.slug,
            path: `/${row.targetPage.slug}`,
            canonicalUrl: row.targetPage.canonicalUrl,
            keywords: row.targetPage.keywords || "",
            category: "seo_page",
            sourceType: "db_seo_page",
            isEligible: row.targetPage.status === "published" && !row.targetPage.noindex,
            isPublished: row.targetPage.status === "published",
            isIndexable: !row.targetPage.noindex,
          }
        : null);

    if (!destObj) continue;
    const destKey = destObj.id ? `dest:${destObj.id}` : `path:${stripTrailingSlashes(destObj.path)}`;
    if (!groupedByDest.has(destKey)) {
      groupedByDest.set(destKey, {
        destKey,
        destination: destObj,
        blockedSuggestionIds: [],
        blockedSourcePageIds: new Set(),
        blockedItems: [],
      });
    }
    const g = groupedByDest.get(destKey);
    g.blockedSuggestionIds.push(row.id);
    if (row.sourcePageId) g.blockedSourcePageIds.add(row.sourcePageId);
    g.blockedItems.push({
      id: row.id,
      sourceTitle: row.sourcePage?.h1Title || `#${row.sourcePageId}`,
      anchorText: row.anchorText,
      matchedPhrase: row.matchedPhrase,
      reason: authoritative?.blockingReason || evalResult?.blockingReason || "Blocked",
      blockType: evalResult?.alreadyAnchoredText || evalResult?.alreadyLinked
        ? "already_linked"
        : /maximum internal links/i.test(String(authoritative?.blockingReason || ""))
        ? "link_limit_reached"
        : "validation_blocked",
    });
  }

  const allGroups = [...groupedByDest.values()];
  const totalUniqueDestinations = allGroups.length;
  const safeOffset = suggestionId ? 0 : Math.max(0, Number(offset) || 0);
  const safeBatchSize = suggestionId ? allGroups.length : Math.min(10, Math.max(1, Number(batchSize) || 5));
  const batchGroups = allGroups.slice(safeOffset, safeOffset + safeBatchSize);

  if (!batchGroups.length) {
    return {
      totalBlockedCount: blockedRows.length,
      totalUniqueDestinations,
      processedCount: 0,
      nextOffset: safeOffset,
      done: true,
      summary: {
        destinationsWithAlternatives: 0,
        destinationsNoSuitableSource: 0,
        editableAlternativesCount: 0,
        readOnlyAlternativesCount: 0,
      },
      results: [],
    };
  }

  const destIds = batchGroups.map((g) => g.destination.id).filter(Boolean);
  const seoIds = batchGroups.map((g) => g.destination.seoPageId).filter(Boolean);

  const [allSources, allActiveRules, existingDestSuggestions] = await Promise.all([
    loadEligibleAlternativeSources(settings, capacityPolicy),
    prisma.internalLinkRule.findMany({
      where: { active: true },
      include: {
        destination: { select: { id: true, path: true, title: true } },
        targetPage: { select: { id: true, slug: true, h1Title: true } },
      },
    }),
    destIds.length || seoIds.length
      ? prisma.internalLinkSuggestion.findMany({
          where: {
            OR: [
              ...(destIds.length ? [{ destinationId: { in: destIds } }] : []),
              ...(seoIds.length ? [{ targetPageId: { in: seoIds } }] : []),
            ],
          },
          select: { id: true, sourcePageId: true, destinationId: true, targetPageId: true, matchedPhrase: true, dedupeKey: true, status: true },
        })
      : [],
  ]);

  // Seed sourceUsageCounts across already pending/applied DB links so existing heavy sources aren't favored
  const sourceUsageCounts = new Map();
  const results = [];
  let destinationsWithAlternatives = 0;
  let destinationsNoSuitableSource = 0;
  let editableAlternativesCount = 0;
  let readOnlyAlternativesCount = 0;

  for (const group of batchGroups) {
    const dest = group.destination;
    const matchingRules = allActiveRules.filter(
      (r) => (dest.id && r.destinationId === dest.id) || (dest.seoPageId && r.targetPageId === dest.seoPageId)
    );
    const destSugRows = existingDestSuggestions.filter(
      (s) => (dest.id && s.destinationId === dest.id) || (dest.seoPageId && s.targetPageId === dest.seoPageId)
    );

    const found = suggestionId
      ? await searchSingleWithCrawledFallback({
          destination: dest,
          rules: matchingRules,
          allActiveRules,
          allSources,
          blockedSourcePageIds: group.blockedSourcePageIds,
          existingSuggestionsForDest: destSugRows,
          settings,
          scoringConfig,
          capacityPolicy,
        })
      : searchAlternativeSourcesForTarget({
          destination: dest,
          rules: matchingRules,
          allActiveRules,
          allSources,
          blockedSourcePageIds: group.blockedSourcePageIds,
          existingSuggestionsForDest: destSugRows,
          sourceUsageCounts,
          settings,
          scoringConfig,
          maxResults: 5,
        });

    if (found.noSuitableSource) destinationsNoSuitableSource += 1;
    else destinationsWithAlternatives += 1;

    for (const alt of found.alternatives) {
      if (alt.editable) editableAlternativesCount += 1;
      else readOnlyAlternativesCount += 1;
    }

    results.push({
      destKey: group.destKey,
      destination: found.destination,
      blockedItems: group.blockedItems,
      alternatives: found.alternatives,
      noSuitableSource: found.noSuitableSource,
      contentOpportunity: found.contentOpportunity,
    });
  }

  const nextOffset = safeOffset + batchGroups.length;
  return {
    totalBlockedCount: blockedRows.length,
    totalUniqueDestinations,
    processedCount: batchGroups.length,
    nextOffset,
    done: nextOffset >= totalUniqueDestinations,
    summary: {
      destinationsWithAlternatives,
      destinationsNoSuitableSource,
      editableAlternativesCount,
      readOnlyAlternativesCount,
    },
    results,
  };
}

/**
 * Enhances single-destination lookup with read-only crawled public HTML inspection
 * when local DB SEO + Blogs + Static Templates yield fewer than 3 alternatives.
 */
async function searchSingleWithCrawledFallback({
  destination,
  rules,
  allActiveRules = null,
  allSources,
  blockedSourcePageIds,
  existingSuggestionsForDest,
  settings,
  scoringConfig,
  capacityPolicy = null,
}) {
  const sourceUsageCounts = new Map();
  const initial = searchAlternativeSourcesForTarget({
    destination,
    rules,
    allActiveRules,
    allSources,
    blockedSourcePageIds,
    existingSuggestionsForDest,
    sourceUsageCounts,
    settings,
    scoringConfig,
    maxResults: 5,
  });
  if (initial.alternatives.length >= 3) return initial;

  const crawlCache = await getPublicCrawlCache().catch(() => null);
  const crawledRecords = Object.values(crawlCache?.crawledPages || {});
  if (!crawledRecords.length) return initial;

  const destProfile = buildDestinationTopicProfile(destination);
  const targetPath = stripTrailingSlashes(destProfile.path);
  const existingSourcePaths = new Set(allSources.map((s) => s.path));
  const maxLinksPerPage = Math.max(1, Number(settings?.maxLinksPerPage ?? 5));

  const crawlCandidates = crawledRecords
    .filter((rec) => {
      if (!rec || rec.status !== "ok" || rec.isNoindex) return false;
      const cPath = stripTrailingSlashes(rec.path);
      if (cPath === targetPath || existingSourcePaths.has(cPath)) return false;
      if ((rec.rawContextualCount ?? 0) >= maxLinksPerPage) return false;
      const alreadyOut = (rec.contextOut || []).some((e) => stripTrailingSlashes(e.targetPath) === targetPath);
      if (alreadyOut) return false;
      const cProf = buildDestinationTopicProfile({ path: cPath, title: rec.title || slugToTitle(cPath) });
      return cProf.topicCluster === destProfile.topicCluster;
    })
    .slice(0, 4);

  if (!crawlCandidates.length) return initial;

  const fetchedCrawledSources = [];
  await Promise.all(
    crawlCandidates.map(async (rec) => {
      try {
        const url = rec.canonicalUrl || `${SITE_URL}${rec.path}`;
        const res = await fetch(url, {
          method: "GET",
          headers: { "User-Agent": "OracleEyeHospital-InternalLinkAudit/1.0" },
          signal: AbortSignal.timeout(3000),
        });
        if (!res.ok) return;
        const html = await res.text();
        const $ = load(html);
        const mainRoot = $("main").length ? $("main") : $("article").length ? $("article") : $("body");
        mainRoot.find("header,nav,footer,script,style,noscript,form").remove();
        const h1Title = stripHtmlToText(mainRoot.find("h1").first().html() || "") || rec.title || slugToTitle(rec.path);
        const blocks = [];
        let heading = h1Title;
        mainRoot.find("h1,h2,h3,h4,p,li").each((idx, el) => {
          const tag = String(el.tagName || "").toLowerCase();
          if (["h1", "h2", "h3", "h4"].includes(tag)) {
            const hTxt = stripHtmlToText($(el).html() || "");
            if (hTxt && hTxt.length >= 3) heading = hTxt;
            return;
          }
          const rawHtml = $(el).html() || "";
          const text = stripHtmlToText(rawHtml);
          if (!text || text.length < 40) return;
          blocks.push({
            location: { kind: "crawled_block", index: idx, tag },
            locationKey: `crawled:${rec.path}:${idx}`,
            sectionHeading: heading,
            paragraphText: text,
            rawHtml: `<${tag}>${rawHtml}</${tag}>`,
          });
        });
        if (blocks.length) {
          const cleanPath = stripTrailingSlashes(rec.path);
          const crawledCap = resolvePageLinkCapacity(
            { path: cleanPath, slug: cleanPath.slice(1) },
            capacityPolicy || { mode: "fixed", fixedMaxLinks: Number(settings?.maxLinksPerPage ?? 5) },
            { wordCount: blocks.map((b) => b.paragraphText).join(" ").split(/\s+/).filter(Boolean).length }
          );
          fetchedCrawledSources.push({
            sourceKey: `crawled:${cleanPath}`,
            sourceMode: "crawled_public",
            sourceLabel: "Read-Only Crawled Public Page",
            editable: false,
            filePath: cleanPath,
            page: { slug: cleanPath.slice(1), path: cleanPath, h1Title, keywords: "", category: classifyDestination({ path: cleanPath }), sourceType: "sitemap_only" },
            path: cleanPath,
            slug: cleanPath.slice(1),
            title: h1Title,
            canonicalUrl: url,
            category: classifyDestination({ path: cleanPath }),
            existingInternalPaths: new Set((rec.contextOut || []).map((e) => stripTrailingSlashes(e.targetPath))),
            currentInternalCount: rec.rawContextualCount ?? 0,
            maxLinks: crawledCap.maxLinks,
            remainingCapacity: Math.max(0, crawledCap.maxLinks - (rec.rawContextualCount ?? 0)),
            overLinkLimit: (rec.rawContextualCount ?? 0) >= crawledCap.maxLinks,
            blocks,
          });
        }
      } catch {
        // Ignore network timeout on single optional crawled source lookup
      }
    })
  );

  if (!fetchedCrawledSources.length) return initial;

  return searchAlternativeSourcesForTarget({
    destination,
    rules,
    allActiveRules,
    allSources: [...allSources, ...fetchedCrawledSources],
    blockedSourcePageIds,
    existingSuggestionsForDest,
    sourceUsageCounts: new Map(),
    settings,
    scoringConfig,
    maxResults: 5,
  });
}

/**
 * Safely queues a discovered editable DB SEO alternative into InternalLinkSuggestion (never auto-approves!)
 * after checking live validation, existing applied links, and rejected history.
 */
export async function queueEditableAlternativeSuggestion({
  sourcePageId,
  destinationId,
  targetPageId,
  matchedPhrase,
  anchorText,
  location,
}) {
  const srcId = Number(sourcePageId);
  const destId = destinationId ? Number(destinationId) : null;
  const tgtId = targetPageId ? Number(targetPageId) : null;
  if (!Number.isInteger(srcId) || srcId < 1 || (!destId && !tgtId) || !matchedPhrase || !location) {
    throw new Error("Invalid alternative suggestion payload.");
  }

  const draftRow = {
    id: 0,
    sourcePageId: srcId,
    destinationId: destId,
    targetPageId: tgtId,
    ruleId: null,
    matchedPhrase: String(matchedPhrase).trim().slice(0, 160),
    anchorText: String(anchorText || matchedPhrase).trim().slice(0, 200),
    location,
    relevance: 0,
    status: "pending",
  };

  const evalResult = await evaluateAndTransformSuggestion(prisma, draftRow, {});
  const auth = evalResult.authoritative;
  if (!evalResult.valid || !auth?.canApprove) {
    throw new Error(auth?.blockingReason || evalResult.blockingReason || "Alternative suggestion failed live validation.");
  }

  const destRef = evalResult.resolvedDestination?.id || destId || tgtId || evalResult.resolvedHref;
  const dedupeKey = digest([srcId, destRef, JSON.stringify(location), draftRow.matchedPhrase.toLowerCase()].join("|"));

  const existingRejected = await prisma.internalLinkSuggestion.findFirst({
    where: {
      OR: [
        { dedupeKey },
        {
          sourcePageId: srcId,
          ...(destId ? { destinationId: destId } : { targetPageId: tgtId }),
          matchedPhrase: { equals: draftRow.matchedPhrase, mode: "insensitive" },
          status: "rejected",
        },
      ],
    },
    select: { id: true, status: true },
  });

  if (existingRejected && existingRejected.status === "rejected") {
    throw new Error("An identical suggestion was previously rejected and is preserved for audit history.");
  }

  const statusToSave = auth.classification === "manual_review" ? "needs_review" : "pending";
  const created = await prisma.internalLinkSuggestion.upsert({
    where: { dedupeKey },
    update: {
      anchorText: evalResult.appliedAnchorText || draftRow.anchorText,
      relevance: auth.relevance,
      status: statusToSave,
    },
    create: {
      sourcePageId: srcId,
      destinationId: evalResult.resolvedDestination?.id || destId,
      targetPageId: evalResult.resolvedDestination?.seoPageId ?? tgtId,
      matchedPhrase: draftRow.matchedPhrase,
      anchorText: evalResult.appliedAnchorText || draftRow.anchorText,
      location,
      relevance: auth.relevance,
      ruleId: null,
      scanId: null,
      dedupeKey,
      status: statusToSave,
    },
  });

  invalidateOrphanDirectoryCache();
  return { suggestion: created, authoritative: auth };
}

/**
 * Computes an accurate Orphan Destination Coverage Report across all eligible published pages
 * categorized into 4 mutually exclusive states:
 * - resolved (already has contextual inbound link(s))
 * - with_valid_opportunities (0 inbound, has >= 1 actionable valid opportunity)
 * - needs_alternative_sources (0 inbound, 0 valid opps, has blocked opps or alternative source matches)
 * - needs_new_content (0 inbound, 0 valid opps, 0 blocked opps / no suitable source found)
 */
export async function getOrphanDestinationCoverageReport() {
  const [dir, settings, scoringConfig, rawQueueRows] = await Promise.all([
    buildSitewideLinkDirectory(),
    getInternalLinkSettings(),
    getScoringConfig(),
    prisma.internalLinkSuggestion.findMany({
      where: { status: { in: ["pending", "needs_review", "invalid", "stale"] } },
      include: {
        sourcePage: { select: { id: true, slug: true, h1Title: true, keywords: true, status: true, noindex: true } },
        targetPage: { select: { id: true, slug: true, h1Title: true, keywords: true, status: true, noindex: true, canonicalUrl: true } },
        destination: { select: { id: true, path: true, slug: true, title: true, canonicalUrl: true, keywords: true, category: true, sourceType: true, seoPageId: true, isEligible: true, isPublished: true, isIndexable: true, validationStatus: true, httpStatus: true } },
      },
    }),
  ]);

  const { evaluatedRows } = await evaluateSuggestionRowsAuthoritative(rawQueueRows, { settings, scoringConfig });

  const statsByDestKey = new Map();
  for (const entry of evaluatedRows) {
    const { row, authoritative } = entry;
    const dPath = stripTrailingSlashes(
      row.destination?.path || (row.targetPage?.slug ? `/${row.targetPage.slug}` : "")
    );
    const key = row.destinationId ? `dest-${row.destinationId}` : dPath;
    if (!key) continue;
    if (!statsByDestKey.has(key)) {
      statsByDestKey.set(key, { validCount: 0, blockedCount: 0, blockedIds: [] });
    }
    const bucket = statsByDestKey.get(key);
    if (authoritative?.canApprove && ["pending", "needs_review"].includes(row.status)) {
      bucket.validCount += 1;
    } else {
      bucket.blockedCount += 1;
      bucket.blockedIds.push(row.id);
    }
  }

  let alreadyResolved = 0;
  let withValidOpportunities = 0;
  let requiringAlternativeSources = 0;
  let requiringNewContent = 0;
  const items = [];

  for (const page of dir.entries) {
    if (!page.isPublished || !page.isIndexable || !page.isEligible) continue;

    const matchKey = page.destinationId ? `dest-${page.destinationId}` : page.path;
    const sugStats = statsByDestKey.get(matchKey) || statsByDestKey.get(page.path) || { validCount: 0, blockedCount: 0, blockedIds: [] };

    let coverageStatus = "already_resolved";
    if (page.inboundLinks > 0) {
      coverageStatus = "already_resolved";
      alreadyResolved += 1;
    } else if (sugStats.validCount > 0) {
      coverageStatus = "with_valid_opportunities";
      withValidOpportunities += 1;
    } else if (sugStats.blockedCount > 0) {
      coverageStatus = "requiring_alternative_sources";
      requiringAlternativeSources += 1;
    } else {
      coverageStatus = "requiring_new_content";
      requiringNewContent += 1;
    }

    items.push({
      key: page.key,
      destinationId: page.destinationId ?? null,
      seoPageId: page.seoPageId ?? null,
      title: page.title,
      path: page.path,
      pageType: page.pageType,
      inboundLinks: page.inboundLinks,
      validOpportunitiesCount: sugStats.validCount,
      blockedOpportunitiesCount: sugStats.blockedCount,
      firstBlockedSuggestionId: sugStats.blockedIds[0] || null,
      coverageStatus,
    });
  }

  // Sort unresolved orphans needing alternatives / new content first for immediate actionability
  const orderWeight = {
    requiring_alternative_sources: 0,
    requiring_new_content: 1,
    with_valid_opportunities: 2,
    already_resolved: 3,
  };
  items.sort((a, b) => (orderWeight[a.coverageStatus] ?? 9) - (orderWeight[b.coverageStatus] ?? 9) || a.title.localeCompare(b.title));

  return {
    summary: {
      totalEligiblePublished: items.length,
      withValidOpportunities,
      requiringAlternativeSources,
      requiringNewContent,
      alreadyResolved,
    },
    items,
  };
}
