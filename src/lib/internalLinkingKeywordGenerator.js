import { prisma } from "@/lib/prisma";
import { SITE_URL } from "@/lib/siteUrl";
import { invalidateOrphanDirectoryCache } from "@/lib/internalLinkingCache";
import { ensureDestinationsBootstrapped } from "@/lib/internalLinkingDestinations";
import { buildMappingsWorkbookBuffer, insertValidatedRulesTransactionally } from "@/lib/internalLinkingExcel";
import { buildClassifiedDirectory } from "@/lib/topicClustersService";
import { buildSitewideLinkDirectory } from "@/lib/internalLinkingOrphans";
import {
  buildSpecificCandidatesForDestination,
  classifyRuleAndDestinationType,
  computeOwnershipScore,
  normalizeKeywordPhrase,
  stripTrailingSlashes,
  validateKeywordRuleQueue,
} from "@/lib/keywordGeneratorCore.mjs";
import {
  classifyKeywordRuleTargetOutcome,
  DEFAULT_TOPIC_CATEGORIES,
} from "@/lib/topicClustersCore.mjs";

const CAT_NAME_BY_ID = new Map(DEFAULT_TOPIC_CATEGORIES.map((c) => [c.id, c.name]));

async function loadAllRulesAndDestinations() {
  await ensureDestinationsBootstrapped();
  const [dir, classifiedCtx, existingRules] = await Promise.all([
    buildSitewideLinkDirectory(),
    buildClassifiedDirectory({ withContentSignals: false }),
    prisma.internalLinkRule.findMany({
      include: {
        destination: { select: { id: true, path: true, canonicalUrl: true, title: true } },
        targetPage: { select: { id: true, slug: true, h1Title: true, canonicalUrl: true } },
      },
    }),
  ]);
  return { dir, classifiedCtx, existingRules };
}

/**
 * Evaluates every page in the requested scope into one mutually exclusive documented outcome:
 * candidate | excludedCanonicalAliases | excludedNeedsReview | excludedAlreadyMapped | excludedUtility | excludedOther
 * so missingKeywordRules, pagesChecked, candidatesGenerated, and exclusion counters reconcile 100%.
 */
