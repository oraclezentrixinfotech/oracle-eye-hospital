import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { prisma } from "@/lib/prisma";
import { SITE_URL } from "@/lib/siteUrl";
import { sanitizeHtml } from "@/lib/sanitizeHtml";
import {
  canonicalTarget,
  describeContentLocation,
  extractPageScanSnapshot,
  generateSuggestions,
  getAnchorLocations,
  getHtmlAtLocation,
  isKnownRedirect,
  isKnownStaticPath,
  normalizeInternalPath,
  setHtmlAtLocation,
  transformHtmlWithLink,
} from "./internalLinkingCore.mjs";
import {
  DEFAULT_SCORING_CONFIG,
  evaluateSuggestionRelevance,
  stripHtmlToText,
} from "./internalLinkingRelevance.mjs";
import { resolveRuleDestinationInput } from "./internalLinkingDestinations.js";
import { invalidateOrphanDirectoryCache } from "./internalLinkingCache.js";

export const SCORING_CONFIG_SETTING_KEY = "internal_linking_scoring_config";

export async function getScoringConfig(db = prisma) {
  try {
    const row = await db.setting.findUnique({ where: { key: SCORING_CONFIG_SETTING_KEY } });
    if (!row?.value) return { ...DEFAULT_SCORING_CONFIG, weights: { ...DEFAULT_SCORING_CONFIG.weights } };
    const parsed = JSON.parse(row.value);
    const highConfidenceMin = Math.min(98, Math.max(70, Number(parsed?.highConfidenceMin) || DEFAULT_SCORING_CONFIG.highConfidenceMin));
    const reviewMin = Math.min(highConfidenceMin - 1, Math.max(60, Number(parsed?.reviewMin) || DEFAULT_SCORING_CONFIG.reviewMin));
    return {
      highConfidenceMin,
      reviewMin,
      weights: {
        ...DEFAULT_SCORING_CONFIG.weights,
        ...(parsed?.weights && typeof parsed.weights === "object" ? parsed.weights : {}),
      },
    };
  } catch {
    return { ...DEFAULT_SCORING_CONFIG, weights: { ...DEFAULT_SCORING_CONFIG.weights } };
  }
}

export async function saveScoringConfig(input = {}, db = prisma) {
  const current = await getScoringConfig(db);
  const highConfidenceMin = Math.min(98, Math.max(75, Math.round(Number(input.highConfidenceMin ?? current.highConfidenceMin))));
  const reviewMin = Math.min(highConfidenceMin, Math.max(65, Math.round(Number(input.reviewMin ?? current.reviewMin))));
  const weights = {
    primaryTopic: Math.max(10, Math.min(50, Math.round(Number(input?.weights?.primaryTopic ?? current.weights.primaryTopic)))),
    paragraphContext: Math.max(10, Math.min(40, Math.round(Number(input?.weights?.paragraphContext ?? current.weights.paragraphContext)))),
    intentCompatibility: Math.max(5, Math.min(35, Math.round(Number(input?.weights?.intentCompatibility ?? current.weights.intentCompatibility)))),
    sourceRelationship: Math.max(0, Math.min(25, Math.round(Number(input?.weights?.sourceRelationship ?? current.weights.sourceRelationship)))),
    titleSlugRelevance: Math.max(0, Math.min(25, Math.round(Number(input?.weights?.titleSlugRelevance ?? current.weights.titleSlugRelevance)))),
  };
  const payload = { highConfidenceMin, reviewMin, weights };
  await db.setting.upsert({
    where: { key: SCORING_CONFIG_SETTING_KEY },
    update: { value: JSON.stringify(payload) },
    create: { key: SCORING_CONFIG_SETTING_KEY, value: JSON.stringify(payload) },
  });
  return payload;
}

const TX_OPTIONS = { maxWait: 10000, timeout: 30000 };

const TARGET_SELECT = {
  id: true,
  slug: true,
  status: true,
  noindex: true,
  h1Title: true,
  keywords: true,
  canonicalUrl: true,
};

const SOURCE_SELECT = {
  ...TARGET_SELECT,
  sections: true,
  faqs: true,
  updatedAt: true,
};

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

function toLocalPath(href) {
  try {
    const url = new URL(href, SITE_URL);
    const canonical = new URL(SITE_URL);
    const baseHost = canonical.hostname.replace(/^www\./i, "");
    if (
      ![canonical.hostname, baseHost].includes(url.hostname) ||
      url.port !== canonical.port ||
      !["http:", "https:"].includes(url.protocol)
    ) return null;
    return {
      path: url.pathname.replace(/\/+$/, "").toLowerCase() || "/",
      hasQueryOrHash: Boolean(url.search || url.hash),
      redirectedOrigin: url.origin !== SITE_URL,
    };
  } catch {
    return null;
  }
}

function createTargetLookup(pages) {
  const byPath = new Map();
  for (const page of pages) {
    const canonical = canonicalTarget(page, SITE_URL);
    const slug = String(page.slug || "").replace(/^\/+|\/+$/g, "").toLowerCase();
    const paths = [
      canonical?.path?.toLowerCase(),
      `/${slug}`,
      `/services/${slug}`,
    ].filter(Boolean);
    for (const path of paths) {
      if (!byPath.has(path)) byPath.set(path, page);
    }
  }
  return byPath;
}

const DESTINATION_SELECT = {
  id: true,
  canonicalUrl: true,
  path: true,
  slug: true,
  title: true,
  keywords: true,
  category: true,
  sourceType: true,
  seoPageId: true,
  isPublished: true,
  isIndexable: true,
  isEligible: true,
  validationStatus: true,
};

function createDestinationLookup(destinations = []) {
  const byPath = new Map();
  for (const dest of destinations) {
    if (dest?.path) {
      byPath.set(dest.path.toLowerCase(), dest);
    }
  }
  return byPath;
}

