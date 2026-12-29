import { prisma } from "@/lib/prisma";
import { SITE_URL } from "@/lib/siteUrl";
import { invalidateOrphanDirectoryCache } from "@/lib/internalLinkingCache";
import {
  buildDestinationTopicProfile,
  buildValidatedDestinationPhrases,
  checkAnchorDestinationCompatibility,
  cleanTitleForMatching,
} from "@/lib/internalLinkingRelevance.mjs";
import { ensureDestinationsBootstrapped, slugToTitle } from "@/lib/internalLinkingDestinations";
import { analyzeImportedRuleRows, buildMappingsWorkbookBuffer, insertValidatedRulesTransactionally } from "@/lib/internalLinkingExcel";
import { buildClassifiedDirectory } from "@/lib/topicClustersService";
import { buildSitewideLinkDirectory } from "@/lib/internalLinkingOrphans";

const GENERIC_COLLISION_BLOCKLIST = new Set([
  "eye care",
  "eye clinic",
  "eye doctor",
  "eye specialist",
  "eye hospital",
  "eye test",
  "eye checkup",
  "eye examination",
  "best eye doctor",
  "best eye specialist",
  "vision care",
  "vision correction",
  "cataract",
  "retina",
  "glaucoma",
  "cornea",
  "lasik",
  "contact lenses",
  "contact lens",
  "dry eyes",
  "dry eye",
  "cataract surgery",
  "myopia",
  "squint",
]);

function stripTrailingSlashes(p) {
  const s = String(p || "/").replace(/\/+$/, "").toLowerCase();
  return s || "/";
}