function collectScopedKeywordTargets({
  dir,
  classifiedCtx,
  existingRules,
  scope = "missing_all",
  categoryIds = [],
  destinationIds = [],
  destinationKeys = [],
  limit = 400,
}) {
  const clusterByPath = new Map(classifiedCtx.classifiedPages.map((p) => [p.path, p]));
  const pageByPath = dir.pageByPath;

  const destIdsWithActiveRule = new Set();
  const seoIdsWithActiveRule = new Set();
  const pathsWithActiveRule = new Set();
  const dbOwnedPhraseMap = new Map();

  for (const rule of existingRules) {
    const pKey = stripTrailingSlashes(
      rule.destination?.path || (rule.targetPage?.slug ? `/${rule.targetPage.slug}` : "")
    );
    for (const ph of [rule.keyword, ...(Array.isArray(rule.anchorVariations) ? rule.anchorVariations : [])]) {
      const norm = normalizeKeywordPhrase(ph);
      if (norm && pKey) {
        if (!dbOwnedPhraseMap.has(norm)) dbOwnedPhraseMap.set(norm, new Set());
        dbOwnedPhraseMap.get(norm).add(pKey);
      }
    }
    if (!rule.active) continue;
    if (rule.destinationId) destIdsWithActiveRule.add(rule.destinationId);
    if (rule.targetPageId) seoIdsWithActiveRule.add(rule.targetPageId);
    if (pKey) pathsWithActiveRule.add(pKey);
  }

  const catSet = new Set((Array.isArray(categoryIds) ? categoryIds : []).map(String).filter(Boolean));
  const destIdSet = new Set((Array.isArray(destinationIds) ? destinationIds : []).map(Number).filter(Number.isInteger));
  const keySet = new Set((Array.isArray(destinationKeys) ? destinationKeys : []).map(String).filter(Boolean));
  const maxLimit = Math.min(800, Math.max(10, Number(limit) || 400));

  const targets = [];
  const excludedPages = [];
  let pagesChecked = 0;
  let pagesReportedMissing = 0;
  let excludedCanonicalAliases = 0;
  let excludedNeedsReview = 0;
  let excludedAlreadyMapped = 0;
  let excludedUtility = 0;
  let excludedOther = 0;

  for (const entry of dir.entries) {
    const clusterMeta = clusterByPath.get(entry.path);
    const hasActiveRule = Boolean(
      (entry.destinationId && destIdsWithActiveRule.has(entry.destinationId)) ||
        (entry.seoPageId && seoIdsWithActiveRule.has(entry.seoPageId)) ||
        pathsWithActiveRule.has(entry.path)
    );

    if (scope === "selected") {
      const matchId = entry.destinationId && destIdSet.has(entry.destinationId);
      const matchKey = keySet.has(entry.key) || keySet.has(entry.path);
      if (!matchId && !matchKey) continue;
    } else if (scope === "category") {
      if (catSet.size > 0) {
        const inPrimary = clusterMeta?.primaryCategory && catSet.has(clusterMeta.primaryCategory);
        if (!inPrimary) continue;
      }
    } else if (scope === "orphans") {
      if (entry.inboundLinks > 0) continue;
    }

    pagesChecked += 1;

    const outcome = classifyKeywordRuleTargetOutcome(entry, {
      pageByPath,
      hasActiveRule,
      ignoreUtility: scope === "selected",
      ignoreAlreadyMapped: scope === "selected",
    });

    if (!outcome.eligible) {
      if (outcome.outcome === "excludedCanonicalAliases") excludedCanonicalAliases += 1;
      else if (outcome.outcome === "excludedNeedsReview") excludedNeedsReview += 1;
      else if (outcome.outcome === "excludedAlreadyMapped") excludedAlreadyMapped += 1;
      else if (outcome.outcome === "excludedUtility") excludedUtility += 1;
      else excludedOther += 1;

      excludedPages.push({
        path: entry.path,
        title: entry.title,
        pageType: entry.pageType,
        primaryCategory: clusterMeta?.primaryCategoryName || "Uncategorized",
        outcome: outcome.outcome,
        reason: outcome.reason,
        canonicalOwnerPath: outcome.canonicalOwnerPath || null,
      });
      continue;
    }

    pagesReportedMissing += 1;

    if (targets.length >= maxLimit) {
      excludedOther += 1;
      excludedPages.push({
        path: entry.path,
        title: entry.title,
        pageType: entry.pageType,
        primaryCategory: clusterMeta?.primaryCategoryName || "Uncategorized",
        outcome: "excludedOther",
        reason: `Batch limit reached (${maxLimit}).`,
        canonicalOwnerPath: null,
      });
      continue;
    }

    targets.push({ entry, clusterMeta });
  }

  return {
    scope,
    categoryIds: [...catSet],
    pagesReportedMissing,
    pagesChecked,
    excludedCanonicalAliases,
    excludedNeedsReview,
    excludedAlreadyMapped,
    excludedUtility,
    excludedOther,
    excludedPages,
    targets,
    dbOwnedPhraseMap,
    pageByPath,
  };
}

