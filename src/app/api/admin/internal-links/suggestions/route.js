import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import { evaluateSuggestionRowsAuthoritative, getInternalLinkSettings, getScoringConfig } from "@/lib/internalLinkingService";
import { MATCH_TYPES, MEDICAL_TOPIC_CLUSTERS, SEARCH_INTENTS } from "@/lib/internalLinkingRelevance.mjs";

export const dynamic = "force-dynamic";

const ALLOWED_FILTERS = new Set([
  "all_pending",
  "valid",
  "high_confidence",
  "recommended",
  "needs_review",
  "invalid",
  "not_validated",
  "pending",
  "applied",
  "rejected",
  "stale",
  "rolled_back",
  "all",
]);

const QUEUE_STATUS_FILTERS = new Set([
  "all_pending",
  "valid",
  "high_confidence",
  "recommended",
  "needs_review",
  "invalid",
  "not_validated",
]);

const LIGHT_SUGGESTION_SELECT = {
  id: true,
  sourcePageId: true,
  targetPageId: true,
  destinationId: true,
  ruleId: true,
  matchedPhrase: true,
  anchorText: true,
  location: true,
  relevance: true,
  status: true,
  createdAt: true,
  sourcePage: {
    select: { id: true, slug: true, h1Title: true, keywords: true, status: true, noindex: true },
  },
  targetPage: {
    select: {
      id: true,
      slug: true,
      h1Title: true,
      keywords: true,
      status: true,
      noindex: true,
      canonicalUrl: true,
      internalLinkMetric: { select: { inboundLinks: true } },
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
      isEligible: true,
      isPublished: true,
      isIndexable: true,
      validationStatus: true,
      httpStatus: true,
    },
  },
};

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const params = new URL(request.url).searchParams;
    const status = ALLOWED_FILTERS.has(params.get("status")) ? params.get("status") : "all_pending";
    const search = (params.get("q") || "").trim().slice(0, 120);
    const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
    const pageSize = Math.min(50, Math.max(1, Number.parseInt(params.get("pageSize") || "20", 10) || 20));
    const minScore = Number.parseInt(params.get("minScore") || "", 10);
    const sourcePageId = Number.parseInt(params.get("sourcePageId") || "", 10);
    const destinationId = Number.parseInt(params.get("destinationId") || "", 10);
    const topicFilter = (params.get("topic") || "all").trim();
    const intentFilter = (params.get("intent") || "all").trim();
    const matchTypeFilter = (params.get("matchType") || "all").trim();

    const rawCheckIds = (params.get("checkIds") || "")
      .split(",")
      .map((item) => Number.parseInt(item.trim(), 10))
      .filter((id) => Number.isInteger(id) && id > 0)
      .slice(0, 200);

    const baseSearchAndEntityWhere = {
      ...(Number.isInteger(sourcePageId) && sourcePageId > 0 ? { sourcePageId } : {}),
      ...(Number.isInteger(destinationId) && destinationId > 0 ? { destinationId } : {}),
      ...(search
        ? {
            OR: [
              { matchedPhrase: { contains: search, mode: "insensitive" } },
              { anchorText: { contains: search, mode: "insensitive" } },
              { sourcePage: { h1Title: { contains: search, mode: "insensitive" } } },
              { targetPage: { h1Title: { contains: search, mode: "insensitive" } } },
              { destination: { title: { contains: search, mode: "insensitive" } } },
              { destination: { path: { contains: search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [settings, scoringConfig, queueRawRows, archiveCountsRaw, inboundEdges, filterSourcesRaw, filterDestsRaw] = await Promise.all([
      getInternalLinkSettings(),
      getScoringConfig(),
      prisma.internalLinkSuggestion.findMany({
        where: { ...baseSearchAndEntityWhere, status: { in: ["pending", "needs_review", "invalid"] } },
        select: LIGHT_SUGGESTION_SELECT,
        orderBy: [{ relevance: "desc" }, { id: "desc" }],
        take: 1500,
      }),
      prisma.internalLinkSuggestion.groupBy({
        by: ["status"],
        where: baseSearchAndEntityWhere,
        _count: { id: true },
      }),
      prisma.internalLinkEdge.groupBy({
        by: ["destinationId"],
        where: { destinationId: { not: null } },
        _count: { sourcePageId: true },
      }),
      prisma.seoPage.findMany({
        where: { status: "published", noindex: false },
        select: { id: true, h1Title: true, slug: true },
        orderBy: { h1Title: "asc" },
      }),
      prisma.internalDestination.findMany({
        where: { suggestions: { some: {} } },
        select: { id: true, title: true, path: true },
        orderBy: { title: "asc" },
        take: 200,
      }),
    ]);

    const inboundByDestId = new Map(inboundEdges.map((e) => [e.destinationId, e._count?.sourcePageId ?? 0]));

    const { evaluatedRows: queueEvaluated } = await evaluateSuggestionRowsAuthoritative(queueRawRows, {
      settings,
      scoringConfig,
    });

    const matchesSemanticFilters = (entry) => {
      const auth = entry.authoritative;
      if (Number.isInteger(minScore) && minScore > 0 && (auth?.score ?? 0) < minScore) return false;
      if (topicFilter !== "all" && auth?.destinationTopic !== topicFilter) return false;
      if (intentFilter !== "all" && auth?.destinationIntent !== intentFilter) return false;
      if (matchTypeFilter !== "all" && auth?.matchType !== matchTypeFilter) return false;
      return true;
    };

    const serializeEntry = (entry) => {
      const { row, authoritative, analysis } = entry;
      const inboundCount =
        (row.destinationId ? inboundByDestId.get(row.destinationId) : null) ??
        row.targetPage?.internalLinkMetric?.inboundLinks ??
        0;
      return {
        ...row,
        analysis,
        authoritative,
        destinationInboundLinks: inboundCount,
      };
    };

    const queueFiltered = queueEvaluated.filter(matchesSemanticFilters);

    // Mutually exclusive counters across ALL matching pending queue DB records
    let highConfidenceCount = 0;
    let recommendedCount = 0;
    let manualReviewCount = 0;
    let invalidCount = 0;
    let notValidatedCount = 0;
    const validIds = [];
    const invalidIds = [];
    const uniqueSourcesSet = new Set();
    const uniqueDestsSet = new Set();

    for (const entry of queueFiltered) {
      const cls = entry.authoritative?.classification || "invalid";
      if (cls === "high_confidence") {
        highConfidenceCount += 1;
        validIds.push(entry.row.id);
      } else if (cls === "recommended") {
        recommendedCount += 1;
        validIds.push(entry.row.id);
      } else if (cls === "manual_review") {
        manualReviewCount += 1;
      } else if (cls === "not_validated") {
        notValidatedCount += 1;
      } else {
        invalidCount += 1;
        invalidIds.push(entry.row.id);
      }
      if (entry.row.sourcePageId) uniqueSourcesSet.add(entry.row.sourcePageId);
      if (entry.row.destinationId || entry.row.targetPageId) {
        uniqueDestsSet.add(entry.row.destinationId || entry.row.targetPageId);
      }
    }

    const totalPending = highConfidenceCount + recommendedCount + manualReviewCount + invalidCount + notValidatedCount;
    const validCount = highConfidenceCount + recommendedCount;

    let displayEntries = [];
    if (QUEUE_STATUS_FILTERS.has(status)) {
      displayEntries = queueFiltered.filter((entry) => {
        const cls = entry.authoritative?.classification || "invalid";
        if (status === "all_pending") return true;
        if (status === "valid") return cls === "high_confidence" || cls === "recommended";
        if (status === "needs_review") return cls === "manual_review";
        return cls === status;
      });
    } else if (status === "pending") {
      displayEntries = queueFiltered.filter((entry) => entry.row.status === "pending");
    } else {
      const archiveRows = await prisma.internalLinkSuggestion.findMany({
        where: { ...baseSearchAndEntityWhere, ...(status === "all" ? {} : { status }) },
        select: LIGHT_SUGGESTION_SELECT,
        orderBy: [{ relevance: "desc" }, { id: "desc" }],
        take: 1000,
      });
      const { evaluatedRows: archiveEvaluated } = await evaluateSuggestionRowsAuthoritative(archiveRows, {
        settings,
        scoringConfig,
      });
      displayEntries = archiveEvaluated.filter(matchesSemanticFilters);
    }

    // Sort valid/higher authoritative scores cleanly before lower invalid ones
    displayEntries.sort(
      (a, b) =>
        (b.authoritative?.score ?? 0) - (a.authoritative?.score ?? 0) ||
        b.row.id - a.row.id
    );

    const total = displayEntries.length;
    const pagedRows = displayEntries.slice((page - 1) * pageSize, page * pageSize).map(serializeEntry);

    const archiveCounts = Object.fromEntries((archiveCountsRaw || []).map((s) => [s.status, s._count?.id ?? 0]));

    let validSelectedIds;
    if (rawCheckIds.length) {
      const approvableSet = new Set(
        queueEvaluated.filter((e) => e.authoritative?.canApprove).map((e) => e.row.id)
      );
      validSelectedIds = rawCheckIds.filter((id) => approvableSet.has(id));
    }

    return NextResponse.json({
      rows: pagedRows,
      pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      summary: {
        totalPending,
        validCount,
        highConfidenceCount,
        recommendedCount,
        manualReviewCount,
        invalidCount,
        notValidatedCount,
        appliedCount: archiveCounts.applied ?? 0,
        rejectedCount: archiveCounts.rejected ?? 0,
        staleCount: archiveCounts.stale ?? 0,
        rolledBackCount: archiveCounts.rolled_back ?? 0,
        uniqueSourcesCount: uniqueSourcesSet.size,
        uniqueDestinationsCount: uniqueDestsSet.size,
      },
      actionableIds: {
        validIds: validIds.slice(0, 500),
        invalidIds: invalidIds.slice(0, 500),
      },
      filterOptions: {
        sources: filterSourcesRaw || [],
        destinations: filterDestsRaw || [],
        topics: MEDICAL_TOPIC_CLUSTERS,
        intents: SEARCH_INTENTS,
        matchTypes: MATCH_TYPES,
      },
      ...(validSelectedIds ? { validSelectedIds } : {}),
    });
  } catch (error) {
    return handleInternalLinkApiError("GET /api/admin/internal-links/suggestions", error, "Failed to load linking opportunities.");
  }
}
