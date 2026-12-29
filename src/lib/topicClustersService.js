import { createHash } from "node:crypto";
import { load } from "cheerio";
import { prisma } from "@/lib/prisma";
import { SITE_URL } from "@/lib/siteUrl";
import { getOrphanCacheStore, invalidateOrphanDirectoryCache } from "@/lib/internalLinkingCache";
import {
  canonicalTarget,
  extractPageScanSnapshot,
  findBestReverseMatchInSnapshot,
  normalizeInternalPath,
  phrasesForDestination,
  transformHtmlWithLink,
} from "@/lib/internalLinkingCore.mjs";
import {
  DEFAULT_SCORING_CONFIG,
  evaluateSuggestionRelevance,
  stripHtmlToText,
} from "@/lib/internalLinkingRelevance.mjs";
import {
  evaluateSuggestionRowsAuthoritative,
  getInternalLinkSettings,
  getScoringConfig,
} from "@/lib/internalLinkingService";
import { buildSitewideLinkDirectory, getPublicCrawlCache } from "@/lib/internalLinkingOrphans";
import {
  extractStaticSourceParagraphs,
  searchAlternativeSourcesForTarget,
} from "@/lib/internalLinkingAlternatives";
import {
  classifyPageMultiDimensional,
  DEFAULT_TOPIC_CATEGORIES,
  isEligiblePillarCandidate,
  slugifyCategoryId,
} from "@/lib/topicClustersCore.mjs";

export const TOPIC_CLUSTERS_SETTING_KEY = "internal_linking_topic_clusters_v1";

const cacheStore = getOrphanCacheStore();

function stripTrailingSlashes(p) {
  const s = String(p || "/").replace(/\/+$/, "").toLowerCase();
  return s || "/";
}

async function withDbRetry(fn) {
  try {
    return await fn();
  } catch (err) {
    const code = String(err?.code || "");
    const msg = String(err?.message || "");
    if (code === "P1001" || code === "P1017" || /Server has closed the connection|Can't reach database server/i.test(msg)) {
      await new Promise((r) => setTimeout(r, 300));
      return await fn();
    }
    throw err;
  }
}

function digest(value) {
  return createHash("sha256").update(value).digest("hex").slice(0, 48);
}

// Preferred canonical pillar routes per initial category when no admin pillar is manually locked yet
const PREFERRED_PILLAR_PATHS = {
  cataract: ["/cataract-service", "/cataract-surgery-in-moradabad"],
  retina: ["/vitreoretinal-service", "/best-retina-specialist-in-moradabad"],
  lasik: ["/cornea-refractive-service", "/laser-eye-surgery-in-moradabad"],
  cornea: ["/cornea-refractive-service", "/cornea-treatment-in-moradabad"],
  glaucoma: ["/glaucoma-service", "/glaucoma-treatment-in-moradabad"],
  contact_lens: ["/contact-lens-service", "/contact-lens-in-moradabad"],
  dry_eye: ["/dry-eyes-clinic", "/dry-eye-treatment-in-moradabad", "/dry-eye-clinic-in-moradabad"],
  myopia: ["/myopia-clinic", "/myopia-treatment-in-moradabad"],
  pediatric_eye_care: ["/pediatric-eye-service", "/pediatric-eye-care-in-moradabad"],
  squint: ["/orthoptics-service", "/squint-surgery-in-moradabad"],
  oculoplasty: ["/dcr-surgery-in-moradabad", "/pterygium-surgery-in-moradabad"],
  diagnostics: ["/comprehensive-eye-checkup-in-moradabad", "/oct-scan-in-moradabad"],
  general_eye_care: ["/overview", "/eye-care-centre-in-moradabad"],
  doctors: ["/doctor-team"],
  locations: ["/best-eye-hospital-in-moradabad", "/overview"],
  hospital_information: ["/overview", "/"],
  career: ["/comprehensive-internship-in-optometry"],
  patient_resources: ["/eye-donation", "/blog"],
};

function defaultStoreShape() {
  return {
    version: 1,
    categories: DEFAULT_TOPIC_CATEGORIES.map((c) => ({ ...c, subcategories: [...c.subcategories] })),
    pillarPages: {},
    pageAssignments: {},
    lastAutoClassifiedAt: null,
    updatedAt: new Date().toISOString(),
  };
}

export async function getTopicClustersStore(db = prisma) {
  const now = Date.now();
  if (cacheStore.topicClustersStoreCache && now < (cacheStore.topicClustersStoreExpiresAt || 0)) {
    return cacheStore.topicClustersStoreCache;
  }
  try {
    const row = await db.setting.findUnique({ where: { key: TOPIC_CLUSTERS_SETTING_KEY } });
    if (!row?.value) {
      const def = defaultStoreShape();
      cacheStore.topicClustersStoreCache = def;
      cacheStore.topicClustersStoreExpiresAt = now + 60 * 1000;
      return def;
    }
    const parsed = JSON.parse(row.value);
    const categories = Array.isArray(parsed?.categories) && parsed.categories.length
      ? parsed.categories
      : DEFAULT_TOPIC_CATEGORIES.map((c) => ({ ...c, subcategories: [...c.subcategories] }));

    const normalized = {
      version: 1,
      categories: categories.map((c) => ({
        id: String(c.id),
        name: String(c.name || c.id),
        description: String(c.description || ""),
        color: String(c.color || "#0f766e"),
        subcategories: [...new Set((Array.isArray(c.subcategories) ? c.subcategories : []).map(String).filter(Boolean))],
      })),
      pillarPages: parsed?.pillarPages && typeof parsed.pillarPages === "object" ? { ...parsed.pillarPages } : {},
      pageAssignments: parsed?.pageAssignments && typeof parsed.pageAssignments === "object" ? { ...parsed.pageAssignments } : {},
      lastAutoClassifiedAt: parsed?.lastAutoClassifiedAt || null,
      updatedAt: parsed?.updatedAt || new Date().toISOString(),
    };
    cacheStore.topicClustersStoreCache = normalized;
    cacheStore.topicClustersStoreExpiresAt = now + 60 * 1000;
    return normalized;
  } catch {
    return defaultStoreShape();
  }
}

async function saveTopicClustersStore(nextStore, db = prisma) {
  const payload = {
    ...nextStore,
    updatedAt: new Date().toISOString(),
  };
  await db.setting.upsert({
    where: { key: TOPIC_CLUSTERS_SETTING_KEY },
    update: { value: JSON.stringify(payload) },
    create: { key: TOPIC_CLUSTERS_SETTING_KEY, value: JSON.stringify(payload) },
  });
  cacheStore.topicClustersStoreCache = payload;
  cacheStore.topicClustersStoreExpiresAt = Date.now() + 60 * 1000;
  return payload;
}

/**
 * Extracts lightweight heading + intro snippet for DB SEO pages & Blogs to improve
 * multi-dimensional topic classification accuracy without storing large content blobs.
 */