/**
 * Generates high-precision candidate keyword mappings + anchor variations without mutating the DB,
 * enforcing canonical alias deduplication, strict primary intent checks, ownership resolution,
 * and comprehensive active/inactive/cross-candidate collision detection.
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

  const scoped = collectScopedKeywordTargets({
    dir,
    classifiedCtx,
    existingRules,
    scope,
    categoryIds,
    destinationIds,
    destinationKeys,
    limit,
  });
  const { targets, excludedPages, dbOwnedPhraseMap, pageByPath } = scoped;

  // First pass: extract candidate proposals per target
  const drafts = [];
  for (const { entry, clusterMeta } of targets) {
    const seoRow = entry.seoPageId ? seoMetaById.get(entry.seoPageId) : null;
    const postRow = entry.postId ? postMetaByPath.get(entry.path) : null;
    const built = buildSpecificCandidatesForDestination(entry, clusterMeta, {
      h1Title: seoRow?.h1Title || postRow?.title || entry.title,
      metaTitle: seoRow?.metaTitle || "",
      keywords: [seoRow?.keywords, entry.keywords, Array.isArray(postRow?.tags) ? postRow.tags.join(", ") : ""]
        .filter(Boolean)
        .join(", "),
    });
    const { destinationType, ruleCategory } = classifyRuleAndDestinationType(entry, clusterMeta);

    const secondaryTopics = (clusterMeta?.secondaryCategories || []).map((id) => CAT_NAME_BY_ID.get(id) || id);

    drafts.push({
      entry,
      clusterMeta,
      built,
      destinationType,
      ruleCategory,
      secondaryTopics,
    });
  }

  // Second pass: resolve cross-batch ownership of anchorVariations so specialized pages only retain
  // variations they legitimately own vs DB rules or stronger canonical peers in the batch
  const variationClaimsByNorm = new Map(); // norm -> [{ path, score }]
  for (const d of drafts) {
    const allPhrases = [d.built.recommendedKeyword, ...d.built.recommendedAnchorVariations];
    for (const ph of allPhrases) {
      const norm = normalizeKeywordPhrase(ph);
      if (!norm) continue;
      const { score } = computeOwnershipScore(d.entry, ph);
      if (!variationClaimsByNorm.has(norm)) variationClaimsByNorm.set(norm, []);
      variationClaimsByNorm.get(norm).push({ path: d.entry.path, score });
    }
  }

  const rawCandidates = drafts.map((d, idx) => {
    const { entry, clusterMeta, built, destinationType, ruleCategory, secondaryTopics } = d;
    const primaryNorm = normalizeKeywordPhrase(built.recommendedKeyword);

    // Filter out anchorVariations that are already owned in DB by another page OR cleanly won by a stronger batch peer
    const filteredVariations = built.recommendedAnchorVariations.filter((v) => {
      const norm = normalizeKeywordPhrase(v);
      if (!norm || norm === primaryNorm) return false;
      const dbOwners = dbOwnedPhraseMap.get(norm);
      if (dbOwners && [...dbOwners].some((p) => p !== entry.path)) {
        return false;
      }
      const claims = variationClaimsByNorm.get(norm) || [];
      if (claims.length > 1) {
        const sorted = [...claims].sort((a, b) => b.score - a.score);
        if (sorted[0].path !== entry.path) return false;
      }
      return true;
    });

    return {
      rowNumber: idx + 1,
      destinationId: entry.destinationId ?? null,
      seoPageId: entry.seoPageId ?? null,
      destinationKey: entry.key,
      destinationTitle: entry.title,
      destinationUrl: entry.canonicalUrl || `${SITE_URL}${entry.path}`,
      canonicalUrl: entry.canonicalUrl || `${SITE_URL}${entry.path}`,
      destinationPath: entry.path,
      pageType: destinationType,
      destinationType,
      topicClusterId: clusterMeta?.primaryCategory || null,
      topicClusterName: clusterMeta?.primaryCategoryName || "Uncategorized",
      primaryTopic: clusterMeta?.primaryCategoryName || "Uncategorized",
      secondaryTopics,
      isOrphan: entry.inboundLinks === 0,
      originalKeyword: built.originalKeyword,
      originalAnchorVariations: built.originalAnchorVariations,
      recommendedKeyword: built.recommendedKeyword,
      recommendedAnchorVariations: filteredVariations,
      keyword: built.recommendedKeyword,
      anchorVariations: filteredVariations,
      anchorVariationsRaw: filteredVariations.join(", "),
      category: ruleCategory,
      primaryIntentStatus: built.primaryIntentStatus,
      primaryIntentReason: built.primaryIntentReason,
      approved: true,
    };
  });

  // Third pass: comprehensive collision, canonical, intent, category & semantic validation across full queue + active & inactive DB rules
  const { candidates, counts } = validateKeywordRuleQueue(rawCandidates, existingRules, {
    destinationsByPath: pageByPath,
  });

  const mergedCounts = {
    ...counts,
    pagesReportedMissing: scoped.pagesReportedMissing,
    pagesChecked: scoped.pagesChecked,
    candidatesGenerated: candidates.length,
    excludedCanonicalAliases: scoped.excludedCanonicalAliases,
    excludedNeedsReview: scoped.excludedNeedsReview,
    excludedAlreadyMapped: scoped.excludedAlreadyMapped,
    excludedUtility: scoped.excludedUtility,
    excludedOther: scoped.excludedOther,
    totalExcluded: excludedPages.length,
    canonicalAliasesExcluded: scoped.excludedCanonicalAliases,
    skipped: excludedPages.length,
    reconciled: candidates.length + excludedPages.length === scoped.pagesChecked,
  };

  return {
    scope: scoped.scope,
    categoryIds: scoped.categoryIds,
    pagesReportedMissing: scoped.pagesReportedMissing,
    targetsChecked: scoped.pagesChecked,
    canonicalAliasesExcluded: scoped.excludedCanonicalAliases,
    candidates,
    excludedPages: excludedPages.slice(0, 200),
    skipped: excludedPages.slice(0, 200),
    counts: mergedCounts,
  };
}

/**
 * Revalidates an administrator-edited Review Queue against both all current queue rows AND
 * all existing active/inactive DB rules, recomputing fresh scope exclusion counters cleanly (no stale counts).
 */