function inspectPageLinks(source, targetByPath, destByPath, scanId, snapshot = null) {
  const edges = [];
  const issues = [];
  const anchors = snapshot ? snapshot.anchors : getAnchorLocations(source);
  for (const anchor of anchors) {
    const href = String(anchor.href || "").trim();
    if (!href || href.startsWith("#") || /^(mailto:|tel:|sms:|javascript:)/i.test(href)) continue;
    const local = toLocalPath(href);
    if (!local) continue;
    const target = targetByPath.get(local.path);
    const dest = destByPath.get(local.path);
    let reason = null;
    let canonical = null;

    if (dest) {
      if (dest.seoPageId === source.id || local.path === `/${String(source.slug || "").toLowerCase()}`) reason = "self_link";
      else if (!dest.isPublished) reason = "unpublished_target";
      else if (!dest.isIndexable) reason = "noindex_target";
      else if (dest.validationStatus === "redirected") reason = "redirected";
      else if (!dest.isEligible) reason = "missing_target";
      else if (local.redirectedOrigin) reason = "redirected";
      else if (local.hasQueryOrHash || local.path !== dest.path.toLowerCase()) reason = "non_canonical";
    } else if (!target) {
      if (local.redirectedOrigin || isKnownRedirect(local.path)) reason = "redirected";
      else if (!isKnownStaticPath(local.path)) reason = "missing_target";
    } else {
      canonical = canonicalTarget(target, SITE_URL);
      if (target.id === source.id) reason = "self_link";
      else if (!canonical) reason = "invalid_canonical";
      else if (target.status !== "published") reason = "unpublished_target";
      else if (target.noindex) reason = "noindex_target";
      else if (local.redirectedOrigin) reason = "redirected";
      else if (local.hasQueryOrHash || local.path !== canonical.path.toLowerCase()) reason = "non_canonical";
    }

    if (!target && !dest && !reason) continue;

    if (reason) {
      const issueKey = digest(`${source.id}|${JSON.stringify(anchor.location)}|${href}|${reason}`);
      issues.push({
        issueKey,
        sourcePageId: source.id,
        href: href.slice(0, 500),
        anchorText: anchor.anchorText.slice(0, 200),
        location: anchor.location,
        reason,
        status: "open",
        lastSeenScanId: scanId || null,
        lastSeenAt: new Date(),
      });
      continue;
    }

    const resolvedHref = canonical?.href || dest?.canonicalUrl;
    if (!resolvedHref) continue;

    edges.push({
      edgeKey: digest(`${source.id}|${dest?.id || 0}|${target?.id || 0}|${JSON.stringify(anchor.location)}|${href}`),
      sourcePageId: source.id,
      targetPageId: target?.id ?? dest?.seoPageId ?? null,
      destinationId: dest?.id ?? null,
      href: resolvedHref,
      anchorText: anchor.anchorText.slice(0, 200),
      location: anchor.location,
      lastScannedAt: new Date(),
    });
  }
  return { edges, issues };
}

function analyzeSourcesOutsideTransaction(sources, pages, destinations, rules, settings, scanId, { includeSuggestions = true, scoringConfig = null } = {}) {
  const targetByPath = createTargetLookup(pages);
  const destByPath = createDestinationLookup(destinations);
  const pageAnalyses = [];
  const effectiveScoring = scoringConfig || DEFAULT_SCORING_CONFIG;

  for (const source of sources) {
    const publishedSource = Boolean(
      source && source.status === "published" && !source.noindex && canonicalTarget(source, SITE_URL)
    );
    if (!publishedSource) {
      pageAnalyses.push({
        sourceId: source.id,
        publishedSource: false,
        suggestionRecords: [],
        edges: [],
        issues: [],
      });
      continue;
    }

    const snapshot = extractPageScanSnapshot(source, SITE_URL);
    let suggestionRecords = [];
    if (includeSuggestions) {
      const suggestions = generateSuggestions(source, pages, rules, {
        siteOrigin: SITE_URL,
        maxLinksPerPage: settings.maxLinksPerPage,
        relevanceThreshold: Math.max(0.8, Number(settings.relevanceThreshold ?? 0.8)),
        scoringConfig: effectiveScoring,
        destinations,
        snapshot,
      });
      suggestionRecords = suggestions.map((suggestion) => ({
        targetPageId: suggestion.targetPageId ?? null,
        destinationId: suggestion.destinationId ?? null,
        sourcePageId: source.id,
        matchedPhrase: suggestion.matchedPhrase,
        anchorText: suggestion.anchorText,
        location: suggestion.location,
        relevance: suggestion.relevance,
        ruleId: suggestion.ruleId,
        scanId,
        dedupeKey: digest([
          source.id,
          suggestion.destinationId || suggestion.targetPageId || suggestion.canonicalUrl,
          JSON.stringify(suggestion.location),
          suggestion.matchedPhrase.toLowerCase(),
        ].join("|")),
        status: suggestion.status || "pending",
      }));
    }

    const { edges, issues } = inspectPageLinks(source, targetByPath, destByPath, scanId, snapshot);
    pageAnalyses.push({
      sourceId: source.id,
      publishedSource: true,
      suggestionRecords,
      edges,
      issues,
    });
  }

  return pageAnalyses;
}