function cleanPhraseText(raw) {
  return String(raw || "")
    .replace(/[|–—•].*$/, "")
    .replace(/:\s+.*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function slugToCandidatePhrase(slug) {
  const clean = String(slug || "")
    .replace(/^\/+/, "")
    .replace(/^(blog|services|doctors)\//i, "")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean;
}

function normalizeRuleCategory(entry) {
  if (entry.pageType === "location" || entry.location) return "location";
  if (["service", "doctor"].includes(entry.pageType)) return "service";
  return "category";
}

function isBroadPrimaryPage(pathLower) {
  return [
    "/cataract-service",
    "/cataract-surgery-in-moradabad",
    "/contact-lens-service",
    "/contact-lens-in-moradabad",
    "/dry-eyes-clinic",
    "/dry-eye-treatment-in-moradabad",
    "/glaucoma-service",
    "/glaucoma-treatment-in-moradabad",
    "/myopia-clinic",
    "/myopia-treatment-in-moradabad",
    "/cornea-refractive-service",
    "/vitreoretinal-service",
    "/orthoptics-service",
    "/pediatric-eye-service",
    "/best-eye-hospital-in-moradabad",
    "/overview",
    "/",
  ].includes(pathLower);
}

/**
 * Generates candidate keyword mappings + anchor variations from real destination metadata
 * without touching the database. Filters boilerplate, checks compatibility, and flags collisions.
 */
export async function generateKeywordRuleCandidates({
  scope = "missing_all", // "missing_all" | "orphans" | "category" | "selected"
  categoryIds = [],
  destinationIds = [],
  destinationKeys = [],
  limit = 400,
} = {}) {
  await ensureDestinationsBootstrapped();

  const [dir, classifiedCtx, existingRules, seoMetaRows, postMetaRows] = await Promise.all([
    buildSitewideLinkDirectory(),
    buildClassifiedDirectory({ withContentSignals: false }),
    prisma.internalLinkRule.findMany({
      include: {
        destination: { select: { id: true, path: true, canonicalUrl: true, title: true } },
        targetPage: { select: { id: true, slug: true, h1Title: true, canonicalUrl: true } },
      },
    }),
    prisma.seoPage.findMany({
      where: { status: "published", noindex: false },
      select: { id: true, slug: true, h1Title: true, metaTitle: true, keywords: true, sections: true },
    }),
    prisma.post.findMany({
      where: { type: "BLOG", published: true },
      select: { id: true, slug: true, title: true, subtitle: true, tags: true },
    }),
  ]);

  const seoMetaById = new Map(seoMetaRows.map((s) => [s.id, s]));
  const postMetaByPath = new Map(postMetaRows.map((p) => [stripTrailingSlashes(`/blog/${p.slug}`), p]));
  const clusterByPath = new Map(classifiedCtx.classifiedPages.map((p) => [p.path, p]));

  const destIdsWithActiveRule = new Set();
  const seoIdsWithActiveRule = new Set();
  const existingKeywordOwners = new Map(); // kwLower -> [{ path, title }]
  const existingPairKeys = new Set(); // kwLower::pathLower

  for (const rule of existingRules) {
    const kwLower = String(rule.keyword || "").trim().toLowerCase();
    const pathKey = stripTrailingSlashes(
      rule.destination?.path || (rule.targetPage?.slug ? `/${rule.targetPage.slug}` : "")
    );
    if (kwLower && pathKey) {
      existingPairKeys.add(`${kwLower}::${pathKey}`);
      if (!existingKeywordOwners.has(kwLower)) existingKeywordOwners.set(kwLower, []);
      existingKeywordOwners.get(kwLower).push({
        id: rule.id,
        path: pathKey,
        title: rule.destination?.title || rule.targetPage?.h1Title || pathKey,
      });
    }
    if (!rule.active) continue;
    if (rule.destinationId) destIdsWithActiveRule.add(rule.destinationId);
    if (rule.targetPageId) seoIdsWithActiveRule.add(rule.targetPageId);
  }

  const catSet = new Set((Array.isArray(categoryIds) ? categoryIds : []).map(String).filter(Boolean));
  const destIdSet = new Set((Array.isArray(destinationIds) ? destinationIds : []).map(Number).filter(Number.isInteger));
  const keySet = new Set((Array.isArray(destinationKeys) ? destinationKeys : []).map(String).filter(Boolean));

  const targets = [];
  for (const entry of dir.entries) {
    if (!entry.isPublished || !entry.isIndexable || !entry.isEligible) continue;
    if (entry.needsReview) continue; // Do not auto-generate rules for off-domain review-flagged entries

    const clusterMeta = clusterByPath.get(entry.path);
    const hasActiveRule = Boolean(
      (entry.destinationId && destIdsWithActiveRule.has(entry.destinationId)) ||
        (entry.seoPageId && seoIdsWithActiveRule.has(entry.seoPageId))
    );

    if (scope === "selected") {
      const matchId = entry.destinationId && destIdSet.has(entry.destinationId);
      const matchKey = keySet.has(entry.key) || keySet.has(entry.path);
      if (!matchId && !matchKey) continue;
    } else if (scope === "category") {
      if (catSet.size > 0) {
        const inPrimary = clusterMeta?.primaryCategory && catSet.has(clusterMeta.primaryCategory);
        const inSec = (clusterMeta?.secondaryCategories || []).some((id) => catSet.has(id));
        if (!inPrimary && !inSec) continue;
      }
      if (hasActiveRule) continue;
    } else if (scope === "orphans") {
      if (entry.inboundLinks > 0 || hasActiveRule) continue;
    } else {
      // "missing_all"
      if (hasActiveRule) continue;
    }

    // Avoid generating mappings for low-value info utility pages when scanning broadly
    if (scope !== "selected" && ["/contact-us", "/appointment", "/awards", "/publications", "/testimonials", "/photo-gallery", "/video-gallery"].includes(entry.path)) {
      continue;
    }

    targets.push({ entry, clusterMeta });
    if (targets.length >= Math.min(800, Math.max(10, Number(limit) || 400))) break;
  }

  const batchOwnedKeywords = new Map(); // kwLower -> pathLower
  const candidates = [];
  const skipped = [];

  for (const { entry, clusterMeta } of targets) {
    const seoRow = entry.seoPageId ? seoMetaById.get(entry.seoPageId) : null;
    const postRow = entry.postId ? postMetaByPath.get(entry.path) : null;
    const sectionHeadings = Array.isArray(seoRow?.sections)
      ? seoRow.sections.map((s) => s?.heading).filter(Boolean).slice(0, 3).join(", ")
      : "";
    const postTags = Array.isArray(postRow?.tags) ? postRow.tags.join(", ") : "";

    const destForProfile = {
      ...entry,
      title: seoRow?.h1Title || postRow?.title || entry.title,
      h1Title: seoRow?.h1Title || entry.title,
      keywords: [seoRow?.keywords, entry.keywords, postTags, seoRow?.metaTitle, clusterMeta?.treatmentType, clusterMeta?.medicalCondition]
        .filter(Boolean)
        .join(", "),
    };
    const destProfile = buildDestinationTopicProfile(destForProfile);

    // Collect raw phrase pool strictly prioritized from specific -> canonical slug -> validated phrases
    const pool = [];
    const pushCandidate = (raw, sourceLabel) => {
      const cleaned = cleanPhraseText(raw);
      if (cleaned.length < 4 || cleaned.length > 120) return;
      const words = cleaned.split(/\s+/).filter(Boolean);
      if (words.length > 10) return;
      const lower = cleaned.toLowerCase();
      if (GENERIC_COLLISION_BLOCKLIST.has(lower) && !isBroadPrimaryPage(entry.path)) return;
      pool.push({ phrase: cleaned, sourceLabel, wordsCount: words.length });
    };

    // 1. Explicit target keywords CSV field from DB SeoPage / Destination
    for (const kw of String(seoRow?.keywords || entry.keywords || "").split(/[,;\n]+/)) {
      pushCandidate(kw, "primary_keyword");
    }

    // 2. Human-readable canonical slug (usually exact target search phrase like "daily disposable contact lenses in moradabad")
    const slugPhrase = slugToCandidatePhrase(entry.slug || entry.path);
    if (slugPhrase) pushCandidate(slugPhrase, "canonical_slug");

    // 3. Cleaned Title / H1 & Meta Title
    if (seoRow?.h1Title) pushCandidate(cleanTitleForMatching(seoRow.h1Title), "h1_title");
    if (seoRow?.metaTitle) pushCandidate(cleanTitleForMatching(seoRow.metaTitle), "meta_title");
    if (entry.title) pushCandidate(cleanTitleForMatching(entry.title), "page_title");
    if (entry.title) pushCandidate(entry.title, "raw_title");

    // 4. Validated medical topic phrases + synonyms from relevance engine
    const validated = buildValidatedDestinationPhrases(destForProfile, [], { includeSynonyms: true });
    for (const v of validated) {
      pushCandidate(v.phrase, v.matchType);
    }

    // 5. Clinical entity + location combo if applicable
    if (clusterMeta?.treatmentType && clusterMeta?.location) {
      pushCandidate(`${clusterMeta.treatmentType} in ${clusterMeta.location}`, "entity_location");
    } else if (clusterMeta?.medicalCondition && clusterMeta?.location) {
      pushCandidate(`${clusterMeta.medicalCondition} in ${clusterMeta.location}`, "entity_location");
    }
    if (sectionHeadings) {
      for (const h of sectionHeadings.split(",")) pushCandidate(cleanTitleForMatching(h), "heading");
    }

    // Deduplicate & keep only anchor-compatible phrases
    const compatiblePhrases = [];
    const seenPhraseLower = new Set();
    for (const item of pool) {
      const lower = item.phrase.toLowerCase();
      if (seenPhraseLower.has(lower)) continue;
      seenPhraseLower.add(lower);

      const compat = checkAnchorDestinationCompatibility(item.phrase, destProfile, { isRuleMatch: true });
      if (!compat.compatible) continue;
      compatiblePhrases.push(item);
    }

    if (!compatiblePhrases.length) {
      skipped.push({
        path: entry.path,
        title: entry.title,
        reason: "No specific, non-generic, topic-compatible keyword candidate could be extracted.",
      });
      continue;
    }

    // Prefer a specific non-colliding phrase as primary keyword
    compatiblePhrases.sort((a, b) => {
      const aCol = existingKeywordOwners.has(a.phrase.toLowerCase()) || batchOwnedKeywords.has(a.phrase.toLowerCase()) ? 1 : 0;
      const bCol = existingKeywordOwners.has(b.phrase.toLowerCase()) || batchOwnedKeywords.has(b.phrase.toLowerCase()) ? 1 : 0;
      if (aCol !== bCol) return aCol - bCol;
      const aSrcWeight = a.sourceLabel === "primary_keyword" ? 3 : a.sourceLabel === "canonical_slug" ? 2 : 1;
      const bSrcWeight = b.sourceLabel === "primary_keyword" ? 3 : b.sourceLabel === "canonical_slug" ? 2 : 1;
      if (bSrcWeight !== aSrcWeight) return bSrcWeight - aSrcWeight;
      return b.wordsCount - a.wordsCount;
    });

    const primary = compatiblePhrases[0];
    const primaryLower = primary.phrase.toLowerCase();
    const variations = compatiblePhrases
      .slice(1, 6)
      .map((x) => x.phrase)
      .filter((p) => !existingKeywordOwners.has(p.toLowerCase()));

    let status = "valid";
    const warnings = [];

    const exactExists = existingPairKeys.has(`${primaryLower}::${entry.path}`);
    const dbOtherOwner = (existingKeywordOwners.get(primaryLower) || []).find((o) => o.path !== entry.path);
    const batchOtherOwner = batchOwnedKeywords.get(primaryLower);

    if (exactExists) {
      status = "duplicate";
      warnings.push("Already mapped to this destination in Keyword Mappings.");
    } else if (dbOtherOwner) {
      status = "conflict";
      warnings.push(`Primary keyword collides with existing rule -> ${dbOtherOwner.path}`);
    } else if (batchOtherOwner && batchOtherOwner !== entry.path) {
      status = "conflict";
      warnings.push(`Collides in batch with ${batchOtherOwner}`);
    }

    if (status === "valid" && !batchOwnedKeywords.has(primaryLower)) {
      batchOwnedKeywords.set(primaryLower, entry.path);
    }

    candidates.push({
      rowNumber: candidates.length + 1,
      destinationId: entry.destinationId ?? null,
      seoPageId: entry.seoPageId ?? null,
      destinationKey: entry.key,
      destinationTitle: entry.title,
      destinationUrl: entry.canonicalUrl || `${SITE_URL}${entry.path}`,
      destinationPath: entry.path,
      pageType: entry.pageType,
      topicClusterId: clusterMeta?.primaryCategory || null,
      topicClusterName: clusterMeta?.primaryCategoryName || "Uncategorized",
      isOrphan: entry.inboundLinks === 0,
      keyword: primary.phrase,
      anchorVariations: variations,
      anchorVariationsRaw: variations.join(", "),
      category: normalizeRuleCategory({ ...entry, location: clusterMeta?.location }),
      sourceSignal: primary.sourceLabel,
      status,
      warnings,
      approved: status === "valid",
    });
  }

  return {
    scope,
    targetsChecked: targets.length,
    candidates,
    skipped: skipped.slice(0, 50),
    counts: {
      total: candidates.length,
      valid: candidates.filter((c) => c.status === "valid").length,
      conflict: candidates.filter((c) => c.status === "conflict").length,
      duplicate: candidates.filter((c) => c.status === "duplicate").length,
      skipped: skipped.length,
    },
  };
}

export async function commitGeneratedKeywordRules(rows = [], { allowConflicts = false } = {}) {
  await ensureDestinationsBootstrapped();

  // Ensure any destination missing a persisted InternalDestination row is created cleanly if needed (without fake seoPages)
  const destPaths = [...new Set(rows.map((r) => stripTrailingSlashes(r.destinationPath || r.destinationUrl || "")))];
  const existingDests = destPaths.length
    ? await prisma.internalDestination.findMany({
        where: { path: { in: destPaths } },
        select: { id: true, path: true, canonicalUrl: true, seoPageId: true },
      })
    : [];
  const destByPath = new Map(existingDests.map((d) => [d.path.toLowerCase(), d]));

  const preparedRows = rows.map((r, idx) => {
    const p = stripTrailingSlashes(r.destinationPath || r.destinationUrl || "");
    const matchedDest = destByPath.get(p);
    return {
      rowNumber: Number(r.rowNumber || idx + 1),
      keyword: r.keyword,
      anchorVariations: r.anchorVariations,
      anchorVariationsRaw: r.anchorVariationsRaw,
      category: r.category || "category",
      destinationUrl: matchedDest?.canonicalUrl || r.destinationUrl,
      approved: r.approved !== false,
    };
  });

  const analysis = await analyzeImportedRuleRows(preparedRows, { allowLiveLookup: false });
  const approvedSet = new Set(preparedRows.filter((r) => r.approved !== false).map((r) => r.rowNumber));

  const eligible = analysis.rows.filter((row) => {
    if (!approvedSet.has(row.rowNumber) || !row.destinationId) return false;
    if (row.status === "valid") return true;
    if (row.status === "conflict" && allowConflicts) return true;
    return false;
  });

  if (!eligible.length) {
    return {
      ok: false,
      insertedCount: 0,
      skippedCount: analysis.rows.length - analysis.counts.invalid,
      failedCount: analysis.counts.invalid,
      counts: analysis.counts,
      error: "No valid non-duplicate generated rules were selected for activation.",
    };
  }

  const { insertedCount, batches } = await insertValidatedRulesTransactionally(eligible);
  invalidateOrphanDirectoryCache();

  return {
    ok: true,
    insertedCount,
    skippedCount: Math.max(0, analysis.rows.length - insertedCount - analysis.counts.invalid),
    failedCount: analysis.counts.invalid,
    batches,
    counts: analysis.counts,
  };
}

export function exportGeneratedKeywordCandidates(rows = [], format = "xlsx") {
  const exportRows = (rows.length ? rows : []).map((r) => ({
    keyword: r.keyword || "",
    anchor_variations: Array.isArray(r.anchorVariations) ? r.anchorVariations.join(", ") : r.anchorVariationsRaw || "",
    category: r.category || "category",
    destination_url: r.destinationUrl || "",
    destination_title: r.destinationTitle || "",
    topic_cluster: r.topicClusterName || "",
    status: r.status || "valid",
    warnings: Array.isArray(r.warnings) ? r.warnings.join("; ") : "",
  }));

  return buildMappingsWorkbookBuffer(
    exportRows.length
      ? exportRows
      : [{ keyword: "", anchor_variations: "", category: "category", destination_url: "", destination_title: "", topic_cluster: "", status: "", warnings: "" }],
    format === "csv" ? "csv" : "xlsx"
  );
}