export async function revalidateKeywordRuleCandidates(
  rows = [],
  { scope = "missing_all", categoryIds = [], destinationIds = [], destinationKeys = [], limit = 400 } = {}
) {
  const { dir, classifiedCtx, existingRules } = await loadAllRulesAndDestinations();
  const [{ candidates, counts }, scoped] = [
    validateKeywordRuleQueue(rows, existingRules, { destinationsByPath: dir.pageByPath }),
    collectScopedKeywordTargets({
      dir,
      classifiedCtx,
      existingRules,
      scope,
      categoryIds,
      destinationIds,
      destinationKeys,
      limit,
    }),
  ];

  const mergedCounts = {
    ...counts,
    pagesReportedMissing: scoped.pagesReportedMissing,
    pagesChecked: scoped.pagesChecked,
    candidatesGenerated: candidates.length,
    excludedCanonicalAliases: scoped.excludedCanonicalAliases,
    excludedNeedsReview: scoped.excludedNeedsReview,
    excludedAlreadyMapped: scoped.excludedAlreadyMapped,
    excludedUtility: scoped.excludedUtility,
    excludedOther: scoped.excludedOther,
    totalExcluded: scoped.excludedPages.length,
    canonicalAliasesExcluded: scoped.excludedCanonicalAliases,
    skipped: scoped.excludedPages.length,
    reconciled: candidates.length + scoped.excludedPages.length === scoped.pagesChecked,
  };

  return {
    scope: scoped.scope,
    categoryIds: scoped.categoryIds,
    pagesReportedMissing: scoped.pagesReportedMissing,
    targetsChecked: scoped.pagesChecked,
    canonicalAliasesExcluded: scoped.excludedCanonicalAliases,
    candidates,
    excludedPages: scoped.excludedPages.slice(0, 200),
    skipped: scoped.excludedPages.slice(0, 200),
    counts: mergedCounts,
  };
}

/**
 * Strictly revalidates every selected candidate immediately before transactional insertion.
 * Blocks any unresolved exact conflicts, anchor variation conflicts, canonical conflicts,
 * category mismatches, intent errors, or duplicates on the server side.
 */