async function persistAnalyzedBatchInTransaction(tx, pageAnalyses, scanId, { includeSuggestions = true } = {}) {
  const sourceIds = pageAnalyses.map((item) => item.sourceId);
  if (!sourceIds.length) return { suggestions: 0, edges: 0, issues: 0 };

  let createdSuggestions = 0;

  if (includeSuggestions) {
    const allNewRecords = [];
    const activeKeysBySource = new Map();
    for (const item of pageAnalyses) {
      activeKeysBySource.set(
        item.sourceId,
        new Set(item.suggestionRecords.map((record) => record.dedupeKey))
      );
      for (const record of item.suggestionRecords) {
        allNewRecords.push(record);
      }
    }

    const existingSuggestions = await tx.internalLinkSuggestion.findMany({
      where: { sourcePageId: { in: sourceIds }, status: { in: ["pending", "needs_review", "stale"] } },
      select: { id: true, sourcePageId: true, status: true, dedupeKey: true },
    });

    const staleToReactivateIds = [];
    const pendingToStaleIds = [];
    for (const row of existingSuggestions) {
      const currentKeys = activeKeysBySource.get(row.sourcePageId);
      const isMatched = Boolean(currentKeys?.has(row.dedupeKey));
      if (row.status === "stale" && isMatched) {
        staleToReactivateIds.push(row.id);
      } else if ((row.status === "pending" || row.status === "needs_review") && !isMatched) {
        pendingToStaleIds.push(row.id);
      }
    }

    if (pendingToStaleIds.length) {
      await tx.internalLinkSuggestion.updateMany({
        where: { id: { in: pendingToStaleIds } },
        data: { status: "stale" },
      });
    }
    if (staleToReactivateIds.length) {
      await tx.internalLinkSuggestion.updateMany({
        where: { id: { in: staleToReactivateIds } },
        data: { status: "pending", scanId },
      });
    }
    if (allNewRecords.length) {
      const created = await tx.internalLinkSuggestion.createMany({
        data: allNewRecords,
        skipDuplicates: true,
      });
      createdSuggestions = created.count;
    }
  }

  // Sync edges in bulk
  const allEdges = [];
  const allIssues = [];
  const issueKeySetBySource = new Map();
  for (const item of pageAnalyses) {
    for (const edge of item.edges) allEdges.push(edge);
    const keySet = new Set();
    for (const issue of item.issues) {
      keySet.add(issue.issueKey);
      allIssues.push(issue);
    }
    issueKeySetBySource.set(item.sourceId, keySet);
  }

  await tx.internalLinkEdge.deleteMany({ where: { sourcePageId: { in: sourceIds } } });
  if (allEdges.length) {
    await tx.internalLinkEdge.createMany({ data: allEdges, skipDuplicates: true });
  }

  // Sync issues in bulk
  const existingIssues = await tx.internalLinkIssue.findMany({
    where: { sourcePageId: { in: sourceIds } },
    select: { id: true, sourcePageId: true, issueKey: true, status: true },
  });
  const existingIssueByKey = new Map(existingIssues.map((issue) => [issue.issueKey, issue]));
  const issueIdsToResolve = [];
  const issueIdsToReopen = [];
  const issuesToCreate = [];

  for (const existing of existingIssues) {
    const activeKeys = issueKeySetBySource.get(existing.sourcePageId);
    if (existing.status === "open" && !activeKeys?.has(existing.issueKey)) {
      issueIdsToResolve.push(existing.id);
    }
  }
  for (const issue of allIssues) {
    const existing = existingIssueByKey.get(issue.issueKey);
    if (existing) {
      issueIdsToReopen.push(existing.id);
    } else {
      issuesToCreate.push(issue);
    }
  }

  if (issueIdsToResolve.length) {
    await tx.internalLinkIssue.updateMany({
      where: { id: { in: issueIdsToResolve } },
      data: { status: "resolved" },
    });
  }
  if (issueIdsToReopen.length) {
    await tx.internalLinkIssue.updateMany({
      where: { id: { in: issueIdsToReopen } },
      data: { status: "open", lastSeenScanId: scanId || null, lastSeenAt: new Date() },
    });
  }
  if (issuesToCreate.length) {
    await tx.internalLinkIssue.createMany({
      data: issuesToCreate,
      skipDuplicates: true,
    });
  }

  return {
    suggestions: createdSuggestions,
    edges: allEdges.length,
    issues: allIssues.length,
  };
}

async function syncPageGraph(tx, source, pages, scanId, destinations = []) {
  const analyses = analyzeSourcesOutsideTransaction([source], pages, destinations, [], {}, scanId, {
    includeSuggestions: false,
  });
  const { edges, issues } = await persistAnalyzedBatchInTransaction(tx, analyses, scanId, {
    includeSuggestions: false,
  });
  return { edges, issues };
}

async function refreshPageMetrics(tx) {
  await tx.$executeRaw`
    INSERT INTO internal_link_page_metrics (page_id, inbound_links, outbound_links, last_scanned_at)
    SELECT p.id,
      (SELECT COUNT(DISTINCT e.source_page_id)::INTEGER FROM internal_link_edges e WHERE e.target_page_id = p.id AND e.source_page_id <> p.id),
      (SELECT COUNT(DISTINCT COALESCE(e.destination_id::text, e.target_page_id::text, e.href))::INTEGER FROM internal_link_edges e WHERE e.source_page_id = p.id AND (e.target_page_id IS NULL OR e.target_page_id <> p.id)),
      CURRENT_TIMESTAMP
    FROM seo_pages p
    WHERE p.status = 'published' AND p.noindex = false
    ON CONFLICT (page_id) DO UPDATE SET
      inbound_links = EXCLUDED.inbound_links,
      outbound_links = EXCLUDED.outbound_links,
      last_scanned_at = EXCLUDED.last_scanned_at
  `;
}

async function refreshMetricsIfFullScanExists(tx) {
  const fullScan = await tx.internalLinkScan.findFirst({
    where: { status: "completed", isFull: true },
    select: { id: true },
  });
  if (fullScan) await refreshPageMetrics(tx);
}

export async function getInternalLinkSettings(db = prisma) {
  const existing = await db.internalLinkSettings.findUnique({ where: { id: 1 } });
  if (existing) return existing;
  try {
    return await db.internalLinkSettings.create({ data: { id: 1 } });
  } catch (error) {
    if (error?.code === "P2002") {
      return db.internalLinkSettings.findUnique({ where: { id: 1 } });
    }
    throw error;
  }
}

export async function scanSeoPageForInternalLinks(sourcePageId) {
  const [source, pages, destinations, rules, settings, scoringConfig] = await Promise.all([
    prisma.seoPage.findUnique({ where: { id: sourcePageId }, select: SOURCE_SELECT }),
    prisma.seoPage.findMany({ select: TARGET_SELECT }),
    prisma.internalDestination.findMany({ select: DESTINATION_SELECT }),
    prisma.internalLinkRule.findMany({ where: { active: true } }),
    getInternalLinkSettings(),
    getScoringConfig(),
  ]);
  if (!source) return { suggestions: 0, edges: 0, issues: 0 };

  // Run HTML parsing & keyword matching completely outside database transaction
  const analyses = analyzeSourcesOutsideTransaction([source], pages, destinations, rules, settings, null, { scoringConfig });

  const txResult = await prisma.$transaction(async (tx) => {
    const result = await persistAnalyzedBatchInTransaction(tx, analyses, null);
    await refreshMetricsIfFullScanExists(tx);
    return result;
  }, TX_OPTIONS);
  invalidateOrphanDirectoryCache();
  return txResult;
}