async function loadPageContentSignals() {
  const [seoRows, blogRows] = await Promise.all([
    prisma.seoPage.findMany({
      select: { id: true, slug: true, heroSubtitle: true, metaDescription: true, sections: true },
    }),
    prisma.post.findMany({
      where: { type: "BLOG" },
      select: { id: true, slug: true, subtitle: true, excerpt: true, tags: true, fullContent: true, body: true },
    }),
  ]);

  const signalsByPath = new Map();

  for (const seo of seoRows) {
    const p = stripTrailingSlashes(`/${seo.slug}`);
    const headings = [];
    const snippets = [seo.heroSubtitle || "", seo.metaDescription || ""];
    for (const sec of Array.isArray(seo.sections) ? seo.sections.slice(0, 4) : []) {
      if (sec?.heading) headings.push(String(sec.heading));
      if (sec?.content && snippets.length < 4) snippets.push(stripHtmlToText(sec.content).slice(0, 220));
    }
    signalsByPath.set(p, {
      headingsText: headings.join(" "),
      bodySnippet: snippets.join(" ").slice(0, 500),
    });
  }

  for (const blog of blogRows) {
    const p = stripTrailingSlashes(`/blog/${blog.slug}`);
    const headings = [];
    const snippets = [blog.subtitle || "", blog.excerpt || ""];
    const tagsStr = Array.isArray(blog.tags) ? blog.tags.join(", ") : "";
    if (blog.fullContent?.introduction) snippets.push(stripHtmlToText(blog.fullContent.introduction).slice(0, 220));
    for (const sec of Array.isArray(blog.fullContent?.sections) ? blog.fullContent.sections.slice(0, 4) : []) {
      if (sec?.heading) headings.push(String(sec.heading));
    }
    signalsByPath.set(p, {
      headingsText: headings.join(" "),
      bodySnippet: `${tagsStr} ${snippets.join(" ")}`.slice(0, 500),
    });
  }

  return signalsByPath;
}

function pickDefaultPillarForCategory(categoryId, categoryPages, existingPillarPath, pageByPath) {
  if (existingPillarPath) {
    const normExisting = stripTrailingSlashes(existingPillarPath);
    const pg = pageByPath.get(normExisting);
    if (pg && isEligiblePillarCandidate(pg).eligible) {
      return normExisting;
    }
  }
  const preferred = PREFERRED_PILLAR_PATHS[categoryId] || [];
  for (const candPath of preferred) {
    const pg = pageByPath.get(stripTrailingSlashes(candPath));
    if (pg && isEligiblePillarCandidate(pg).eligible) {
      return pg.path;
    }
  }
  // Fallback: pick canonical service / SEO page inside cluster with highest inbound or shortest canonical slug
  const candidates = categoryPages
    .filter((p) => isEligiblePillarCandidate(p).eligible)
    .sort((a, b) => {
      const aSvc = a.pageType === "service" || a.pageType === "homepage" ? 2 : a.pageType === "seo_page" ? 1 : 0;
      const bSvc = b.pageType === "service" || b.pageType === "homepage" ? 2 : b.pageType === "seo_page" ? 1 : 0;
      if (bSvc !== aSvc) return bSvc - aSvc;
      if (b.inboundLinks !== a.inboundLinks) return b.inboundLinks - a.inboundLinks;
      return a.path.length - b.path.length;
    });
  return candidates[0]?.path || null;
}

/**
 * Resolves unified canonical pages + their persisted or auto-classified medical dimensions.
 * Guarantees each canonical page path is counted strictly ONCE (zero overlap double-counting).
 */
