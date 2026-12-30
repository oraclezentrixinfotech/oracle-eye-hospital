import {
  buildDestinationTopicProfile,
  checkAnchorDestinationCompatibility,
  cleanTitleForMatching,
  tokenizeSignificantTerms,
} from "./internalLinkingRelevance.mjs";
import {
  classifyPageMultiDimensional,
  DEFAULT_TOPIC_CATEGORIES,
  resolveCanonicalAliasOwner,
} from "./topicClustersCore.mjs";

const GENERIC_NON_OWNER_PHRASES = new Set([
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
  "best eye hospital",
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

const BROAD_CANONICAL_OWNERS = new Set([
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
]);

export function stripTrailingSlashes(p) {
  const s = String(p || "/").replace(/\/+$/, "").toLowerCase();
  return s || "/";
}

/**
 * Normalizes phrase text for exact collision comparisons (case, punctuation, whitespace, UK/US spelling).
 */
export function normalizeKeywordPhrase(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/\bcentres?\b/g, "center")
    .replace(/\bpaediatric\b/g, "pediatric")
    .replace(/\bbladeness\b|\bbladeless\b/g, "blade free")
    .replace(/\beyecare\b/g, "eye care")
    .replace(/['"`’“”.,:;!?()[\]{}]+/g, " ")
    .replace(/[-–—_/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Computes a location-agnostic & stopword-light signature for detecting *potential semantic conflicts*
 * (e.g. "phaco surgery moradabad" vs "phaco surgery" or "in moradabad") without silently merging phrases.
 */
export function semanticSignature(raw) {
  return normalizeKeywordPhrase(raw)
    .replace(/\b(?:in|at|near|for)\s+(?:moradabad|bijnor|chandausi|rampur|sambhal|amroha|kashipur|uttar pradesh|india)\b/g, " ")
    .replace(/\b(?:moradabad|bijnor|chandausi|rampur|sambhal|amroha|kashipur|best|top|affordable)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanPhraseDisplay(raw) {
  return String(raw || "")
    .replace(/[|–—•].*$/, "")
    .replace(/:\s+.*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function slugToCandidatePhrase(slug) {
  return String(slug || "")
    .replace(/^\/+/, "")
    .replace(/^(blog|services|doctors)\//i, "")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Derives both Destination Type (from registry source/category) and DB Rule Category
 * ("service" | "location" | "category") without misclassifying Moradabad treatment/blog pages as "location".
 */
export function classifyRuleAndDestinationType(entry, clusterMeta = null) {
  const pathLower = stripTrailingSlashes(entry?.path || (entry?.slug ? `/${entry.slug}` : "/"));
  const rawType = String(entry?.pageType || entry?.category || "seo_page").toLowerCase();
  const sourceType = String(entry?.sourceType || "").toLowerCase();

  let destinationType = rawType;
  if (sourceType === "blog" || pathLower === "/blog" || pathLower.startsWith("/blog/")) {
    destinationType = "blog";
  } else if (sourceType === "doctor" || pathLower.startsWith("/doctors/") || rawType === "doctor") {
    destinationType = "doctor";
  } else if (rawType === "service" || pathLower.startsWith("/services/") || /-(service|services|clinic)$/.test(pathLower)) {
    destinationType = "service";
  } else if (pathLower === "/") {
    destinationType = "homepage";
  } else if (
    rawType === "location" ||
    /^\/eye-(hospital|doctor|care|specialist)-(?:near|in)-/i.test(pathLower) ||
    clusterMeta?.primaryCategory === "locations"
  ) {
    destinationType = "location";
  } else if (!["homepage", "seo_page", "service", "blog", "doctor", "location", "info"].includes(rawType)) {
    destinationType = entry?.seoPageId ? "seo_page" : "seo_page";
  }

  // Existing supported DB InternalLinkRule.category values: "service" | "location" | "category"
  let ruleCategory = "category";
  if (destinationType === "location") {
    ruleCategory = "location";
  } else if (destinationType === "blog" || destinationType === "info" || destinationType === "homepage") {
    ruleCategory = "category";
  } else if (destinationType === "service" || destinationType === "doctor") {
    ruleCategory = "service";
  } else {
    // seo_page: clinical treatment/surgical/lens pages -> "service"; informational/symptom/other -> "category"
    const clinicalServiceRe = /\b(surgery|treatment|operation|phaco|laser|iol|lens|service|clinic|implant|surgeon|doctor|capsulotomy|vitrectomy|trabeculectomy)\b/i;
    ruleCategory = clinicalServiceRe.test(`${entry?.title || ""} ${pathLower}`) ? "service" : "category";
  }

  return { destinationType, ruleCategory };
}

/**
 * Computes deterministic destination ownership score for a normalized phrase so contested phrases
 * recommend the single strongest canonical owner based on slug, title, search intent, and canonical authority.
 */
export function computeOwnershipScore(destEntry, phrase) {
  const normPhrase = normalizeKeywordPhrase(phrase);
  const semPhrase = semanticSignature(phrase);
  const titleClean = normalizeKeywordPhrase(cleanTitleForMatching(destEntry?.title || destEntry?.h1Title || ""));
  const slugClean = normalizeKeywordPhrase(slugToCandidatePhrase(destEntry?.slug || destEntry?.path || ""));
  const semTitle = semanticSignature(titleClean);
  const semSlug = semanticSignature(slugClean);

  let score = 0;
  const reasons = [];

  if (normPhrase && slugClean === normPhrase) {
    score += 50;
    reasons.push("Exact canonical slug match");
  } else if (semPhrase && semSlug === semPhrase) {
    score += 42;
    reasons.push("Exact canonical topic slug");
  } else if (semPhrase && semSlug.includes(semPhrase)) {
    score += 22;
  }

  if (normPhrase && titleClean === normPhrase) {
    score += 38;
    reasons.push("Exact H1/title match");
  } else if (semPhrase && semTitle === semPhrase) {
    score += 32;
    reasons.push("Exact H1/title topic");
  } else if (semPhrase && semTitle.includes(semPhrase)) {
    score += 18;
  }

  const profile = buildDestinationTopicProfile(destEntry);
  const compat = checkAnchorDestinationCompatibility(phrase, profile, { isRuleMatch: true });
  if (!compat.compatible) {
    score -= 60;
    reasons.push(`Intent conflict: ${compat.reason}`);
  } else {
    score += 15;
  }

  const pathLower = stripTrailingSlashes(destEntry?.path || "");
  if (resolveCanonicalAliasOwner(pathLower)) {
    score -= 40;
    reasons.push("Non-canonical alias path");
  } else {
    score += 10;
  }

  // Main canonical hubs get a natural boost when owning the broad category phrase
  if (BROAD_CANONICAL_OWNERS.has(pathLower) && semPhrase.split(" ").length <= 3) {
    score += 16;
    reasons.push("Authoritative hub/pillar page");
  }

  if (destEntry?.inboundLinks > 0) {
    score += Math.min(8, destEntry.inboundLinks);
  }
  if (destEntry?.inSitemap) score += 4;
  if (destEntry?.sourceType === "blog") score -= 8; // Prefer landing/service pages over blog posts for commercial/service head terms

  return { score, reasons, compat };
}

/**
 * Extracts high-precision candidate keyword + specific anchor variations for one destination,
 * rejecting generic catch-all metadata pollution and facet/intent mismatches.
 */
export function buildSpecificCandidatesForDestination(entry, clusterMeta = null, metaSignals = {}) {
  const pathLower = stripTrailingSlashes(entry?.path || (entry?.slug ? `/${entry.slug}` : "/"));
  const rawTitle = String(metaSignals.h1Title || entry?.title || "");
  const cleanTitle = cleanTitleForMatching(rawTitle);
  const slugPhraseRaw = slugToCandidatePhrase(entry?.slug || pathLower);
  const seoKeywordsRaw = String(metaSignals.keywords || entry?.keywords || "")
    .split(/[,;\n]+/)
    .map((k) => cleanPhraseDisplay(k))
    .filter(Boolean);

  const destForProfile = {
    ...entry,
    title: rawTitle,
    h1Title: rawTitle,
    path: pathLower,
    slug: entry?.slug || pathLower.slice(1),
    keywords: seoKeywordsRaw.join(", "),
  };
  const destProfile = buildDestinationTopicProfile(destForProfile);
  const slugTokens = new Set(tokenizeSignificantTerms(slugPhraseRaw));
  const titleTokens = new Set(tokenizeSignificantTerms(cleanTitle));
  const coreTokens = new Set([...slugTokens, ...titleTokens]);

  const rawPool = [];
  const addPool = (phrase, sourceSignal, baseWeight) => {
    const display = cleanPhraseDisplay(phrase);
    if (display.length < 4 || display.length > 120) return;
    const words = display.split(/\s+/).filter(Boolean);
    if (words.length > 9) return;
    const norm = normalizeKeywordPhrase(display);
    if (!norm) return;
    if (GENERIC_NON_OWNER_PHRASES.has(norm) && !BROAD_CANONICAL_OWNERS.has(pathLower)) return;
    rawPool.push({ phrase: display, norm, sem: semanticSignature(display), sourceSignal, baseWeight });
  };

  // Priority 1: Clean Title without trailing hospital boilerplate + Canonical Slug variants
  if (cleanTitle) addPool(cleanTitle, "h1_title", 5);
  const titleNoCity = cleanTitle.replace(/\s+(?:in|near|at|for)\s+(?:moradabad|uttar pradesh|india)\b.*$/i, "").trim();
  if (titleNoCity && titleNoCity !== cleanTitle) addPool(titleNoCity, "title_core", 6);
  if (slugPhraseRaw) {
    addPool(slugPhraseRaw, "canonical_slug", 5);
    const slugNoCity = slugPhraseRaw.replace(/\s+(?:in|near|at|for)\s+(?:moradabad|bijnor|chandausi|rampur|sambhal|amroha|uttar pradesh)\b.*$/i, "").trim();
    if (slugNoCity && slugNoCity !== slugPhraseRaw) addPool(slugNoCity, "slug_core", 6);
  }
  if (metaSignals.metaTitle) addPool(cleanTitleForMatching(metaSignals.metaTitle), "meta_title", 4);

  // Priority 2: SEO metadata keywords ONLY when clinically faithful to this destination's own core topic/slug tokens
  for (const kw of seoKeywordsRaw) {
    const kwTokens = tokenizeSignificantTerms(kw);
    const overlapCount = kwTokens.filter((t) => coreTokens.has(t)).length;
    // Require strong overlap with slug/H1 OR multi-token specialty cue so shared boilerplate tags don't leak
    if (kwTokens.length === 0 || overlapCount === 0) continue;
    if (!BROAD_CANONICAL_OWNERS.has(pathLower) && overlapCount < Math.min(2, kwTokens.length) && semLength(kw) <= 3) {
      continue;
    }
    addPool(kw, "seo_keyword", 3);
  }

  // Priority 3: Entity + location if aligned
  if (clusterMeta?.treatmentType && clusterMeta?.medicalCondition) {
    // Only add exact condition anchor if supported by title
    if (titleTokens.has(clusterMeta.medicalCondition.toLowerCase().split(" ")[0])) {
      addPool(clusterMeta.medicalCondition, "entity", 2);
    }
  }

  // Deduplicate & keep ONLY strict-intent compatible phrases for this exact destination
  const compatible = [];
  const rejectedMetaPhrases = [];
  const seenNorm = new Set();

  for (const item of rawPool) {
    if (seenNorm.has(item.norm)) continue;
    seenNorm.add(item.norm);

    const compat = checkAnchorDestinationCompatibility(item.phrase, destProfile, { isRuleMatch: true });
    if (!compat.compatible) {
      rejectedMetaPhrases.push({ phrase: item.phrase, reason: compat.reason });
      continue;
    }

    // Extra guard for specialized pages: require phrase to reflect page's specific modifier if page is specialized
    if (destProfile.isSpecialized && destProfile.specializationCueRe && !destProfile.specializationCueRe.test(item.phrase)) {
      rejectedMetaPhrases.push({
        phrase: item.phrase,
        reason: `Lacks specialized modifier required for "${destProfile.cleanTitle}".`,
      });
      continue;
    }

    const ownScore = computeOwnershipScore(entry, item.phrase).score;
    compatible.push({
      ...item,
      ownershipScore: ownScore,
    });
  }

  compatible.sort((a, b) => b.ownershipScore - a.ownershipScore || b.baseWeight - a.baseWeight || a.phrase.length - b.phrase.length);

  // Original raw metadata representation for side-by-side audit export
  const originalKeyword = seoKeywordsRaw[0] || slugPhraseRaw || cleanTitle;
  const originalAnchorVariations = seoKeywordsRaw.slice(1, 8);

  const primary = compatible[0] || null;
  // Deduplicate semantic equivalents within the same rule's variations (unless clearly distinct phrasings) while capping cleanly at max 3 high-precision variations (zero forced filler!)
  const recommendedVariations = [];
  if (primary) {
    const usedNorms = new Set([primary.norm]);
    for (const alt of compatible.slice(1)) {
      if (usedNorms.has(alt.norm)) continue;
      // Only include variations that score positively on ownership so weak tail terms never slip in
      if (alt.ownershipScore < 15) continue;
      usedNorms.add(alt.norm);
      recommendedVariations.push(alt.phrase);
      if (recommendedVariations.length >= 3) break;
    }
  }

  let primaryIntentStatus = "ok";
  let primaryIntentReason = null;
  if (!primary) {
    primaryIntentStatus = "incorrect_primary_intent";
    primaryIntentReason = rejectedMetaPhrases[0]?.reason || "No intent-valid keyword matched this destination's title and slug.";
  } else {
    const origCompat = checkAnchorDestinationCompatibility(originalKeyword, destProfile, { isRuleMatch: true });
    if (!origCompat.compatible) {
      primaryIntentStatus = "recovered_from_mismatched_meta";
      primaryIntentReason = `Original metadata keyword "${originalKeyword}" mismatched destination intent (${origCompat.reason}); replaced with "${primary.phrase}".`;
    }
  }

  return {
    destProfile,
    originalKeyword,
    originalAnchorVariations,
    recommendedKeyword: primary ? primary.phrase : originalKeyword,
    recommendedAnchorVariations: recommendedVariations,
    primaryIntentStatus,
    primaryIntentReason,
    rejectedMetaPhrases,
  };
}

function semLength(phrase) {
  return semanticSignature(phrase).split(" ").filter(Boolean).length;
}

/**
 * Comprehensive validation across ALL candidates + ALL existing DB rules (active & inactive):
 * checks primary vs primary, primary vs variation, variation vs primary, variation vs variation,
 * canonical aliases/mismatches, primary intent, category mismatch, and semantic overlap.
 */
export function validateKeywordRuleQueue(rawCandidates = [], existingRules = [], options = {}) {
  const destinationsByPath = options.destinationsByPath instanceof Map ? options.destinationsByPath : new Map();

  // 1. Index ALL existing DB rules (both active AND inactive!) across primary keyword + every anchorVariation
  const dbExactIndex = new Map(); // normPhrase -> [{ ruleId, path, title, active, field }]
  const dbSemanticIndex = new Map(); // semPhrase -> [{ ruleId, phrase, path, title, active, field }]
  const dbExactPairSet = new Set(); // normPhrase::pathLower

  const addDbEntry = (rawPhrase, meta) => {
    const norm = normalizeKeywordPhrase(rawPhrase);
    const sem = semanticSignature(rawPhrase);
    if (!norm) return;
    if (!dbExactIndex.has(norm)) dbExactIndex.set(norm, []);
    dbExactIndex.get(norm).push({ ...meta, phrase: rawPhrase, norm });
    if (sem) {
      if (!dbSemanticIndex.has(sem)) dbSemanticIndex.set(sem, []);
      dbSemanticIndex.get(sem).push({ ...meta, phrase: rawPhrase, norm, sem });
    }
  };

  for (const rule of existingRules || []) {
    const pathKey = stripTrailingSlashes(
      rule.destination?.path || (rule.targetPage?.slug ? `/${rule.targetPage.slug}` : rule.destinationPath || "")
    );
    const title = rule.destination?.title || rule.targetPage?.h1Title || rule.destinationTitle || pathKey;
    const baseMeta = {
      source: rule.active === false ? "db_inactive" : "db_active",
      ruleId: rule.id,
      path: pathKey,
      title,
      active: rule.active !== false,
    };
    const kwNorm = normalizeKeywordPhrase(rule.keyword);
    if (kwNorm && pathKey) dbExactPairSet.add(`${kwNorm}::${pathKey}`);
    addDbEntry(rule.keyword, { ...baseMeta, field: "keyword" });
    for (const v of Array.isArray(rule.anchorVariations) ? rule.anchorVariations : []) {
      addDbEntry(v, { ...baseMeta, field: "anchor_variation" });
    }
  }

  // 2. Index ALL generated candidates in this queue across primary keyword + every variation
  const queueExactIndex = new Map(); // normPhrase -> [{ rowNumber, path, title, field, phrase }]
  const queueSemanticIndex = new Map(); // semPhrase -> [...]

  const normalizedRows = rawCandidates.map((cand, idx) => {
    const pathLower = stripTrailingSlashes(cand.destinationPath || cand.destinationUrl || "");
    const keyword = cleanPhraseDisplay(cand.keyword || cand.recommendedKeyword || "");
    const variations = Array.isArray(cand.anchorVariations)
      ? [...new Set(cand.anchorVariations.map((v) => cleanPhraseDisplay(v)).filter(Boolean))]
      : [];
    const destRecord = destinationsByPath.get(pathLower) || cand;

    return {
      ...cand,
      rowNumber: cand.rowNumber ?? idx + 1,
      destinationPath: pathLower,
      keyword,
      anchorVariations: variations,
      anchorVariationsRaw: variations.join(", "),
      _destRecord: destRecord,
    };
  });

  const addQueueEntry = (rawPhrase, meta) => {
    const norm = normalizeKeywordPhrase(rawPhrase);
    const sem = semanticSignature(rawPhrase);
    if (!norm) return;
    if (!queueExactIndex.has(norm)) queueExactIndex.set(norm, []);
    queueExactIndex.get(norm).push({ ...meta, phrase: rawPhrase, norm });
    if (sem) {
      if (!queueSemanticIndex.has(sem)) queueSemanticIndex.set(sem, []);
      queueSemanticIndex.get(sem).push({ ...meta, phrase: rawPhrase, norm, sem });
    }
  };

  for (const row of normalizedRows) {
    addQueueEntry(row.keyword, {
      source: "queue_candidate",
      rowNumber: row.rowNumber,
      path: row.destinationPath,
      title: row.destinationTitle || row.destinationPath,
      field: "keyword",
    });
    for (const v of row.anchorVariations) {
      addQueueEntry(v, {
        source: "queue_candidate",
        rowNumber: row.rowNumber,
        path: row.destinationPath,
        title: row.destinationTitle || row.destinationPath,
        field: "anchor_variation",
      });
    }
  }

  // 3. Evaluate every candidate thoroughly
  const validated = normalizedRows.map((row) => {
    const pathLower = row.destinationPath;
    const destObj = row._destRecord || {};
    const aliasOwner = resolveCanonicalAliasOwner(pathLower);
    const destProfile = buildDestinationTopicProfile({
      ...destObj,
      path: pathLower,
      title: row.destinationTitle || destObj.title || "",
      keywords: row.originalAnchorVariations?.join(", ") || destObj.keywords || "",
    });
    const topicCheck = classifyPageMultiDimensional(
      {
        path: pathLower,
        title: row.destinationTitle || destObj.title || "",
        keywords: destObj.keywords || "",
        pageType: row.destinationType || destObj.category || "seo_page",
        sourceType: destObj.sourceType || "",
      },
      DEFAULT_TOPIC_CATEGORIES
    );

    const exactKeywordConflicts = [];
    const anchorVariationConflicts = [];
    const potentialSemanticConflicts = [];
    const conflictingPhrasesSet = new Set();
    const competingDestinationsMap = new Map(); // path -> { path, title, source, phrase, field, conflictType, ownershipScore }
    let hasDuplicate = false;
    let hasCanonicalConflict = false;
    let hasIncorrectPrimaryIntent = false;
    let hasCategoryMismatch = false;
    let manualReviewRequired = false;
    const blockingReasons = [];
    const recommendedActions = [];

    // 3a. Canonical conflict check
    if (aliasOwner) {
      hasCanonicalConflict = true;
      blockingReasons.push(`Route ${pathLower} is a non-canonical alias; canonical destination is ${aliasOwner}.`);
      recommendedActions.push(`Target canonical ${aliasOwner} instead of ${pathLower}.`);
    } else if (destObj.isEligible === false || destObj.isPublished === false || destObj.isIndexable === false) {
      hasCanonicalConflict = true;
      blockingReasons.push(`Destination is ineligible/unpublished/noindex (${destObj.validationStatus || "ineligible"}).`);
      recommendedActions.push("Verify canonical URL and indexability before creating a rule.");
    } else if (row.canonicalUrl && destObj.canonicalUrl && stripTrailingSlashes(new URL(row.canonicalUrl).pathname) !== stripTrailingSlashes(new URL(destObj.canonicalUrl).pathname)) {
      hasCanonicalConflict = true;
      blockingReasons.push(`Canonical URL (${destObj.canonicalUrl}) differs from URL (${row.canonicalUrl}).`);
    }

    // 3b. Topic & category check (must not force off-domain or mismatched category pages)
    if (topicCheck.confidenceLevel === "uncertain" && !topicCheck.primaryCategory) {
      hasCategoryMismatch = true;
      blockingReasons.push(topicCheck.classificationReason || "Destination is non-ophthalmology or uncategorizable.");
      recommendedActions.push("Review page topic before activating internal link rules.");
    }

    // 3c. Primary keyword intent check
    if (!row.keyword || row.keyword.length < 2) {
      hasIncorrectPrimaryIntent = true;
      blockingReasons.push("Primary keyword is missing or too short.");
    } else {
      const kwCompat = checkAnchorDestinationCompatibility(row.keyword, destProfile, { isRuleMatch: true });
      if (!kwCompat.compatible) {
        if (/topic mismatch/i.test(kwCompat.reason)) {
          hasCategoryMismatch = true;
        } else {
          hasIncorrectPrimaryIntent = true;
        }
        blockingReasons.push(kwCompat.reason);
        recommendedActions.push("Edit primary keyword to match this destination's exact search intent.");
      }
      if (destProfile.isSpecialized && destProfile.specializationCueRe && !destProfile.specializationCueRe.test(row.keyword)) {
        hasIncorrectPrimaryIntent = true;
        blockingReasons.push(`Primary keyword "${row.keyword}" is too broad for specialized destination "${destProfile.cleanTitle}".`);
        recommendedActions.push(`Include "${destProfile.specializationLabel}" qualifier in primary keyword.`);
      }
    }

    // Check variations individually for intent compatibility too
    for (const v of row.anchorVariations) {
      const vCompat = checkAnchorDestinationCompatibility(v, destProfile, { isRuleMatch: true });
      if (!vCompat.compatible) {
        anchorVariationConflicts.push({ phrase: v, reason: vCompat.reason });
        conflictingPhrasesSet.add(v);
        blockingReasons.push(`Variation "${v}": ${vCompat.reason}`);
      }
    }

    // Helper to inspect collisions of a single phrase ("keyword" or "anchor_variation")
    const inspectPhraseCollisions = (phrase, myField) => {
      const norm = normalizeKeywordPhrase(phrase);
      const sem = semanticSignature(phrase);
      if (!norm) return;

      // Exact duplicate in DB on same path
      if (myField === "keyword" && dbExactPairSet.has(`${norm}::${pathLower}`)) {
        hasDuplicate = true;
        blockingReasons.push(`Duplicate: "${phrase}" is already mapped to ${pathLower} in Keyword Mappings.`);
        return;
      }

      // Exact DB matches (active + inactive rules)
      for (const hit of dbExactIndex.get(norm) || []) {
        if (hit.path === pathLower) continue;
        conflictingPhrasesSet.add(phrase);
        const conflictObj = {
          phrase,
          myField,
          otherField: hit.field,
          source: hit.source,
          ruleId: hit.ruleId,
          path: hit.path,
          title: hit.title,
        };
        if (myField === "keyword") exactKeywordConflicts.push(conflictObj);
        else anchorVariationConflicts.push(conflictObj);
        competingDestinationsMap.set(`${hit.path}::${norm}`, {
          path: hit.path,
          title: hit.title,
          source: hit.source === "db_inactive" ? "Existing paused rule" : "Existing active rule",
          phrase,
          field: hit.field,
          conflictType: "exact",
        });
      }

      // Exact queue matches across ALL candidates
      for (const hit of queueExactIndex.get(norm) || []) {
        if (hit.path === pathLower) continue;
        conflictingPhrasesSet.add(phrase);
        const conflictObj = {
          phrase,
          myField,
          otherField: hit.field,
          source: "queue_candidate",
          rowNumber: hit.rowNumber,
          path: hit.path,
          title: hit.title,
        };
        if (myField === "keyword") exactKeywordConflicts.push(conflictObj);
        else anchorVariationConflicts.push(conflictObj);
        competingDestinationsMap.set(`${hit.path}::${norm}`, {
          path: hit.path,
          title: hit.title,
          source: `Generated candidate #${hit.rowNumber}`,
          phrase,
          field: hit.field,
          conflictType: "exact",
        });
      }

      // Potential semantic conflicts (same location-stripped topic signature on different destinations, when NOT already exact!)
      if (sem && sem.split(" ").length >= 2) {
        for (const hit of [...(dbSemanticIndex.get(sem) || []), ...(queueSemanticIndex.get(sem) || [])]) {
          if (hit.path === pathLower || hit.norm === norm) continue;
          // Only flag semantic collision if same clinical sub-topic or closely competing normalized variants
          potentialSemanticConflicts.push({
            phrase,
            competingPhrase: hit.phrase,
            path: hit.path,
            title: hit.title,
            source: hit.source,
          });
          competingDestinationsMap.set(`${hit.path}::sem::${sem}`, {
            path: hit.path,
            title: hit.title,
            source: hit.source === "queue_candidate" ? `Generated candidate #${hit.rowNumber}` : hit.source === "db_inactive" ? "Existing paused rule" : "Existing active rule",
            phrase: hit.phrase,
            field: hit.field,
            conflictType: "semantic",
          });
        }
      }
    };

    inspectPhraseCollisions(row.keyword, "keyword");
    for (const v of row.anchorVariations) {
      inspectPhraseCollisions(v, "anchor_variation");
    }

    // Compute preferred owner suggestions for any competing phrases
    const competingDestinations = Array.from(competingDestinationsMap.values());
    let preferredOwnerSummary = null;
    if (exactKeywordConflicts.length > 0 || anchorVariationConflicts.length > 0 || potentialSemanticConflicts.length > 0) {
      const samplePhrase = row.keyword && exactKeywordConflicts.length ? row.keyword : [...conflictingPhrasesSet][0] || row.keyword;
      const contenderList = [
        { path: pathLower, title: row.destinationTitle || destObj.title || pathLower, ...destObj, inboundLinks: destObj.inboundLinks || 0 },
        ...competingDestinations.map((c) => ({
          path: c.path,
          title: c.title,
          ...(destinationsByPath.get(c.path) || {}),
        })),
      ];
      const uniqueContenders = [];
      const seenPaths = new Set();
      for (const ct of contenderList) {
        if (seenPaths.has(ct.path)) continue;
        seenPaths.add(ct.path);
        const s = computeOwnershipScore(ct, samplePhrase);
        uniqueContenders.push({ path: ct.path, title: ct.title, score: s.score, reasons: s.reasons });
      }
      uniqueContenders.sort((a, b) => b.score - a.score);
      if (uniqueContenders.length > 1) {
        const top = uniqueContenders[0];
        const second = uniqueContenders[1];
        const ambiguous = Math.abs(top.score - second.score) < 10;
        preferredOwnerSummary = {
          phrase: samplePhrase,
          recommendedPath: top.path,
          recommendedTitle: top.title,
          ambiguous,
          explanation: ambiguous
            ? `Ownership for "${samplePhrase}" is closely tied (${top.path} vs ${second.path}); manual review required.`
            : `Preferred owner for "${samplePhrase}": ${top.path} (${top.reasons.slice(0, 2).join(", ") || "higher canonical relevance"}).`,
        };
        if (ambiguous) manualReviewRequired = true;
      }
    }

    // Determine single authoritative validationStatus
    let validationStatus = "valid";
    if (hasCanonicalConflict) validationStatus = "canonical_conflict";
    else if (hasCategoryMismatch) validationStatus = "category_mismatch";
    else if (hasDuplicate) validationStatus = "duplicate";
    else if (hasIncorrectPrimaryIntent) validationStatus = "incorrect_primary_intent";
    else if (exactKeywordConflicts.length > 0) validationStatus = "exact_keyword_conflict";
    else if (anchorVariationConflicts.length > 0) validationStatus = "anchor_variation_conflict";
    else if (potentialSemanticConflicts.length > 0) {
      validationStatus = "potential_semantic_conflict";
      manualReviewRequired = true;
      blockingReasons.push(
        `Potential semantic overlap (${potentialSemanticConflicts.map((s) => `"${s.phrase}" ~ "${s.competingPhrase}" -> ${s.path}`).slice(0, 2).join("; ")}).`
      );
      recommendedActions.push("Verify phrase ownership or keep distinct qualifiers so destinations do not cannibalize.");
    }

    if (exactKeywordConflicts.length > 0) {
      blockingReasons.push(
        `Primary keyword "${row.keyword}" conflicts with ${exactKeywordConflicts.map((c) => c.path).slice(0, 3).join(", ")}.`
      );
      recommendedActions.push("Edit primary keyword to a unique phrase or assign to its preferred canonical owner.");
    }
    if (anchorVariationConflicts.length > 0) {
      const badVars = [...new Set(anchorVariationConflicts.map((a) => `"${a.phrase}"`))];
      blockingReasons.push(`Conflicting anchor variation(s): ${badVars.slice(0, 4).join(", ")}.`);
      recommendedActions.push("Remove conflicting anchor variations using the × chip button before activating.");
    }

    if (row.primaryIntentReason && validationStatus === "valid" && row.primaryIntentStatus === "recovered_from_mismatched_meta") {
      recommendedActions.push(row.primaryIntentReason);
    }

    const activationEligible = validationStatus === "valid" && !manualReviewRequired && !hasDuplicate && !hasCanonicalConflict;
    const isBlocked = [
      "canonical_conflict",
      "category_mismatch",
      "incorrect_primary_intent",
      "exact_keyword_conflict",
      "anchor_variation_conflict",
      "duplicate",
      "blocked",
    ].includes(validationStatus);

    return {
      ...row,
      keyword: row.keyword,
      anchorVariations: row.anchorVariations,
      anchorVariationsRaw: row.anchorVariations.join(", "),
      validationStatus,
      // Keep coarse `status` compatible with UI filters ("valid" | "conflict" | "duplicate" | "blocked")
      status: activationEligible
        ? "valid"
        : hasDuplicate
        ? "duplicate"
        : exactKeywordConflicts.length || anchorVariationConflicts.length || potentialSemanticConflicts.length
        ? "conflict"
        : "blocked",
      activationEligible,
      manualReviewRequired: manualReviewRequired || validationStatus === "potential_semantic_conflict",
      isBlocked,
      exactKeywordConflicts,
      anchorVariationConflicts,
      potentialSemanticConflicts,
      conflictingPhrases: [...conflictingPhrasesSet],
      competingDestinations,
      preferredOwner: preferredOwnerSummary,
      blockingReason: blockingReasons.join(" · ") || null,
      recommendedAction: recommendedActions[0] || (activationEligible ? "Ready to activate" : "Review before activation"),
      warnings: blockingReasons,
      approved: activationEligible ? row.approved !== false : false,
    };
  });

  const counts = {
    totalCandidates: validated.length,
    total: validated.length,
    readyToActivate: validated.filter((r) => r.activationEligible).length,
    valid: validated.filter((r) => r.activationEligible).length,
    exactKeywordConflicts: validated.filter((r) => r.exactKeywordConflicts.length > 0).length,
    anchorVariationConflicts: validated.filter((r) => r.anchorVariationConflicts.length > 0).length,
    potentialSemanticConflicts: validated.filter((r) => r.potentialSemanticConflicts.length > 0).length,
    canonicalConflicts: validated.filter((r) => r.validationStatus === "canonical_conflict").length,
    incorrectPrimaryIntent: validated.filter((r) => r.validationStatus === "incorrect_primary_intent").length,
    categoryMismatch: validated.filter((r) => r.validationStatus === "category_mismatch").length,
    manualReviewRequired: validated.filter((r) => r.manualReviewRequired).length,
    blocked: validated.filter((r) => r.isBlocked).length,
    duplicate: validated.filter((r) => r.validationStatus === "duplicate").length,
    conflict: validated.filter(
      (r) =>
        r.exactKeywordConflicts.length > 0 ||
        r.anchorVariationConflicts.length > 0 ||
        r.potentialSemanticConflicts.length > 0
    ).length,
  };

  return { candidates: validated, counts };
}