export async function createInternalLinkScan({ pageIds = null, automatic = false, queued = false } = {}) {
  if (pageIds !== null && !Array.isArray(pageIds)) {
    throw new Error("Page selection must be an array of SEO page IDs.");
  }
  const normalizedIds = Array.isArray(pageIds)
    ? [...new Set(pageIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))]
    : null;
  if (normalizedIds && (!normalizedIds.length || normalizedIds.length > 5000)) {
    throw new Error("Select between 1 and 5,000 SEO pages to scan.");
  }
  const active = await prisma.internalLinkScan.findFirst({
    where: { status: { in: ["running", "queued"] } },
    orderBy: { createdAt: "desc" },
  });
  if (active && !queued) {
    throw new Error("An internal-link scan is already running or queued. Resume it before starting another.");
  }
  const totalPages = normalizedIds
    ? normalizedIds.length
    : await prisma.seoPage.count();
  return prisma.internalLinkScan.create({
    data: {
      status: active ? "queued" : "running",
      automatic,
      isFull: !normalizedIds,
      pageIds: normalizedIds || [],
      totalPages,
    },
  });
}

export async function queueAutomaticInternalLinkScan() {
  const queued = await prisma.internalLinkScan.findFirst({
    where: { status: "queued", automatic: true, isFull: true },
    orderBy: { createdAt: "desc" },
  });
  if (queued) return queued;
  const active = await prisma.internalLinkScan.findFirst({
    where: { status: { in: ["running", "queued"] } },
    orderBy: { createdAt: "desc" },
  });
  if (active) {
    const scan = await createInternalLinkScan({ automatic: true, queued: true });
    const running = await prisma.internalLinkScan.findFirst({ where: { status: "running" } });
    return running ? scan : processInternalLinkScanBatch(scan.id);
  }
  const scan = await createInternalLinkScan({ automatic: true });
  return processInternalLinkScanBatch(scan.id);
}

export async function processInternalLinkScanBatch(scanId) {
  let scan = await prisma.internalLinkScan.findUnique({ where: { id: scanId } });
  if (!scan) throw new Error("Scan job not found.");
  if (scan.status === "queued") {
    await prisma.internalLinkScan.updateMany({
      where: { id: scan.id, status: "queued" },
      data: { status: "running" },
    });
    scan = await prisma.internalLinkScan.findUnique({ where: { id: scanId } });
  }
  if (scan.status !== "running") return scan;

  const settings = await getInternalLinkSettings();
  const batchSize = Math.max(1, Math.min(100, settings.batchSize));
  const selectedIds = Array.isArray(scan.pageIds) ? scan.pageIds : [];
  const nextSelectedIds = scan.isFull
    ? null
    : selectedIds.slice(scan.processedPages, scan.processedPages + batchSize);

  const [sources, pages, destinations, rules, scoringConfig] = await Promise.all([
    scan.isFull
      ? prisma.seoPage.findMany({
          where: { id: { gt: scan.afterPageId } },
          select: SOURCE_SELECT,
          orderBy: { id: "asc" },
          take: batchSize,
        })
      : prisma.seoPage.findMany({
          where: { id: { in: nextSelectedIds || [] } },
          select: SOURCE_SELECT,
          orderBy: { id: "asc" },
        }),
    prisma.seoPage.findMany({ select: TARGET_SELECT }),
    prisma.internalDestination.findMany({ select: DESTINATION_SELECT }),
    prisma.internalLinkRule.findMany({ where: { active: true } }),
    getScoringConfig(),
  ]);

  const processedInBatch = scan.isFull ? sources.length : (nextSelectedIds || []).length;
  const nextProcessed = scan.processedPages + processedInBatch;
  const isComplete = sources.length === 0 || nextProcessed >= scan.totalPages;

  try {
    // Run CPU-intensive HTML parsing, keyword matching & edge checks completely outside the DB transaction
    const pageAnalyses = analyzeSourcesOutsideTransaction(sources, pages, destinations, rules, settings, scan.id, { scoringConfig });

    const txResult = await prisma.$transaction(async (tx) => {
      const batch = await persistAnalyzedBatchInTransaction(tx, pageAnalyses, scan.id);
      if (isComplete && scan.isFull) await refreshPageMetrics(tx);
      const updated = await tx.internalLinkScan.update({
        where: { id: scan.id },
        data: {
          status: isComplete ? "completed" : "running",
          processedPages: nextProcessed,
          afterPageId: scan.isFull && sources.length ? sources[sources.length - 1].id : scan.afterPageId,
          completedAt: isComplete ? new Date() : null,
        },
      });
      return {
        ...updated,
        batch,
      };
    }, TX_OPTIONS);
    invalidateOrphanDirectoryCache();
    return txResult;
  } catch (error) {
    console.error(`processInternalLinkScanBatch(${scanId}) error:`, {
      code: error?.code || null,
      message: error?.message || String(error),
    });
    await prisma.internalLinkScan.update({
      where: { id: scan.id },
      data: { status: "failed", error: String(error?.message || error).slice(0, 1000) },
    });
    throw error;
  }
}