export async function buildClassifiedDirectory({ withContentSignals = false } = {}) {
  // Stage DB work in bounded steps instead of 14 parallel queries so remote/pooled Postgres connections don't drop (P1017)
  const dir = await withDbRetry(() => buildSitewideLinkDirectory());
  const [store, settings, scoringConfig] = await withDbRetry(() =>
    Promise.all([getTopicClustersStore(), getInternalLinkSettings(), getScoringConfig()])
  );
  const rawQueueRows = await withDbRetry(() =>
    prisma.internalLinkSuggestion.findMany({
      where: { status: { in: ["pending", "needs_review", "invalid", "stale", "rejected", "applied"] } },
      include: {
        sourcePage: { select: { id: true, slug: true, h1Title: true, keywords: true, status: true, noindex: true } },
        targetPage: { select: { id: true, slug: true, h1Title: true, keywords: true, status: true, noindex: true, canonicalUrl: true } },
        destination: {
          select: {
            id: true, path: true, slug: true, title: true, canonicalUrl: true, keywords: true,
            category: true, sourceType: true, seoPageId: true, isEligible: true, isPublished: true,
            isIndexable: true, validationStatus: true, httpStatus: true,
          },
        },
      },
    })
  );
  const signalsByPath = withContentSignals ? await withDbRetry(() => loadPageContentSignals()) : new Map();

  const { evaluatedRows } = await evaluateSuggestionRowsAuthoritative(rawQueueRows, { settings, scoringConfig });

  const oppStatsByPath = new Map();
  for (const entry of evaluatedRows) {
    const { row, authoritative } = entry;
    const targetPath = stripTrailingSlashes(
      row.destination?.path || (row.targetPage?.slug ? `/${row.targetPage.slug}` : "")
    );
    if (!targetPath) continue;
    if (!oppStatsByPath.has(targetPath)) {
      oppStatsByPath.set(targetPath, {
        valid: 0,
        manualReview: 0,
        blocked: 0,
        rejected: 0,
        applied: 0,
        rows: [],
      });
    }
    const b = oppStatsByPath.get(targetPath);
    if (row.status === "applied") b.applied += 1;
    else if (row.status === "rejected") b.rejected += 1;
    else if (authoritative?.canApprove && ["pending", "needs_review"].includes(row.status)) {
      if (authoritative.classification === "manual_review") b.manualReview += 1;
      else b.valid += 1;
    } else {
      b.blocked += 1;
    }
    b.rows.push(entry);
  }

  const categoryById = new Map(store.categories.map((c) => [c.id, c]));
  const classifiedPages = [];
  const pagesByCategoryId = new Map(store.categories.map((c) => [c.id, []]));
  const uncategorizedPages = [];

  for (const page of dir.entries) {
    const p = stripTrailingSlashes(page.path);
    const saved = store.pageAssignments[p];
    const sig = signalsByPath.get(p);

    let classification;
    if (saved && (saved.manualOverride || !withContentSignals)) {
      classification = { ...saved };
      if (classification.primaryCategory && !categoryById.has(classification.primaryCategory)) {
        classification.primaryCategory = null;
      }
      classification.secondaryCategories = (classification.secondaryCategories || []).filter(
        (id) => id !== classification.primaryCategory && categoryById.has(id)
      );
    } else {
      classification = classifyPageMultiDimensional(
        {
          ...page,
          headingsText: sig?.headingsText || "",
          bodySnippet: sig?.bodySnippet || "",
        },
        store.categories
      );
    }

    const oppStats = oppStatsByPath.get(p) || { valid: 0, manualReview: 0, blocked: 0, rejected: 0, applied: 0, rows: [] };
    const validOppsCount = oppStats.valid + oppStats.manualReview;
    const isContentGap = Boolean(page.isPublished && page.isEligible && page.inboundLinks === 0 && validOppsCount === 0);

    let recommendedAction = "Healthy internal linking";
    if (!page.isPublished) recommendedAction = "Publish page first";
    else if (!page.isIndexable || !page.isEligible) recommendedAction = `Fix eligibility (${page.validationStatus})`;
    else if (page.inboundLinks === 0 && validOppsCount > 0) recommendedAction = `Review & approve ${validOppsCount} opportunity(s)`;
    else if (page.inboundLinks === 0 && oppStats.blocked > 0) recommendedAction = `Find alternative sources (${oppStats.blocked} blocked)`;
    else if (page.inboundLinks === 0) recommendedAction = "Content gap — add internal link paragraph or blog";
    else if (page.inboundLinks <= dir.thresholds.lowIncomingMax) recommendedAction = "Low links — add supporting cluster links";

    const enriched = {
      ...page,
      primaryCategory: classification.primaryCategory || null,
      primaryCategoryName: classification.primaryCategory
        ? categoryById.get(classification.primaryCategory)?.name || classification.primaryCategory
        : "Uncategorized",
      secondaryCategories: classification.secondaryCategories || [],
      subcategory: classification.subcategory || null,
      medicalCondition: classification.medicalCondition || null,
      treatmentType: classification.treatmentType || null,
      diagnosticProcedure: classification.diagnosticProcedure || null,
      location: classification.location || null,
      searchIntent: classification.searchIntent || "informational",
      clusterRole: classification.clusterRole || "supporting",
      confidence: Number(classification.confidence ?? 0),
      confidenceLevel: classification.confidenceLevel || "uncertain",
      classificationReason: classification.classificationReason || "",
      manualOverride: Boolean(classification.manualOverride),
      validOpportunitiesCount: validOppsCount,
      blockedOpportunitiesCount: oppStats.blocked,
      rejectedOpportunitiesCount: oppStats.rejected,
      appliedOpportunitiesCount: oppStats.applied,
      isContentGap,
      recommendedAction,
      pillarPagePath: null,
      pillarPageTitle: null,
    };

    classifiedPages.push(enriched);
    if (enriched.primaryCategory && pagesByCategoryId.has(enriched.primaryCategory)) {
      pagesByCategoryId.get(enriched.primaryCategory).push(enriched);
    } else {
      uncategorizedPages.push(enriched);
    }
  }

  // Resolve pillar pages & update clusterRole for pillars + compute category-wise metrics
  const resolvedPillars = {};
  const categoryStats = [];

  for (const cat of store.categories) {
    const members = pagesByCategoryId.get(cat.id) || [];
    const pillarPath = pickDefaultPillarForCategory(cat.id, members, store.pillarPages[cat.id], dir.pageByPath);
    resolvedPillars[cat.id] = pillarPath;
    const pillarPage = pillarPath ? dir.pageByPath.get(pillarPath) : null;

    let totalPublished = 0;
    let totalEligible = 0;
    let confirmedOrphans = 0;
    let contextualOrphans = 0;
    let lowLinked = 0;
    let wellLinked = 0;
    let totalIncoming = 0;
    let totalOutgoing = 0;
    let availableOpps = 0;
    let blockedOpps = 0;
    let resolvedOrphans = 0;
    let contentGaps = 0;
    let linkedCount = 0;

    for (const m of members) {
      if (pillarPath && m.path === pillarPath) {
        m.clusterRole = "pillar";
      }
      m.pillarPagePath = pillarPath;
      m.pillarPageTitle = pillarPage?.title || null;

      if (m.isPublished) totalPublished += 1;
      if (m.isPublished && m.isEligible) {
        totalEligible += 1;
        totalIncoming += m.inboundLinks;
        if (m.outboundLinks !== null) totalOutgoing += m.outboundLinks;
        availableOpps += m.validOpportunitiesCount;
        blockedOpps += m.blockedOpportunitiesCount;

        if (m.inboundLinks === 0) {
          contextualOrphans += 1;
          if (m.orphanStatus?.code === "confirmed_orphan") confirmedOrphans += 1;
          if (m.isContentGap) contentGaps += 1;
        } else {
          linkedCount += 1;
          if (m.inboundLinks <= dir.thresholds.lowIncomingMax) lowLinked += 1;
          else if (m.inboundLinks > dir.thresholds.moderateIncomingMax) wellLinked += 1;
        }
        if (m.isResolvedOrphan) resolvedOrphans += 1;
      }
    }

    const completionPercent = totalEligible > 0 ? Number(((linkedCount / totalEligible) * 100).toFixed(1)) : 100;

    categoryStats.push({
      id: cat.id,
      name: cat.name,
      description: cat.description,
      color: cat.color,
      subcategories: cat.subcategories,
      pillarPagePath: pillarPath,
      pillarPageTitle: pillarPage?.title || null,
      pillarPageInbound: pillarPage?.inboundLinks ?? 0,
      totalPublishedPages: totalPublished,
      totalEligiblePages: totalEligible,
      confirmedOrphanPages: confirmedOrphans,
      contextualOrphanPages: contextualOrphans,
      lowLinkedPages: lowLinked,
      wellLinkedPages: wellLinked,
      totalIncomingLinks: totalIncoming,
      totalOutgoingLinks: totalOutgoing,
      availableOpportunities: availableOpps,
      blockedOpportunities: blockedOpps,
      resolvedOrphanPages: resolvedOrphans,
      contentGaps,
      completionPercent,
      roleBreakdown: {
        pillar: members.filter((m) => m.clusterRole === "pillar").length,
        supporting: members.filter((m) => m.clusterRole === "supporting").length,
        blog: members.filter((m) => m.pageType === "blog").length,
        doctor: members.filter((m) => m.clusterRole === "doctor").length,
        location: members.filter((m) => m.clusterRole === "location").length,
      },
    });
  }

  return {
    dir,
    store,
    settings,
    scoringConfig,
    classifiedPages,
    uncategorizedPages,
    pagesByCategoryId,
    categoryStats,
    resolvedPillars,
    oppStatsByPath,
    evaluatedSuggestionRows: evaluatedRows,
  };
}

/**
 * Persists auto-classified assignments for all eligible pages while strictly preserving
 * any administrator manualOverride = true locks.
 */
export async function runAutomaticTopicClassification({ overwriteManual = false } = {}) {
  const { dir, store, classifiedPages, resolvedPillars } = await buildClassifiedDirectory({ withContentSignals: true });
  const nextAssignments = { ...store.pageAssignments };
  let updatedCount = 0;
  let preservedManualCount = 0;

  for (const page of classifiedPages) {
    const p = stripTrailingSlashes(page.path);
    const prev = store.pageAssignments[p];
    if (prev?.manualOverride && !overwriteManual) {
      preservedManualCount += 1;
      continue;
    }
    const fresh = classifyPageMultiDimensional(page, store.categories);
    nextAssignments[p] = {
      ...fresh,
      manualOverride: false,
      updatedAt: new Date().toISOString(),
    };
    updatedCount += 1;
  }

  const nextPillars = { ...store.pillarPages };
  for (const [catId, pPath] of Object.entries(resolvedPillars)) {
    if (!nextPillars[catId] && pPath) nextPillars[catId] = pPath;
  }

  await saveTopicClustersStore({
    ...store,
    pillarPages: nextPillars,
    pageAssignments: nextAssignments,
    lastAutoClassifiedAt: new Date().toISOString(),
  });

  const refreshed = await buildClassifiedDirectory({ withContentSignals: false });
  return {
    totalClassifiedPages: refreshed.classifiedPages.length,
    updatedCount,
    preservedManualCount,
    uncategorizedCount: refreshed.uncategorizedPages.length,
    categoryStats: refreshed.categoryStats,
  };
}