export async function commitGeneratedKeywordRules(rows = [], { allowSemanticReview = false } = {}) {
  const { dir, existingRules } = await loadAllRulesAndDestinations();

  // Recompute validation server-side on ALL rows in submitted order + existing DB rules
  const { candidates, counts } = validateKeywordRuleQueue(rows, existingRules, {
    destinationsByPath: dir.pageByPath,
  });

  const selectedCandidates = candidates.filter((c, idx) => rows[idx]?.approved !== false);
  if (!selectedCandidates.length) {
    return {
      ok: false,
      insertedCount: 0,
      skippedCount: candidates.length,
      failedCount: 0,
      counts,
      error: "Select at least one valid generated keyword mapping to activate.",
    };
  }

  // Server-side hard block against invalid/conflicting rows
  const disallowed = selectedCandidates.filter((c) => {
    if (c.activationEligible) return false;
    if (allowSemanticReview && c.validationStatus === "potential_semantic_conflict" && !c.isBlocked) {
      return false;
    }
    return true;
  });

  if (disallowed.length > 0) {
    return {
      ok: false,
      insertedCount: 0,
      skippedCount: 0,
      failedCount: disallowed.length,
      counts,
      blockedRows: disallowed.slice(0, 15).map((r) => ({
        rowNumber: r.rowNumber,
        keyword: r.keyword,
        destinationPath: r.destinationPath,
        validationStatus: r.validationStatus,
        blockingReason: r.blockingReason,
      })),
      error: `Cannot activate ${disallowed.length} conflicting or invalid candidate(s): ${disallowed[0].blockingReason || disallowed[0].validationStatus}`,
    };
  }

  // Ensure every row has a valid destinationId before transactional DB insert
  const eligibleToInsert = [];
  for (const row of selectedCandidates) {
    const entry = dir.pageByPath.get(stripTrailingSlashes(row.destinationPath));
    let destId = entry?.destinationId || row.destinationId;
    if (!destId) {
      const dbDest = await prisma.internalDestination.findUnique({
        where: { path: stripTrailingSlashes(row.destinationPath) },
        select: { id: true, seoPageId: true },
      });
      destId = dbDest?.id || null;
    }
    if (!destId) {
      return {
        ok: false,
        insertedCount: 0,
        skippedCount: 0,
        failedCount: 1,
        counts,
        error: `Destination record missing for ${row.destinationPath}. Sync sitemap first.`,
      };
    }
    eligibleToInsert.push({
      keyword: row.keyword,
      anchorVariations: row.anchorVariations,
      category: row.category || "category",
      destinationId: destId,
      targetPageId: entry?.seoPageId ?? row.seoPageId ?? null,
    });
  }

  const { insertedCount, batches } = await insertValidatedRulesTransactionally(eligibleToInsert);
  invalidateOrphanDirectoryCache();

  return {
    ok: true,
    insertedCount,
    skippedCount: Math.max(0, candidates.length - insertedCount),
    failedCount: 0,
    batches,
    counts,
  };
}

/**
 * Exports the complete generated review queue with all 15 audit & validation columns.
 */
export function exportGeneratedKeywordCandidates(rows = [], format = "xlsx") {
  const exportRows = (rows || []).map((r) => ({
    OriginalKeyword: r.originalKeyword || r.keyword || "",
    OriginalAnchorVariations: Array.isArray(r.originalAnchorVariations)
      ? r.originalAnchorVariations.join(", ")
      : r.originalAnchorVariationsRaw || "",
    RecommendedKeyword: r.keyword || r.recommendedKeyword || "",
    RecommendedAnchorVariations: Array.isArray(r.anchorVariations)
      ? r.anchorVariations.join(", ")
      : r.anchorVariationsRaw || "",
    DestinationURL: r.destinationUrl || "",
    CanonicalURL: r.canonicalUrl || r.destinationUrl || "",
    DestinationType: r.destinationType || r.pageType || "seo_page",
    PrimaryTopic: r.primaryTopic || r.topicClusterName || "Uncategorized",
    SecondaryTopics: Array.isArray(r.secondaryTopics) ? r.secondaryTopics.join(", ") : "",
    ConflictingPhrases: Array.isArray(r.conflictingPhrases) ? r.conflictingPhrases.join(", ") : "",
    CompetingDestinations: Array.isArray(r.competingDestinations)
      ? [...new Set(r.competingDestinations.map((c) => `${c.path} (${c.source})`))].join(" | ")
      : "",
    ValidationStatus: r.validationStatus || r.status || "valid",
    BlockingReason: r.blockingReason || "",
    RecommendedAction: r.recommendedAction || "",
    ActivationEligibility: r.activationEligible ? "Eligible" : "Not Eligible",
  }));

  return buildMappingsWorkbookBuffer(
    exportRows.length
      ? exportRows
      : [
          {
            OriginalKeyword: "",
            OriginalAnchorVariations: "",
            RecommendedKeyword: "",
            RecommendedAnchorVariations: "",
            DestinationURL: "",
            CanonicalURL: "",
            DestinationType: "",
            PrimaryTopic: "",
            SecondaryTopics: "",
            ConflictingPhrases: "",
            CompetingDestinations: "",
            ValidationStatus: "",
            BlockingReason: "",
            RecommendedAction: "",
            ActivationEligibility: "",
          },
        ],
    format === "csv" ? "csv" : "xlsx"
  );
}