async function resolveTargetFromDraftOrSuggestion(db, suggestion, source, draft = {}, options = {}) {
  const sourcePathLower = `/${String(source.slug || "").replace(/^\/+|\/+$/g, "").toLowerCase()}`;
  const hasDraftDestId = draft.destinationId !== undefined && draft.destinationId !== null && draft.destinationId !== "";
  const hasDraftDestUrl = typeof draft.destinationUrl === "string" && draft.destinationUrl.trim() !== "";
  const hasDraftTargetPage = draft.targetPageId !== undefined && draft.targetPageId !== null && draft.targetPageId !== "";

  let dest = null;
  let seoTarget = null;

  if (hasDraftDestId || hasDraftDestUrl || hasDraftTargetPage) {
    const resolved = await resolveRuleDestinationInput({
      destinationId: hasDraftDestId ? draft.destinationId : undefined,
      destinationUrl: hasDraftDestUrl ? draft.destinationUrl.trim() : undefined,
      targetPageId: hasDraftTargetPage ? draft.targetPageId : undefined,
    });
    if (!resolved.ok) {
      return {
        ok: false,
        error: resolved.error || "Invalid destination URL.",
        isSelfLink: false,
        alreadyLinked: false,
      };
    }
    dest = resolved.destination;
  } else if (suggestion.destinationId) {
    dest =
      options.destinationById?.get(suggestion.destinationId) ||
      (await db.internalDestination.findUnique({
        where: { id: suggestion.destinationId },
        select: DESTINATION_SELECT,
      }));
    if (!dest) {
      return { ok: false, error: "Destination record no longer exists.", isSelfLink: false, alreadyLinked: false };
    }
  } else if (suggestion.targetPageId) {
    seoTarget =
      options.pageById?.get(suggestion.targetPageId) ||
      (await db.seoPage.findUnique({
        where: { id: suggestion.targetPageId },
        select: TARGET_SELECT,
      }));
    if (!seoTarget) {
      return { ok: false, error: "Target SEO page no longer exists.", isSelfLink: false, alreadyLinked: false };
    }
  } else {
    return { ok: false, error: "No destination configured for this suggestion.", isSelfLink: false, alreadyLinked: false };
  }

  if (dest) {
    if (!dest.isPublished || !dest.isIndexable || !dest.isEligible) {
      return {
        ok: false,
        error: `Destination is not eligible (${dest.validationStatus || "unpublished/noindex"}).`,
        destination: dest,
        isSelfLink: false,
        alreadyLinked: false,
      };
    }
    const destPathLower = String(dest.path || "/").toLowerCase();
    if (dest.seoPageId === source.id || destPathLower === sourcePathLower) {
      return {
        ok: false,
        error: "Self-linking is not allowed (destination points to the same source page).",
        destination: dest,
        href: dest.canonicalUrl,
        isSelfLink: true,
        alreadyLinked: false,
      };
    }
    const cleanSlug = String(dest.slug || "").replace(/^\/+|\/+$/g, "").toLowerCase();
    const paths = new Set([destPathLower, ...(cleanSlug ? [`/${cleanSlug}`, `/services/${cleanSlug}`] : [])]);
    return {
      ok: true,
      href: dest.canonicalUrl,
      destination: dest,
      targetPageId: dest.seoPageId ?? null,
      paths,
      isSelfLink: false,
      alreadyLinked: false,
    };
  }

  const canonical = seoTarget.status === "published" && !seoTarget.noindex ? canonicalTarget(seoTarget, SITE_URL) : null;
  if (!canonical) {
    return {
      ok: false,
      error: "Target SEO page must be published, indexable, and canonical.",
      isSelfLink: false,
      alreadyLinked: false,
    };
  }
  if (seoTarget.id === source.id) {
    return {
      ok: false,
      error: "Self-linking is not allowed (destination points to the same source page).",
      href: canonical.href,
      isSelfLink: true,
      alreadyLinked: false,
    };
  }
  const slugPath = `/${String(seoTarget.slug).replace(/^\/+|\/+$/g, "").toLowerCase()}`;
  return {
    ok: true,
    href: canonical.href,
    destination: {
      id: null,
      canonicalUrl: canonical.href,
      path: canonical.path,
      slug: seoTarget.slug,
      title: seoTarget.h1Title,
      seoPageId: seoTarget.id,
      isEligible: true,
    },
    targetPageId: seoTarget.id,
    paths: new Set([canonical.path.toLowerCase(), slugPath, `/services${slugPath}`]),
    isSelfLink: false,
    alreadyLinked: false,
  };
}

