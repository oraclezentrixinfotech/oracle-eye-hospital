import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import { enrichSuggestionWithAnalysis, getScoringConfig } from "@/lib/internalLinkingService";
import { MATCH_TYPES, MEDICAL_TOPIC_CLUSTERS, SEARCH_INTENTS } from "@/lib/internalLinkingRelevance.mjs";

export const dynamic = "force-dynamic";
const STATUSES = new Set(["pending", "needs_review", "invalid", "applied", "rejected", "stale", "rolled_back", "all"]);

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const params = new URL(request.url).searchParams;
    const status = STATUSES.has(params.get("status")) ? params.get("status") : "pending";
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

    const where = {
      ...(status === "all" ? {} : { status }),
      ...(Number.isInteger(minScore) && minScore > 0 ? { relevance: { gte: minScore / 100 } } : {}),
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

    const semanticFilterActive =
      (topicFilter && topicFilter !== "all") ||
      (intentFilter && intentFilter !== "all") ||
      (matchTypeFilter && matchTypeFilter !== "all");

    const [scoringConfig, allMatchingRows, pendingCheckRows, inboundEdges] = await Promise.all([
      getScoringConfig(),
      prisma.internalLinkSuggestion.findMany({
        where,
        select: {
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
            select: { id: true, slug: true, h1Title: true, keywords: true, status: true, noindex: true, sections: true, faqs: true },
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
            },
          },
        },
        orderBy: [{ relevance: "desc" }, { id: "desc" }],
        ...(semanticFilterActive ? { take: 500 } : { skip: (page - 1) * pageSize, take: pageSize }),
      }),
      rawCheckIds.length
        ? prisma.internalLinkSuggestion.findMany({
            where: { id: { in: rawCheckIds }, status: { in: ["pending", "needs_review"] } },
            select: { id: true },
          })
        : Promise.resolve(null),
      prisma.internalLinkEdge.groupBy({
        by: ["destinationId"],
        where: { destinationId: { not: null } },
        _count: { sourcePageId: true },
      }),
    ]);

    const inboundByDestId = new Map(inboundEdges.map((e) => [e.destinationId, e._count?.sourcePageId ?? 0]));

    const sourceOptionsMap = new Map();
    const destOptionsMap = new Map();
    let enrichedRows = allMatchingRows.map((row) => {
      if (row.sourcePage) {
        sourceOptionsMap.set(row.sourcePageId, { id: row.sourcePageId, title: row.sourcePage.h1Title, slug: row.sourcePage.slug });
      }
      if (row.destination) {
        destOptionsMap.set(row.destination.id, { id: row.destination.id, title: row.destination.title, path: row.destination.path });
      }
      const analysis = enrichSuggestionWithAnalysis(row, {
        fullSource: row.sourcePage,
        scoringConfig,
      });
      const inboundCount =
        (row.destinationId ? inboundByDestId.get(row.destinationId) : null) ??
        row.targetPage?.internalLinkMetric?.inboundLinks ??
        0;
      // Strip heavy sections/faqs before serializing to client
      const { sections: _s, faqs: _f, ...lightSourcePage } = row.sourcePage || {};
      return {
        ...row,
        sourcePage: lightSourcePage,
        analysis,
        destinationInboundLinks: inboundCount,
      };
    });

    if (semanticFilterActive) {
      enrichedRows = enrichedRows.filter((row) => {
        if (topicFilter !== "all" && row.analysis?.destinationTopic !== topicFilter) return false;
        if (intentFilter !== "all" && row.analysis?.destinationIntent !== intentFilter) return false;
        if (matchTypeFilter !== "all" && row.analysis?.matchType !== matchTypeFilter) return false;
        return true;
      });
    }

    const total = semanticFilterActive
      ? enrichedRows.length
      : await prisma.internalLinkSuggestion.count({ where });

    const pagedRows = semanticFilterActive
      ? enrichedRows.slice((page - 1) * pageSize, page * pageSize)
      : enrichedRows;

    // Lightweight aggregate summary across the active filtered query
    const [statusCounts, distinctSources, distinctDests, filterSourcesRaw, filterDestsRaw] = await Promise.all([
      prisma.internalLinkSuggestion.groupBy({
        by: ["status"],
        _count: { id: true },
      }),
      prisma.internalLinkSuggestion.findMany({
        where,
        select: { sourcePageId: true },
        distinct: ["sourcePageId"],
      }),
      prisma.internalLinkSuggestion.findMany({
        where,
        select: { destinationId: true, targetPageId: true },
        distinct: ["destinationId", "targetPageId"],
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
        take: 150,
      }),
    ]);

    const countByStatus = Object.fromEntries((statusCounts || []).map((s) => [s.status, s._count?.id ?? 0]));

    return NextResponse.json({
      rows: pagedRows,
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      summary: {
        highConfidenceCount: countByStatus.pending ?? 0,
        manualReviewCount: countByStatus.needs_review ?? 0,
        invalidCount: countByStatus.invalid ?? 0,
        appliedCount: countByStatus.applied ?? 0,
        rejectedCount: countByStatus.rejected ?? 0,
        uniqueSourcesCount: semanticFilterActive
          ? new Set(enrichedRows.map((r) => r.sourcePageId)).size
          : distinctSources.length,
        uniqueDestinationsCount: semanticFilterActive
          ? new Set(enrichedRows.map((r) => r.destinationId || r.targetPageId)).size
          : distinctDests.length,
      },
      filterOptions: {
        sources: filterSourcesRaw || Array.from(sourceOptionsMap.values()),
        destinations: filterDestsRaw || Array.from(destOptionsMap.values()),
        topics: MEDICAL_TOPIC_CLUSTERS,
        intents: SEARCH_INTENTS,
        matchTypes: MATCH_TYPES,
      },
      ...(pendingCheckRows ? { validSelectedIds: pendingCheckRows.map((row) => row.id) } : {}),
    });
  } catch (error) {
    return handleInternalLinkApiError("GET /api/admin/internal-links/suggestions", error, "Failed to load linking opportunities.");
  }
}
