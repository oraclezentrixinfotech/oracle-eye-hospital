import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import { evaluateSuggestionRowsAuthoritative, getInternalLinkSettings, getScoringConfig } from "@/lib/internalLinkingService";
import { SITE_URL } from "@/lib/siteUrl";

export const dynamic = "force-dynamic";

const ALLOWED_FILTERS = new Set([
  "invalid",
  "all_pending",
  "valid",
  "high_confidence",
  "recommended",
  "needs_review",
  "not_validated",
  "rejected",
  "stale",
  "all",
]);

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const params = new URL(request.url).searchParams;
    const status = ALLOWED_FILTERS.has(params.get("status")) ? params.get("status") : "invalid";
    const format = params.get("format") === "csv" ? "csv" : "xlsx";
    const search = (params.get("q") || "").trim().slice(0, 120);
    const minScore = Number.parseInt(params.get("minScore") || "", 10);
    const sourcePageId = Number.parseInt(params.get("sourcePageId") || "", 10);
    const destinationId = Number.parseInt(params.get("destinationId") || "", 10);
    const topicFilter = (params.get("topic") || "all").trim();
    const intentFilter = (params.get("intent") || "all").trim();
    const matchTypeFilter = (params.get("matchType") || "all").trim();

    const baseWhere = {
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
      ...(status === "rejected" || status === "stale"
        ? { status }
        : status === "all"
        ? {}
        : { status: { in: ["pending", "needs_review", "invalid"] } }),
    };

    const [settings, scoringConfig, rawRows] = await Promise.all([
      getInternalLinkSettings(),
      getScoringConfig(),
      prisma.internalLinkSuggestion.findMany({
        where: baseWhere,
        include: {
          sourcePage: { select: { id: true, slug: true, h1Title: true, keywords: true, status: true, noindex: true } },
          targetPage: { select: { id: true, slug: true, h1Title: true, keywords: true, status: true, noindex: true, canonicalUrl: true } },
          destination: { select: { id: true, path: true, slug: true, title: true, canonicalUrl: true, keywords: true, category: true, sourceType: true, isEligible: true, isPublished: true, isIndexable: true, validationStatus: true, httpStatus: true } },
        },
        orderBy: [{ relevance: "asc" }, { id: "asc" }],
      }),
    ]);

    const { evaluatedRows } = await evaluateSuggestionRowsAuthoritative(rawRows, { settings, scoringConfig });

    const filtered = evaluatedRows.filter((entry) => {
      const auth = entry.authoritative;
      if (Number.isInteger(minScore) && minScore > 0 && (auth?.score ?? 0) < minScore) return false;
      if (topicFilter !== "all" && auth?.destinationTopic !== topicFilter) return false;
      if (intentFilter !== "all" && auth?.destinationIntent !== intentFilter) return false;
      if (matchTypeFilter !== "all" && auth?.matchType !== matchTypeFilter) return false;

      const cls = auth?.classification || "invalid";
      if (status === "valid") return cls === "high_confidence" || cls === "recommended";
      if (status === "needs_review") return cls === "manual_review";
      if (["high_confidence", "recommended", "invalid", "not_validated"].includes(status)) return cls === status;
      return true;
    });

    const exportedAt = new Date().toISOString();
    const exportRows = filtered.map(({ row, authoritative }) => {
      const destTitle = row.destination?.title || row.targetPage?.h1Title || "";
      const destUrl =
        row.destination?.canonicalUrl ||
        row.targetPage?.canonicalUrl ||
        (row.destination?.path ? `${SITE_URL}${row.destination.path}` : row.targetPage?.slug ? `${SITE_URL}/${row.targetPage.slug}` : "");
      return {
        SuggestionID: row.id,
        SourceTitle: row.sourcePage?.h1Title || "",
        SourceURL: row.sourcePage?.slug ? `${SITE_URL}/${row.sourcePage.slug}` : "",
        AnchorText: row.anchorText,
        MatchedPhrase: row.matchedPhrase,
        DestinationTitle: destTitle,
        DestinationURL: destUrl,
        RelevanceScore: authoritative?.score ?? 0,
        Classification: authoritative?.badgeLabel || authoritative?.classification || row.status,
        DBStatus: row.status,
        CanApprove: authoritative?.canApprove ? "Yes" : "No",
        SourceTopic: authoritative?.sourceTopic || "",
        DestinationTopic: authoritative?.destinationTopic || "",
        DestinationIntent: authoritative?.destinationIntent || "",
        BlockingOrRejectionReason: authoritative?.blockingReason || authoritative?.rejectionReason || authoritative?.explanation || "",
      };
    });

    const sheet = XLSX.utils.json_to_sheet(
      exportRows.length
        ? exportRows
        : [
            {
              SuggestionID: "",
              SourceTitle: "No matching suggestions found",
              SourceURL: "",
              AnchorText: "",
              MatchedPhrase: "",
              DestinationTitle: "",
              DestinationURL: "",
              RelevanceScore: "",
              Classification: "",
              DBStatus: "",
              CanApprove: "",
              SourceTopic: "",
              DestinationTopic: "",
              DestinationIntent: "",
              BlockingOrRejectionReason: "",
            },
          ]
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, "Suggestions");

    if (format === "csv") {
      const csv = XLSX.utils.sheet_to_csv(sheet);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="oracle-internal-link-${status}-opportunities-${exportedAt.slice(0, 10)}.csv"`,
          "X-Export-Count": String(exportRows.length),
          "X-Export-Timestamp": exportedAt,
        },
      });
    }

    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="oracle-internal-link-${status}-opportunities-${exportedAt.slice(0, 10)}.xlsx"`,
        "X-Export-Count": String(exportRows.length),
        "X-Export-Timestamp": exportedAt,
      },
    });
  } catch (error) {
    return handleInternalLinkApiError("GET /api/admin/internal-links/suggestions/export", error, "Failed to export suggestions.");
  }
}