export async function evaluateAndTransformSuggestion(db, suggestion, draft = {}, options = {}) {
  const settings = options.settings || (await getInternalLinkSettings(db));
  const source =
    options.existingSource ||
    (await db.seoPage.findUnique({ where: { id: suggestion.sourcePageId }, select: SOURCE_SELECT }));

  if (!source) {
    return {
      valid: false,
      blockingReason: "Source SEO page no longer exists.",
      matchFound: false,
      destinationValid: false,
      hyperlinkGenerated: false,
      alreadyLinked: false,
      isSelfLink: false,
      contentChanged: true,
      sectionName: "Unknown section",
      paragraphLabel: "Content block",
      beforeHtml: "",
      afterHtml: null,
      rawAfterHtml: null,
    };
  }

  const sourceEligible = Boolean(source.status === "published" && !source.noindex && canonicalTarget(source, SITE_URL));
  const { sectionName, paragraphLabel } = describeContentLocation(source, suggestion.location);
  const currentHtml = getHtmlAtLocation(source, suggestion.location);
  const contentChanged = typeof currentHtml !== "string";
  const beforeHtml = contentChanged ? "" : sanitizeHtml(currentHtml);

  const matchedPhrase =
    draft.matchedPhrase !== undefined ? String(draft.matchedPhrase || "").trim() : String(suggestion.matchedPhrase || "").trim();
  const anchorText =
    draft.anchorText !== undefined ? String(draft.anchorText || "").trim() : String(suggestion.anchorText || "").trim();

  const target = await resolveTargetFromDraftOrSuggestion(db, suggestion, source, draft, options);

  const anchors = getAnchorLocations(source);
  const alreadyLinked = Boolean(
    target.ok &&
      anchors.some(({ href }) => {
        const norm = normalizeInternalPath(href, SITE_URL);
        return norm && target.paths.has(norm);
      })
  );
  const currentInternalCount = anchors.filter(({ href }) => normalizeInternalPath(href, SITE_URL) !== null).length;
  const linkLimitReached = currentInternalCount >= settings.maxLinksPerPage;

  let transform = { ok: false, reason: "Text to find is required.", html: null, matchedText: null };
  if (!contentChanged && target.href) {
    transform = transformHtmlWithLink(currentHtml, matchedPhrase, target.href, anchorText);
  } else if (!contentChanged && !target.href && matchedPhrase) {
    // Still test phrase match visibility even while destination URL is invalid
    const probe = transformHtmlWithLink(currentHtml, matchedPhrase, SITE_URL, anchorText);
    transform = { ok: false, reason: probe.reason, html: null, matchedText: probe.matchedText };
  }

  const matchFound = Boolean(transform.matchedText);
  const afterHtml = transform.ok ? sanitizeHtml(transform.html) : null;
  const hyperlinkGenerated = Boolean(transform.ok && afterHtml && afterHtml !== beforeHtml);

  const scoringConfig = options.scoringConfig || (await getScoringConfig(db));
  const destForEval = target.destination || (suggestion.destination ? { ...suggestion.destination } : null) || (suggestion.targetPage ? {
    title: suggestion.targetPage.h1Title,
    slug: suggestion.targetPage.slug,
    path: `/${suggestion.targetPage.slug}`,
    canonicalUrl: suggestion.targetPage.canonicalUrl,
    keywords: suggestion.targetPage.keywords || "",
    category: "seo_page",
    sourceType: "db_seo_page",
  } : null);

  const relevanceAnalysis = destForEval
    ? evaluateSuggestionRelevance({
        source,
        destination: destForEval,
        anchorPhrase: matchedPhrase,
        paragraphText: contentChanged ? "" : stripHtmlToText(currentHtml),
        sectionHeading: sectionName,
        matchType: suggestion.ruleId ? "explicit_rule" : "title_topic",
        isRuleMatch: Boolean(suggestion.ruleId),
        scoringConfig,
      })
    : null;

  let blockingReason = null;
  if (!sourceEligible) blockingReason = "Source SEO page must be published, indexable, and canonical.";
  else if (contentChanged) blockingReason = "Source content changed after scanning and this block was not found.";
  else if (target.isSelfLink) blockingReason = target.error;
  else if (!target.ok) blockingReason = target.error;
  else if (alreadyLinked) blockingReason = "This destination URL is already linked on the source page.";
  else if (linkLimitReached) blockingReason = `Maximum internal links per page (${settings.maxLinksPerPage}) has been reached.`;
  else if (!transform.ok || !hyperlinkGenerated) blockingReason = transform.reason || "No hyperlink was generated.";
  else if (relevanceAnalysis?.hardRejected) blockingReason = relevanceAnalysis.rejectionReason || "Semantic or search-intent mismatch.";

  return {
    valid: Boolean(
      sourceEligible &&
        !contentChanged &&
        target.ok &&
        !target.isSelfLink &&
        !alreadyLinked &&
        !linkLimitReached &&
        matchFound &&
        hyperlinkGenerated &&
        (!relevanceAnalysis || relevanceAnalysis.valid)
    ),
    blockingReason,
    matchFound,
    matchedText: transform.matchedText || null,
    appliedAnchorText: transform.appliedAnchorText || anchorText || transform.matchedText || "",
    destinationValid: Boolean(target.ok),
    destinationError: target.ok ? null : target.error,
    resolvedDestination: target.destination || null,
    resolvedHref: target.href || null,
    hyperlinkGenerated,
    alreadyLinked,
    isSelfLink: Boolean(target.isSelfLink),
    contentChanged,
    sectionName,
    paragraphLabel,
    beforeHtml,
    afterHtml,
    rawAfterHtml: transform.ok ? transform.html : null,
    relevanceAnalysis,
  };
}

export async function getInternalLinkPreview(suggestion, draft = {}) {
  return evaluateAndTransformSuggestion(prisma, suggestion, draft);
}