/**
 * Diagnoses exact root causes of:
 * 1) Coverage count discrepancy (Total Published vs Eligible Scanned vs Failed/Skipped Crawl & Aliases)
 * 2) Zero new actionable opportunities on editable SEO pages (per-category breakdown)
 */
export async function buildClusterAndCoverageDiagnostics(classifiedCtx) {
  const ctx = classifiedCtx || (await buildClassifiedDirectory({ withContentSignals: false }));
  const { dir, settings, classifiedPages, oppStatsByPath } = ctx;
  const maxLinksPerPage = Math.max(1, Number(settings?.maxLinksPerPage ?? 5));

  const [crawlCache, seoSources, ruleCountByDest] = await Promise.all([
    getPublicCrawlCache(),
    prisma.seoPage.findMany({
      where: { status: "published", noindex: false },
      select: { id: true, slug: true, h1Title: true, sections: true, faqs: true },
    }),
    prisma.internalLinkRule.groupBy({
      by: ["destinationId"],
      where: { active: true, destinationId: { not: null } },
      _count: { id: true },
    }),
  ]);

  const ruleCountMap = new Map(ruleCountByDest.map((r) => [r.destinationId, r._count?.id ?? 0]));
  const crawlRecords = Object.values(crawlCache?.crawledPages || {});
  const failedCrawls = crawlRecords
    .filter((r) => r && r.status === "failed")
    .map((r) => ({ path: r.path, httpStatus: r.httpStatus ?? null, reason: r.reason || "Failed fetch", crawledAt: r.crawledAt }));
  const skippedCrawls = crawlRecords
    .filter((r) => r && r.status === "skipped")
    .map((r) => ({ path: r.path, httpStatus: r.httpStatus ?? null, reason: r.reason || "Skipped" }));

  const ineligiblePublishedPages = dir.entries
    .filter((e) => e.isPublished && !e.isEligible)
    .map((e) => ({
      path: e.path,
      title: e.title,
      isIndexable: e.isIndexable,
      validationStatus: e.validationStatus,
      httpStatus: e.httpStatus,
      conflictWarning: e.conflictWarning,
    }));

  const unscannedEligiblePages = dir.entries
    .filter((e) => e.isPublished && e.isEligible && !e.sourceWasScanned)
    .map((e) => ({
      path: e.path,
      title: e.title,
      pageType: e.pageType,
      crawlStatus: e.crawlStatus,
      crawlReason: e.crawlReason,
    }));

  const aliasOverlaps = dir.entries
    .filter((e) => e.conflictWarning && /alias|duplicate title/i.test(e.conflictWarning))
    .slice(0, 40)
    .map((e) => ({ path: e.path, title: e.title, conflict: e.conflictWarning }));

  const editableSeoBreakdown = seoSources.map((src) => {
    const snap = extractPageScanSnapshot(src, SITE_URL);
    return {
      id: src.id,
      slug: src.slug,
      h1Title: src.h1Title,
      currentLinks: snap.currentInternalCount,
      maxLinksPerPage,
      overLimit: snap.currentInternalCount >= maxLinksPerPage,
    };
  });

  // Per-category rejection & zero-opportunity diagnostics
  const categoryDiagnostics = [];
  for (const cat of ctx.store.categories) {
    const members = ctx.pagesByCategoryId.get(cat.id) || [];
    let linkLimitReached = 0;
    let alreadyLinked = 0;
    let rejectedDuplicates = 0;
    let missingKeywordMappings = 0;
    let insufficientRelevance = 0;
    let missingSourceParagraphs = 0;
    let validOpportunities = 0;
    let editableSeoSourcesInCat = 0;
    let editableSeoOverLimitInCat = 0;

    for (const m of members) {
      if (m.seoPageId) {
        const srcMeta = editableSeoBreakdown.find((s) => s.id === m.seoPageId);
        if (srcMeta) {
          editableSeoSourcesInCat += 1;
          if (srcMeta.overLimit) editableSeoOverLimitInCat += 1;
        }
      }
      if (!m.isPublished || !m.isEligible) continue;

      const opp = oppStatsByPath.get(m.path);
      validOpportunities += (opp?.valid || 0) + (opp?.manualReview || 0);
      rejectedDuplicates += opp?.rejected || 0;

      for (const entry of opp?.rows || []) {
        const reason = String(entry.authoritative?.blockingReason || entry.authoritative?.rejectionReason || "").toLowerCase();
        if (entry.row.status === "rejected" || entry.row.status === "applied" || entry.authoritative?.canApprove) continue;
        if (/maximum internal links/.test(reason)) linkLimitReached += 1;
        else if (/already linked|double-linked/.test(reason)) alreadyLinked += 1;
        else if (/mismatch|generic|below minimum|specialized|insufficient contextual/.test(reason)) insufficientRelevance += 1;
        else missingSourceParagraphs += 1;
      }

      const activeRulesForDest = m.destinationId ? (ruleCountMap.get(m.destinationId) || 0) : 0;
      if (m.inboundLinks === 0 && activeRulesForDest === 0) missingKeywordMappings += 1;
      if (m.inboundLinks === 0 && (!opp || (opp.valid + opp.manualReview + opp.blocked) === 0)) {
        missingSourceParagraphs += 1;
      }
    }

    categoryDiagnostics.push({
      categoryId: cat.id,
      categoryName: cat.name,
      totalMembers: members.length,
      validOpportunities,
      editableSeoSourcesInCat,
      editableSeoOverLimitInCat,
      reasons: {
        linkLimitReached,
        alreadyLinked,
        rejectedDuplicates,
        missingKeywordMappings,
        insufficientRelevance,
        missingSourceParagraphs,
      },
    });
  }

  return {
    coverageDiscrepancy: {
      totalPublishedPages: dir.stats.totalPublishedPages,
      totalEligiblePublished: dir.scanCoverage.totalEligiblePublished,
      totalScannedPublished: dir.scanCoverage.totalScannedPublished,
      differencePublishedVsScanned: Math.max(0, dir.stats.totalPublishedPages - dir.scanCoverage.totalScannedPublished),
      seoPagesScanned: dir.scanCoverage.seoPagesScanned,
      seoPagesTotal: dir.scanCoverage.seoPagesTotal,
      blogsScanned: dir.scanCoverage.blogsScanned,
      staticPagesScanned: dir.scanCoverage.staticPagesScanned,
      crawledPublicPages: dir.scanCoverage.crawledPublicPages,
      crawlFailedPages: dir.scanCoverage.crawlFailedPages,
      crawlSkippedPages: dir.scanCoverage.crawlSkippedPages,
      ineligiblePublishedPages,
      unscannedEligiblePages,
      failedCrawls,
      skippedCrawls,
      aliasOverlapsCount: aliasOverlaps.length,
      aliasOverlaps: aliasOverlaps.slice(0, 15),
    },
    editableSeoOverview: {
      totalEditableSeoSources: editableSeoBreakdown.length,
      sourcesAtLinkLimit: editableSeoBreakdown.filter((s) => s.overLimit).length,
      sourcesWithCapacity: editableSeoBreakdown.filter((s) => !s.overLimit).length,
      sources: editableSeoBreakdown,
    },
    categoryDiagnostics,
  };
}