export async function applyInternalLinkSuggestions(suggestionIds) {
  const ids = [...new Set((suggestionIds || []).map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  if (!ids.length || ids.length > 100) throw new Error("Select between 1 and 100 suggestions.");
  const [settings, scoringConfig] = await Promise.all([getInternalLinkSettings(), getScoringConfig()]);
  const minApplyRelevance = Math.max(0.8, Number(scoringConfig.reviewMin ?? 80) / 100);

  const txResult = await prisma.$transaction(async (tx) => {
    const suggestions = await tx.internalLinkSuggestion.findMany({
      where: { id: { in: ids }, status: { in: ["pending", "needs_review", "approved"] } },
      orderBy: [{ relevance: "desc" }, { id: "asc" }],
    });
    if (!suggestions.length) {
      return { results: [], changedPages: [] };
    }
    const sourcePageIds = [...new Set(suggestions.map((item) => item.sourcePageId))];
    const [sourcePages, allPages, allDestinations] = await Promise.all([
      tx.seoPage.findMany({ where: { id: { in: sourcePageIds } }, select: SOURCE_SELECT }),
      tx.seoPage.findMany({ select: TARGET_SELECT }),
      tx.internalDestination.findMany({ select: DESTINATION_SELECT }),
    ]);
    const sourcePageById = new Map(sourcePages.map((page) => [page.id, page]));
    const pageById = new Map(allPages.map((page) => [page.id, page]));
    const destinationById = new Map(allDestinations.map((dest) => [dest.id, dest]));

    const bySource = new Map();
    for (const suggestion of suggestions) {
      if (!bySource.has(suggestion.sourcePageId)) bySource.set(suggestion.sourcePageId, []);
      bySource.get(suggestion.sourcePageId).push(suggestion);
    }

    const results = [];
    const changedPages = [];
    const changedSources = [];
    const staleIds = [];
    const appliedIdsByAnchor = new Map();
    const auditRecords = [];

    for (const [sourcePageId, sourceSuggestions] of bySource) {
      let source = sourcePageById.get(sourcePageId) || null;
      if (!source || source.status !== "published" || source.noindex || !canonicalTarget(source, SITE_URL)) {
        for (const suggestion of sourceSuggestions) {
          staleIds.push(suggestion.id);
          results.push({ id: suggestion.id, status: "stale", reason: "Source page is not published and indexable." });
        }
        continue;
      }
      const beforeContent = { sections: source.sections, faqs: source.faqs };
      let appliedCount = 0;
      const sourceAppliedIds = [];
      for (const suggestion of sourceSuggestions) {
        const evaluation = await evaluateAndTransformSuggestion(
          tx,
          suggestion,
          {},
          { settings, scoringConfig, existingSource: source, pageById, destinationById }
        );
        if (evaluation.relevanceAnalysis && evaluation.relevanceAnalysis.relevance < minApplyRelevance) {
          staleIds.push(suggestion.id);
          results.push({ id: suggestion.id, status: "stale", reason: evaluation.relevanceAnalysis.rejectionReason || "The suggestion is below the configured relevance threshold." });
          continue;
        }
        if (!evaluation.valid || !evaluation.rawAfterHtml) {
          staleIds.push(suggestion.id);
          results.push({ id: suggestion.id, status: "stale", reason: evaluation.blockingReason || "Suggestion is no longer valid." });
          continue;
        }
        const updatedSource = setHtmlAtLocation(source, suggestion.location, evaluation.rawAfterHtml);
        if (!updatedSource) {
          staleIds.push(suggestion.id);
          results.push({ id: suggestion.id, status: "stale", reason: "Could not apply updated HTML at target location." });
          continue;
        }
        source = updatedSource;
        appliedCount += 1;
        sourceAppliedIds.push(suggestion.id);
        const appliedAnchor = evaluation.appliedAnchorText || suggestion.anchorText;
        if (!appliedIdsByAnchor.has(appliedAnchor)) appliedIdsByAnchor.set(appliedAnchor, []);
        appliedIdsByAnchor.get(appliedAnchor).push(suggestion.id);
        results.push({ id: suggestion.id, status: "applied" });
      }

      if (appliedCount) {
        const afterContent = { sections: source.sections, faqs: source.faqs };
        const pageWrite = await tx.seoPage.updateMany({
          where: { id: sourcePageId, updatedAt: source.updatedAt },
          data: {
            sections: source.sections,
            faqs: source.faqs,
            updatedAt: new Date(),
          },
        });
        if (pageWrite.count !== 1) {
          throw new Error(`SEO page ${sourcePageId} changed while links were being applied. No changes were saved.`);
        }
        auditRecords.push({
          sourcePageId,
          suggestionIds: sourceAppliedIds,
          beforeContent,
          afterContent,
        });
        changedSources.push(source);
        changedPages.push({ id: source.id, slug: source.slug });
      }
    }

    if (staleIds.length) {
      await tx.internalLinkSuggestion.updateMany({
        where: { id: { in: staleIds } },
        data: { status: "stale" },
      });
    }
    for (const [anchorText, appliedIds] of appliedIdsByAnchor) {
      await tx.internalLinkSuggestion.updateMany({
        where: { id: { in: appliedIds } },
        data: { status: "applied", anchorText },
      });
    }
    if (auditRecords.length) {
      await tx.internalLinkAudit.createMany({ data: auditRecords });
    }
    if (changedSources.length) {
      const analyses = analyzeSourcesOutsideTransaction(
        changedSources,
        allPages,
        allDestinations,
        [],
        settings,
        null,
        { includeSuggestions: false }
      );
      await persistAnalyzedBatchInTransaction(tx, analyses, null, { includeSuggestions: false });
      await refreshMetricsIfFullScanExists(tx);
    }
    return { results, changedPages };
  }, TX_OPTIONS);
  invalidateOrphanDirectoryCache();
  return txResult;
}

export async function rollbackInternalLinkAudit(auditId) {
  const rollbackResult = await prisma.$transaction(async (tx) => {
    const audit = await tx.internalLinkAudit.findUnique({ where: { id: auditId } });
    if (!audit) throw new Error("Audit record not found.");
    if (audit.rolledBackAt) throw new Error("This change has already been rolled back.");
    const page = await tx.seoPage.findUnique({
      where: { id: audit.sourcePageId },
      select: SOURCE_SELECT,
    });
    if (!page) throw new Error("The source page no longer exists.");
    const current = { sections: page.sections, faqs: page.faqs };
    if (!isDeepStrictEqual(current, audit.afterContent)) {
      throw new Error("The page content has changed since this operation; rollback was stopped to protect newer edits.");
    }
    const pageWrite = await tx.seoPage.updateMany({
      where: { id: page.id, updatedAt: page.updatedAt },
      data: {
        sections: audit.beforeContent.sections,
        faqs: audit.beforeContent.faqs,
        updatedAt: new Date(),
      },
    });
    if (pageWrite.count !== 1) {
      throw new Error("The page changed while rollback was in progress; no content was overwritten.");
    }
    const suggestionIds = Array.isArray(audit.suggestionIds) ? audit.suggestionIds : [];
    if (suggestionIds.length) {
      await tx.internalLinkSuggestion.updateMany({
        where: { id: { in: suggestionIds }, status: "applied" },
        data: { status: "rolled_back" },
      });
    }
    await tx.internalLinkAudit.update({
      where: { id: audit.id },
      data: { rolledBackAt: new Date() },
    });
    const [allPages, allDestinations] = await Promise.all([
      tx.seoPage.findMany({ select: TARGET_SELECT }),
      tx.internalDestination.findMany({ select: DESTINATION_SELECT }),
    ]);
    await syncPageGraph(tx, { ...page, ...audit.beforeContent }, allPages, null, allDestinations);
    await refreshMetricsIfFullScanExists(tx);
    return { id: audit.id, pageId: page.id, slug: page.slug };
  }, TX_OPTIONS);
  invalidateOrphanDirectoryCache();
  return rollbackResult;
}

export function enrichSuggestionWithAnalysis(suggestion, { fullSource = null, scoringConfig = DEFAULT_SCORING_CONFIG } = {}) {
  const source = fullSource || suggestion?.sourcePage;
  const destination =
    suggestion?.destination ||
    (suggestion?.targetPage
      ? {
          title: suggestion.targetPage.h1Title,
          slug: suggestion.targetPage.slug,
          path: `/${suggestion.targetPage.slug}`,
          canonicalUrl: suggestion.targetPage.canonicalUrl,
          keywords: suggestion.targetPage.keywords || "",
          category: "seo_page",
          sourceType: "db_seo_page",
        }
      : null);

  if (!source || !destination) return null;

  const html = fullSource ? getHtmlAtLocation(fullSource, suggestion.location) : null;
  const loc = fullSource ? describeContentLocation(fullSource, suggestion.location) : { sectionName: "" };
  const paragraphText =
    typeof html === "string"
      ? stripHtmlToText(html)
      : `${source.h1Title || ""} ${suggestion.matchedPhrase || ""} ${suggestion.anchorText || ""}`;

  const matchType = suggestion.ruleId
    ? "explicit_rule"
    : Number(suggestion.relevance ?? 0) >= 0.92
    ? "exact_primary"
    : "title_topic";

  return evaluateSuggestionRelevance({
    source,
    destination,
    anchorPhrase: suggestion.matchedPhrase || suggestion.anchorText || "",
    paragraphText,
    sectionHeading: loc.sectionName || "",
    matchType,
    isRuleMatch: Boolean(suggestion.ruleId),
    scoringConfig,
  });
}

/**
 * Safely re-evaluates existing pending & needs_review suggestions without touching
 * applied links, rejected history, or creating duplicate records.
 */
export async function revalidatePendingSuggestions({ batchSize = 100 } = {}) {
  const [settings, scoringConfig, candidates] = await Promise.all([
    getInternalLinkSettings(),
    getScoringConfig(),
    prisma.internalLinkSuggestion.findMany({
      where: { status: { in: ["pending", "needs_review"] } },
      include: {
        sourcePage: { select: SOURCE_SELECT },
        targetPage: { select: TARGET_SELECT },
        destination: { select: DESTINATION_SELECT },
      },
      orderBy: { id: "asc" },
      take: Math.min(1000, Math.max(10, Number(batchSize) || 500)),
    }),
  ]);

  if (!candidates.length) {
    return {
      totalEvaluated: 0,
      validHighConfidence: 0,
      needsReview: 0,
      invalidated: 0,
      stale: 0,
      unchanged: 0,
      samples: [],
    };
  }

  const pageById = new Map();
  const destById = new Map();
  for (const item of candidates) {
    if (item.targetPage) pageById.set(item.targetPage.id, item.targetPage);
    if (item.destination) destById.set(item.destination.id, item.destination);
  }

  let validHighConfidence = 0;
  let needsReview = 0;
  let invalidated = 0;
  let stale = 0;
  let unchanged = 0;
  const samples = [];
  const updatesByBucket = {
    pending: [],
    needs_review: [],
    invalid: [],
    stale: [],
  };

  for (const item of candidates) {
    const evalResult = await evaluateAndTransformSuggestion(
      prisma,
      item,
      {},
      { settings, scoringConfig, existingSource: item.sourcePage, pageById, destinationById: destById }
    );
    const analysis = evalResult.relevanceAnalysis;
    let nextStatus = item.status;
    let nextRelevance = analysis?.relevance ?? item.relevance;

    if (evalResult.contentChanged || evalResult.alreadyLinked || evalResult.isSelfLink || !evalResult.destinationValid || !evalResult.matchFound) {
      nextStatus = "stale";
      stale += 1;
    } else if (!analysis || analysis.hardRejected || !analysis.valid) {
      nextStatus = "invalid";
      nextRelevance = analysis?.relevance ?? 0;
      invalidated += 1;
    } else if (analysis.recommendedStatus === "needs_review") {
      nextStatus = "needs_review";
      needsReview += 1;
    } else {
      nextStatus = "pending";
      validHighConfidence += 1;
    }

    if (nextStatus === item.status && Math.abs(Number(nextRelevance) - Number(item.relevance)) < 0.01) {
      unchanged += 1;
    } else {
      updatesByBucket[nextStatus].push({ id: item.id, relevance: nextRelevance });
    }

    if (samples.length < 25 && (nextStatus === "invalid" || nextStatus === "needs_review")) {
      samples.push({
        id: item.id,
        previousStatus: item.status,
        newStatus: nextStatus,
        score: analysis?.score ?? 0,
        anchorText: item.anchorText,
        sourceTitle: item.sourcePage?.h1Title,
        destinationTitle: item.destination?.title || item.targetPage?.h1Title,
        reason: evalResult.blockingReason || analysis?.rejectionReason || analysis?.explanation,
      });
    }
  }

  // Persist updates cleanly in short transactions grouped by target status
  await prisma.$transaction(async (tx) => {
    for (const statusKey of ["invalid", "stale", "needs_review", "pending"]) {
      const items = updatesByBucket[statusKey];
      for (const entry of items) {
        await tx.internalLinkSuggestion.update({
          where: { id: entry.id },
          data: { status: statusKey, relevance: entry.relevance },
        });
      }
    }
  }, TX_OPTIONS);

  invalidateOrphanDirectoryCache();

  return {
    totalEvaluated: candidates.length,
    validHighConfidence,
    needsReview,
    invalidated,
    stale,
    unchanged,
    samples,
  };
}

/**
 * Strictly read-only audit of previously applied internal links to detect potential topic/intent mismatches.
 * Never edits or deletes live page HTML or audit records.
 */
export async function auditAppliedInternalLinks({ limit = 200 } = {}) {
  const scoringConfig = await getScoringConfig();
  const applied = await prisma.internalLinkSuggestion.findMany({
    where: { status: "applied" },
    include: {
      sourcePage: { select: SOURCE_SELECT },
      targetPage: { select: TARGET_SELECT },
      destination: { select: DESTINATION_SELECT },
    },
    orderBy: { id: "desc" },
    take: Math.min(300, Math.max(10, Number(limit) || 200)),
  });

  const rows = [];
  for (const item of applied) {
    const analysis = enrichSuggestionWithAnalysis(item, {
      fullSource: item.sourcePage,
      scoringConfig,
    });
    if (!analysis) continue;
    rows.push({
      id: item.id,
      sourcePageId: item.sourcePageId,
      sourceTitle: item.sourcePage?.h1Title || "",
      sourceSlug: item.sourcePage?.slug || "",
      destinationTitle: item.destination?.title || item.targetPage?.h1Title || "",
      destinationPath: item.destination?.path || (item.targetPage?.slug ? `/${item.targetPage.slug}` : ""),
      anchorText: item.anchorText,
      matchedPhrase: item.matchedPhrase,
      storedRelevance: item.relevance,
      currentScore: analysis.score,
      confidenceTier: analysis.confidenceTier,
      flagged: !analysis.valid || analysis.hardRejected || analysis.needsReview,
      reason: analysis.rejectionReason || analysis.explanation,
      sourceTopic: analysis.sourceTopic,
      destinationTopic: analysis.destinationTopic,
      searchIntentCompatibility: analysis.searchIntentCompatibility,
    });
  }

  return {
    totalAudited: rows.length,
    flaggedCount: rows.filter((r) => r.flagged).length,
    rows,
  };
}