/**
 * Queries the full Topic Clusters workspace with server-side filters & pagination.
 */
export async function queryTopicClusters({
  categoryId = "all",
  subcategory = "all",
  pageType = "all",
  orphanStatus = "all",
  searchIntent = "all",
  role = "all",
  search = "",
  page = 1,
  pageSize = 25,
  exportAll = false,
  includeDiagnostics = false,
} = {}) {
  const ctx = await buildClassifiedDirectory({ withContentSignals: false });
  const q = String(search || "").trim().toLowerCase();

  const filtered = ctx.classifiedPages.filter((item) => {
    if (categoryId === "uncategorized") {
      if (item.primaryCategory !== null) return false;
    } else if (categoryId !== "all") {
      const matchesPrimary = item.primaryCategory === categoryId;
      const matchesSec = Array.isArray(item.secondaryCategories) && item.secondaryCategories.includes(categoryId);
      if (!matchesPrimary && !matchesSec) return false;
    }
    if (subcategory !== "all" && item.subcategory !== subcategory) return false;
    if (pageType !== "all" && item.pageType !== pageType) return false;
    if (searchIntent !== "all" && item.searchIntent !== searchIntent) return false;
    if (role !== "all" && item.clusterRole !== role) return false;
    if (orphanStatus === "orphan" && item.inboundLinks !== 0) return false;
    if (orphanStatus === "low" && (item.inboundLinks < 1 || item.inboundLinks > ctx.dir.thresholds.lowIncomingMax)) return false;
    if (orphanStatus === "well" && item.inboundLinks <= ctx.dir.thresholds.moderateIncomingMax) return false;
    if (orphanStatus === "content_gap" && !item.isContentGap) return false;
    if (orphanStatus === "resolved" && !item.isResolvedOrphan) return false;

    if (q) {
      const hay = `${item.title} ${item.path} ${item.primaryCategoryName} ${item.subcategory || ""} ${item.keywords || ""} ${item.medicalCondition || ""} ${item.location || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const total = filtered.length;
  const maxAllowedPageSize = exportAll ? 5000 : 100;
  const safePageSize = exportAll ? Math.max(1, total) : Math.min(maxAllowedPageSize, Math.max(1, Number(pageSize) || 25));
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.min(totalPages, Math.max(1, Number(page) || 1));
  const rows = exportAll ? filtered : filtered.slice((safePage - 1) * safePageSize, safePage * safePageSize);

  const diagnostics = includeDiagnostics ? await buildClusterAndCoverageDiagnostics(ctx) : null;

  return {
    lastAutoClassifiedAt: ctx.store.lastAutoClassifiedAt,
    categories: ctx.categoryStats,
    uncategorizedCount: ctx.uncategorizedPages.length,
    totalUniqueCanonicalPages: ctx.classifiedPages.length,
    pages: rows,
    pagination: { page: safePage, pageSize: safePageSize, total, totalPages },
    ...(diagnostics ? { diagnostics } : {}),
  };
}

export async function createTopicCategory({ name, description = "", color = "#0f766e", subcategories = [] }) {
  const cleanName = String(name || "").trim().slice(0, 60);
  if (cleanName.length < 2) throw new Error("Category name must be at least 2 characters.");
  const id = slugifyCategoryId(cleanName);
  if (!id || id === "all" || id === "uncategorized") throw new Error("Choose a different category name.");

  const store = await getTopicClustersStore();
  if (store.categories.some((c) => c.id === id || c.name.toLowerCase() === cleanName.toLowerCase())) {
    throw new Error(`Category "${cleanName}" already exists.`);
  }

  const nextCategories = [
    ...store.categories,
    {
      id,
      name: cleanName,
      description: String(description || "").trim().slice(0, 300),
      color: /^#[0-9a-f]{6}$/i.test(color) ? color : "#0f766e",
      subcategories: [...new Set((Array.isArray(subcategories) ? subcategories : []).map((s) => String(s || "").trim()).filter(Boolean))],
    },
  ];
  await saveTopicClustersStore({ ...store, categories: nextCategories });
  invalidateOrphanDirectoryCache();
  return { id, name: cleanName };
}

export async function updateTopicCategory({ id, name, description, color, subcategories }) {
  const store = await getTopicClustersStore();
  const idx = store.categories.findIndex((c) => c.id === id);
  if (idx < 0) throw new Error("Category not found.");

  const cleanName = name !== undefined ? String(name || "").trim().slice(0, 60) : store.categories[idx].name;
  if (cleanName.length < 2) throw new Error("Category name must be at least 2 characters.");

  const nextCategories = store.categories.map((c, i) =>
    i === idx
      ? {
          ...c,
          name: cleanName,
          description: description !== undefined ? String(description || "").trim().slice(0, 300) : c.description,
          color: color && /^#[0-9a-f]{6}$/i.test(color) ? color : c.color,
          subcategories: Array.isArray(subcategories)
            ? [...new Set(subcategories.map((s) => String(s || "").trim()).filter(Boolean))]
            : c.subcategories,
        }
      : c
  );

  await saveTopicClustersStore({ ...store, categories: nextCategories });
  invalidateOrphanDirectoryCache();
  return nextCategories[idx];
}

export async function createTopicSubcategory({ categoryId, subcategoryName }) {
  const store = await getTopicClustersStore();
  const cat = store.categories.find((c) => c.id === categoryId);
  if (!cat) throw new Error("Target category not found.");
  const sub = String(subcategoryName || "").trim().slice(0, 80);
  if (sub.length < 2) throw new Error("Subcategory name must be at least 2 characters.");
  if (cat.subcategories.some((s) => s.toLowerCase() === sub.toLowerCase())) {
    throw new Error(`Subcategory "${sub}" already exists in ${cat.name}.`);
  }
  const nextCategories = store.categories.map((c) =>
    c.id === categoryId ? { ...c, subcategories: [...c.subcategories, sub] } : c
  );
  await saveTopicClustersStore({ ...store, categories: nextCategories });
  return { categoryId, subcategory: sub };
}

export async function mergeTopicCategories({ sourceCategoryId, targetCategoryId }) {
  if (!sourceCategoryId || !targetCategoryId || sourceCategoryId === targetCategoryId) {
    throw new Error("Choose two distinct categories to merge.");
  }
  const store = await getTopicClustersStore();
  const sourceCat = store.categories.find((c) => c.id === sourceCategoryId);
  const targetCat = store.categories.find((c) => c.id === targetCategoryId);
  if (!sourceCat || !targetCat) throw new Error("Source or target category not found.");

  // Materialize current classifications first so auto-classified members of sourceCat also migrate cleanly
  const ctx = await buildClassifiedDirectory({ withContentSignals: false });
  const nextAssignments = { ...store.pageAssignments };
  let migratedCount = 0;

  for (const page of ctx.classifiedPages) {
    const p = stripTrailingSlashes(page.path);
    const hasSourcePrimary = page.primaryCategory === sourceCategoryId;
    const hasSourceSecondary = (page.secondaryCategories || []).includes(sourceCategoryId);
    if (!hasSourcePrimary && !hasSourceSecondary) continue;

    const prev = nextAssignments[p] || {
      primaryCategory: page.primaryCategory,
      secondaryCategories: page.secondaryCategories,
      subcategory: page.subcategory,
      medicalCondition: page.medicalCondition,
      treatmentType: page.treatmentType,
      diagnosticProcedure: page.diagnosticProcedure,
      location: page.location,
      searchIntent: page.searchIntent,
      clusterRole: page.clusterRole,
      confidence: page.confidence,
      confidenceLevel: page.confidenceLevel,
      classificationReason: page.classificationReason,
      manualOverride: page.manualOverride,
    };
    const nextSec = [...new Set((prev.secondaryCategories || []).filter((id) => id !== sourceCategoryId))];
    nextAssignments[p] = {
      ...prev,
      primaryCategory: hasSourcePrimary ? targetCategoryId : prev.primaryCategory,
      secondaryCategories: nextSec.filter((id) => id !== (hasSourcePrimary ? targetCategoryId : prev.primaryCategory)),
      updatedAt: new Date().toISOString(),
    };
    migratedCount += 1;
  }

  const mergedSubs = [...new Set([...targetCat.subcategories, ...sourceCat.subcategories])];
  const nextCategories = store.categories
    .filter((c) => c.id !== sourceCategoryId)
    .map((c) => (c.id === targetCategoryId ? { ...c, subcategories: mergedSubs } : c));

  const nextPillars = { ...store.pillarPages };
  delete nextPillars[sourceCategoryId];

  await saveTopicClustersStore({
    ...store,
    categories: nextCategories,
    pillarPages: nextPillars,
    pageAssignments: nextAssignments,
  });
  invalidateOrphanDirectoryCache();
  return { mergedFrom: sourceCat.name, mergedInto: targetCat.name, migratedCount };
}

export async function assignPagesToTopicCategory({
  pagePaths = [],
  primaryCategory,
  secondaryCategories,
  subcategory,
  medicalCondition,
  treatmentType,
  diagnosticProcedure,
  location,
  clusterRole,
  searchIntent,
}) {
  const paths = [...new Set((Array.isArray(pagePaths) ? pagePaths : []).map((p) => stripTrailingSlashes(p)).filter(Boolean))];
  if (!paths.length) throw new Error("Select at least one page to assign.");

  const { dir, store } = await buildClassifiedDirectory({ withContentSignals: false });
  const validCatIds = new Set(store.categories.map((c) => c.id));
  const resolvedPrimary = primaryCategory === "" || primaryCategory === "uncategorized" || primaryCategory === null
    ? null
    : validCatIds.has(primaryCategory)
    ? primaryCategory
    : undefined;
  if (resolvedPrimary === undefined) throw new Error("Invalid target primary category.");

  const nextAssignments = { ...store.pageAssignments };
  for (const p of paths) {
    const pageObj = dir.pageByPath.get(p);
    if (!pageObj) continue;
    const base = store.pageAssignments[p] || classifyPageMultiDimensional(pageObj, store.categories);
    const nextPrimary = resolvedPrimary;
    const nextSecondary = Array.isArray(secondaryCategories)
      ? [...new Set(secondaryCategories.filter((id) => validCatIds.has(id) && id !== nextPrimary))]
      : (base.secondaryCategories || []).filter((id) => id !== nextPrimary && validCatIds.has(id));

    nextAssignments[p] = {
      ...base,
      primaryCategory: nextPrimary,
      secondaryCategories: nextSecondary,
      subcategory: subcategory !== undefined ? (subcategory || null) : base.subcategory,
      medicalCondition: medicalCondition !== undefined ? (medicalCondition || null) : base.medicalCondition,
      treatmentType: treatmentType !== undefined ? (treatmentType || null) : base.treatmentType,
      diagnosticProcedure: diagnosticProcedure !== undefined ? (diagnosticProcedure || null) : base.diagnosticProcedure,
      location: location !== undefined ? (location || null) : base.location,
      clusterRole: clusterRole !== undefined ? (clusterRole || "supporting") : base.clusterRole,
      searchIntent: searchIntent !== undefined ? (searchIntent || base.searchIntent) : base.searchIntent,
      confidence: 100,
      confidenceLevel: "high",
      classificationReason: "Manually verified & locked by administrator.",
      manualOverride: true,
      updatedAt: new Date().toISOString(),
    };
  }

  await saveTopicClustersStore({ ...store, pageAssignments: nextAssignments });
  invalidateOrphanDirectoryCache();
  return { updatedCount: paths.length };
}

export async function setCategoryPillarPage({ categoryId, pagePath }) {
  const store = await getTopicClustersStore();
  if (!store.categories.some((c) => c.id === categoryId)) {
    throw new Error("Category not found.");
  }
  const cleanPath = stripTrailingSlashes(pagePath);
  const dir = await buildSitewideLinkDirectory();
  const page = dir.pageByPath.get(cleanPath);
  const eligibility = isEligiblePillarCandidate(page);
  if (!eligibility.eligible) {
    throw new Error(eligibility.reason);
  }

  const nextPillars = { ...store.pillarPages, [categoryId]: cleanPath };
  const prevAssign = store.pageAssignments[cleanPath] || classifyPageMultiDimensional(page, store.categories);
  const nextAssignments = {
    ...store.pageAssignments,
    [cleanPath]: {
      ...prevAssign,
      primaryCategory: categoryId,
      secondaryCategories: (prevAssign.secondaryCategories || []).filter((id) => id !== categoryId),
      clusterRole: "pillar",
      confidence: 100,
      confidenceLevel: "high",
      classificationReason: "Selected as authoritative Pillar Page by administrator.",
      manualOverride: true,
      updatedAt: new Date().toISOString(),
    },
  };

  await saveTopicClustersStore({ ...store, pillarPages: nextPillars, pageAssignments: nextAssignments });
  invalidateOrphanDirectoryCache();
  return { categoryId, pillarPagePath: cleanPath, pillarTitle: page.title };
}

/**
 * Category-scoped contextual opportunity finder (controlled batch support for All Categories).
 * Strictly prioritizes same-category source paragraphs before validated cross-category paragraphs,
 * respects maxLinksPerPage, rejected history, and canonical/relevance rules.
 */
export async function findCategorySources({ categoryId = null, allCategories = false, offset = 0, batchSize = 2 } = {}) {
  const ctx = await buildClassifiedDirectory({ withContentSignals: false });
  const targetCategories = allCategories
    ? ctx.store.categories.slice(offset, offset + Math.min(4, Math.max(1, Number(batchSize) || 2)))
    : ctx.store.categories.filter((c) => c.id === categoryId);

  if (!targetCategories.length) {
    return {
      processedCategories: 0,
      totalCategories: ctx.store.categories.length,
      nextOffset: offset,
      done: true,
      results: [],
    };
  }

  const maxLinksPerPage = Math.max(1, Number(ctx.settings?.maxLinksPerPage ?? 5));
  const minThreshold = Math.max(ctx.scoringConfig.reviewMin ?? 80, Math.round(Number(ctx.settings?.relevanceThreshold ?? 0.8) * 100));
  const effScoring = { ...ctx.scoringConfig, reviewMin: minThreshold };

  const [seoSources, blogSources, activeRules, existingSugs] = await Promise.all([
    prisma.seoPage.findMany({
      where: { status: "published", noindex: false },
      select: { id: true, slug: true, status: true, noindex: true, h1Title: true, keywords: true, canonicalUrl: true, sections: true, faqs: true },
    }),
    prisma.post.findMany({
      where: { type: "BLOG", published: true },
      select: { id: true, slug: true, title: true, category: true, tags: true, body: true, fullContent: true, faqs: true },
    }),
    prisma.internalLinkRule.findMany({ where: { active: true } }),
    prisma.internalLinkSuggestion.findMany({
      select: { id: true, dedupeKey: true, sourcePageId: true, destinationId: true, targetPageId: true, matchedPhrase: true, status: true },
    }),
  ]);

  const staticSources = extractStaticSourceParagraphs();
  const seoByPath = new Map();
  const allSources = [];

  for (const src of seoSources) {
    if (!canonicalTarget(src, SITE_URL)) continue;
    const snap = extractPageScanSnapshot(src, SITE_URL);
    const p = stripTrailingSlashes(`/${src.slug}`);
    const pageMeta = ctx.classifiedPages.find((cp) => cp.path === p);
    const item = {
      sourceKey: `seo:${src.id}`,
      sourceMode: "editable_db_seo",
      sourceLabel: "Editable DB SEO Page",
      editable: true,
      seoPageId: src.id,
      page: src,
      path: p,
      slug: src.slug,
      title: src.h1Title,
      canonicalUrl: src.canonicalUrl,
      primaryCategory: pageMeta?.primaryCategory || null,
      existingInternalPaths: snap.existingInternalPaths,
      currentInternalCount: snap.currentInternalCount,
      overLinkLimit: snap.currentInternalCount >= maxLinksPerPage,
      blockSnapshots: snap.blockSnapshots,
      blocks: snap.blockSnapshots.map((b) => ({
        location: b.location,
        locationKey: b.locationKey,
        sectionHeading: b.sectionHeading,
        paragraphText: b.paragraphText,
        rawHtml: b.rawHtml || null,
      })),
    };
    seoByPath.set(p, item);
    allSources.push(item);
  }

  for (const blog of blogSources) {
    const p = stripTrailingSlashes(`/blog/${blog.slug}`);
    const pageMeta = ctx.classifiedPages.find((cp) => cp.path === p);
    const blocks = [];
    const existingInternalPaths = new Set();
    let count = 0;
    const rawHtmlList = [];
    if (blog.fullContent?.introduction) rawHtmlList.push({ sec: "Introduction", html: blog.fullContent.introduction });
    for (const sec of Array.isArray(blog.fullContent?.sections) ? blog.fullContent.sections : []) {
      for (const blk of Array.isArray(sec?.content) ? sec.content : []) {
        if (blk?.type === "bullets" && Array.isArray(blk.items)) {
          for (const it of blk.items) rawHtmlList.push({ sec: sec.heading || "Section", html: it });
        } else if (blk?.text) rawHtmlList.push({ sec: sec.heading || "Section", html: blk.text });
      }
    }
    if (!rawHtmlList.length && blog.body) rawHtmlList.push({ sec: "Body", html: blog.body });

    rawHtmlList.forEach((b, i) => {
      const $ = load(String(b.html || ""), null, false);
      $("a").each((_, el) => {
        const np = normalizeInternalPath(String($(el).attr("href") || ""), SITE_URL);
        if (np) {
          existingInternalPaths.add(stripTrailingSlashes(np));
          count += 1;
        }
      });
      const txt = stripHtmlToText(b.html);
      if (txt.length >= 35) {
        blocks.push({ location: { kind: "blog", i }, locationKey: `blog:${blog.id}:${i}`, sectionHeading: b.sec, paragraphText: txt, rawHtml: b.html });
      }
    });
    if (blocks.length) {
      allSources.push({
        sourceKey: `blog:${blog.id}`,
        sourceMode: "db_blog",
        sourceLabel: "Published Blog (Blog Admin)",
        editable: false,
        postId: blog.id,
        page: { id: blog.id, slug: `blog/${blog.slug}`, h1Title: blog.title, category: "blog", sourceType: "blog" },
        path: p,
        slug: `blog/${blog.slug}`,
        title: blog.title,
        canonicalUrl: `${SITE_URL}${p}`,
        primaryCategory: pageMeta?.primaryCategory || null,
        existingInternalPaths,
        currentInternalCount: count,
        overLinkLimit: count >= maxLinksPerPage,
        blocks,
      });
    }
  }

  for (const st of staticSources) {
    const pageMeta = ctx.classifiedPages.find((cp) => cp.path === st.path);
    allSources.push({
      ...st,
      page: { slug: st.slug, path: st.path, h1Title: st.title, category: st.category, sourceType: "static_page" },
      primaryCategory: pageMeta?.primaryCategory || null,
      overLinkLimit: st.currentInternalCount >= maxLinksPerPage,
    });
  }

  const categoryResults = [];
  const sourceUsageCounts = new Map();

  for (const cat of targetCategories) {
    const members = ctx.pagesByCategoryId.get(cat.id) || [];
    const orphanTargets = members
      .filter((m) => m.isPublished && m.isEligible && m.inboundLinks === 0)
      .slice(0, 12);

    // Prioritize same-category sources before cross-category sources
    const sortedSources = [...allSources].sort((a, b) => {
      const aSame = a.primaryCategory === cat.id ? 1 : 0;
      const bSame = b.primaryCategory === cat.id ? 1 : 0;
      return bSame - aSame;
    });

    const destinationReports = [];
    for (const target of orphanTargets) {
      const rulesForDest = activeRules.filter(
        (r) => (target.destinationId && r.destinationId === target.destinationId) || (target.seoPageId && r.targetPageId === target.seoPageId)
      );
      const sugsForDest = existingSugs.filter(
        (s) => (target.destinationId && s.destinationId === target.destinationId) || (target.seoPageId && s.targetPageId === target.seoPageId)
      );

      const found = searchAlternativeSourcesForTarget({
        destination: {
          id: target.destinationId,
          seoPageId: target.seoPageId,
          title: target.title,
          slug: target.slug,
          path: target.path,
          canonicalUrl: target.canonicalUrl,
          keywords: target.keywords,
          category: target.pageType,
          sourceType: target.sourceType,
        },
        rules: rulesForDest,
        allSources: sortedSources,
        existingSuggestionsForDest: sugsForDest,
        sourceUsageCounts,
        settings: ctx.settings,
        scoringConfig: effScoring,
        maxResults: 4,
      });

      destinationReports.push({
        destination: found.destination,
        alternatives: found.alternatives,
        noSuitableSource: found.noSuitableSource,
        contentOpportunity: found.contentOpportunity,
      });
    }

    categoryResults.push({
      categoryId: cat.id,
      categoryName: cat.name,
      orphanChecked: orphanTargets.length,
      withSourcesCount: destinationReports.filter((d) => !d.noSuitableSource).length,
      contentGapCount: destinationReports.filter((d) => d.noSuitableSource).length,
      destinations: destinationReports,
    });
  }

  const nextOffset = allCategories ? offset + targetCategories.length : ctx.store.categories.length;
  return {
    processedCategories: targetCategories.length,
    totalCategories: ctx.store.categories.length,
    nextOffset,
    done: !allCategories || nextOffset >= ctx.store.categories.length,
    results: categoryResults,
  };
}

/**
 * Interactive Visual Topic Cluster Map data for a selected category (pillar + supporting + blogs + doctors + locations + orphans + links).
 */
export async function getTopicClusterMapData({ categoryId = "cataract", statusFilter = "all" } = {}) {
  const ctx = await buildClassifiedDirectory({ withContentSignals: false });
  const cat = ctx.store.categories.find((c) => c.id === categoryId) || ctx.store.categories[0];
  if (!cat) return { category: null, nodes: [], edges: [], summary: {} };

  const rawMembers = (ctx.pagesByCategoryId.get(cat.id) || []).filter((m) => {
    if (statusFilter === "orphan") return m.isPublished && m.isEligible && m.inboundLinks === 0;
    if (statusFilter === "linked") return m.isPublished && m.isEligible && m.inboundLinks > 0;
    if (statusFilter === "draft") return !m.isPublished;
    return m.isPublished;
  });

  // Also include related doctors & locations referencing this category in secondaryCategories cleanly
  const secondaryRelated = ctx.classifiedPages.filter(
    (p) =>
      p.isPublished &&
      p.primaryCategory !== cat.id &&
      (p.secondaryCategories || []).includes(cat.id)
  );

  // Limit graph size cleanly for smooth SVG rendering (pillar first, then supporting, blogs, doctors, locations, orphans)
  const combined = [];
  const seenPath = new Set();
  for (const item of [...rawMembers, ...secondaryRelated]) {
    if (seenPath.has(item.path)) continue;
    seenPath.add(item.path);
    combined.push(item);
  }
  combined.sort((a, b) => {
    if (a.clusterRole === "pillar") return -1;
    if (b.clusterRole === "pillar") return 1;
    if (b.inboundLinks !== a.inboundLinks) return b.inboundLinks - a.inboundLinks;
    return Number(b.validOpportunitiesCount > 0) - Number(a.validOpportunitiesCount > 0);
  });

  const capped = combined.slice(0, 48);
  const nodePaths = new Set(capped.map((n) => n.path));

  const nodes = capped.map((m) => ({
    id: m.path,
    key: m.key,
    title: m.title,
    path: m.path,
    pageType: m.pageType,
    clusterRole: m.clusterRole,
    subcategory: m.subcategory,
    inboundLinks: m.inboundLinks,
    outboundLinks: m.outboundLinks ?? 0,
    isOrphan: m.isPublished && m.isEligible && m.inboundLinks === 0,
    isSecondaryMember: m.primaryCategory !== cat.id,
    availableOpportunities: m.validOpportunitiesCount,
    blockedOpportunities: m.blockedOpportunitiesCount,
    location: m.location,
  }));

  const edges = [];
  const seenEdgeKeys = new Set();
  for (const m of capped) {
    for (const out of ctx.dir.contextualOutByPath.get(m.path) || []) {
      const tp = stripTrailingSlashes(out.targetPath);
      if (nodePaths.has(tp) && tp !== m.path) {
        const key = `ctx:${m.path}->${tp}`;
        if (!seenEdgeKeys.has(key)) {
          seenEdgeKeys.add(key);
          edges.push({ id: key, source: m.path, target: tp, type: "existing", anchorText: out.anchorText });
        }
      }
    }
  }

  for (const entry of ctx.evaluatedSuggestionRows) {
    const srcPath = entry.row.sourcePage?.slug ? stripTrailingSlashes(`/${entry.row.sourcePage.slug}`) : null;
    const tgtPath = stripTrailingSlashes(
      entry.row.destination?.path || (entry.row.targetPage?.slug ? `/${entry.row.targetPage.slug}` : "")
    );
    if (srcPath && tgtPath && nodePaths.has(srcPath) && nodePaths.has(tgtPath) && entry.authoritative?.canApprove) {
      const key = `opp:${srcPath}->${tgtPath}`;
      if (!seenEdgeKeys.has(key)) {
        seenEdgeKeys.add(key);
        edges.push({ id: key, source: srcPath, target: tgtPath, type: "opportunity", anchorText: entry.row.anchorText });
      }
    }
  }

  return {
    category: ctx.categoryStats.find((c) => c.id === cat.id) || cat,
    nodes,
    edges,
    totalMembersInCluster: combined.length,
    displayedNodes: nodes.length,
  };
}

/**
 * Automatic classification hook called when publishing a new/updated SEO Page or Blog Post.
 * Strictly preserves any existing manualOverride = true lock.
 */
export async function autoClassifyPublishedPage({ slug, path: explicitPath, title, pageType, sourceType, keywords = "", headingsText = "", bodySnippet = "" }) {
  try {
    const normPath = stripTrailingSlashes(explicitPath || `/${String(slug || "").replace(/^\/+/, "")}`);
    const store = await getTopicClustersStore();
    if (store.pageAssignments[normPath]?.manualOverride) {
      return { preservedManual: true, path: normPath, assignment: store.pageAssignments[normPath] };
    }
    const suggestion = classifyPageMultiDimensional(
      { path: normPath, slug, title, h1Title: title, pageType, sourceType, keywords, headingsText, bodySnippet },
      store.categories
    );
    const nextAssignments = {
      ...store.pageAssignments,
      [normPath]: {
        ...suggestion,
        manualOverride: false,
        updatedAt: new Date().toISOString(),
      },
    };
    await saveTopicClustersStore({ ...store, pageAssignments: nextAssignments });
    return { preservedManual: false, path: normPath, assignment: nextAssignments[normPath] };
  } catch (err) {
    console.warn("[topicClusters] Auto-classify warning:", err?.message || err);
    return null;
  }
}
