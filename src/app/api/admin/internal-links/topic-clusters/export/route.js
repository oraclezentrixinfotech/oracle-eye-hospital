import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import { queryTopicClusters } from "@/lib/topicClustersService";
import { SITE_URL } from "@/lib/siteUrl";

export const dynamic = "force-dynamic";

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const params = new URL(request.url).searchParams;
    const categoryId = (params.get("categoryId") || "all").trim();
    const subcategory = (params.get("subcategory") || "all").trim();
    const pageType = (params.get("pageType") || "all").trim();
    const orphanStatus = (params.get("orphanStatus") || "all").trim();
    const searchIntent = (params.get("searchIntent") || "all").trim();
    const role = (params.get("role") || "all").trim();
    const search = (params.get("q") || "").trim().slice(0, 120);
    const format = params.get("format") === "csv" ? "csv" : "xlsx";

    const data = await queryTopicClusters({
      categoryId,
      subcategory,
      pageType,
      orphanStatus,
      searchIntent,
      role,
      search,
      exportAll: true,
    });

    const catNameById = new Map((data.categories || []).map((c) => [c.id, c.name]));
    const exportedAt = new Date().toISOString();

    const rows = (data.pages || []).map((p) => {
      const primaryKw = String(p.keywords || "").split(/[,;\n]+/)[0]?.trim() || "";
      const secNames = (p.secondaryCategories || []).map((id) => catNameById.get(id) || id).join(", ");
      const url = p.canonicalUrl || (p.path === "/" ? SITE_URL : `${SITE_URL}${p.path}`);
      return {
        PageTitle: p.title || "",
        PageURL: url,
        PageType: p.pageType || "",
        PrimaryCategory: p.primaryCategoryName || "Uncategorized",
        SecondaryCategories: secNames || "—",
        Subcategory: p.subcategory || "—",
        PrimaryKeyword: primaryKw || "—",
        MedicalCondition: p.medicalCondition || "—",
        TreatmentType: p.treatmentType || "—",
        DiagnosticProcedure: p.diagnosticProcedure || "—",
        Location: p.location || "—",
        SearchIntent: p.searchIntent || "",
        ClusterRole: p.clusterRole || "",
        PillarPage: p.pillarPageTitle ? `${p.pillarPageTitle} (${p.pillarPagePath})` : "—",
        IncomingLinks: p.inboundLinks ?? 0,
        OutgoingLinks: p.outboundLinks ?? "Not scanned",
        OrphanStatus: p.orphanStatus?.label || "",
        AvailableOpportunities: p.validOpportunitiesCount ?? 0,
        RecommendedAction: p.recommendedAction || "",
        ClassificationConfidence: `${p.confidence ?? 0}% (${p.confidenceLevel || "uncertain"}${p.manualOverride ? " · Locked" : ""})`,
      };
    });

    const sheet = XLSX.utils.json_to_sheet(
      rows.length
        ? rows
        : [
            {
              PageTitle: "No matching pages",
              PageURL: "",
              PageType: "",
              PrimaryCategory: "",
              SecondaryCategories: "",
              Subcategory: "",
              PrimaryKeyword: "",
              MedicalCondition: "",
              TreatmentType: "",
              DiagnosticProcedure: "",
              Location: "",
              SearchIntent: "",
              ClusterRole: "",
              PillarPage: "",
              IncomingLinks: "",
              OutgoingLinks: "",
              OrphanStatus: "",
              AvailableOpportunities: "",
              RecommendedAction: "",
              ClassificationConfidence: "",
            },
          ]
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, "TopicClusters");

    if (format === "csv") {
      const csv = XLSX.utils.sheet_to_csv(sheet);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="oracle-topic-clusters-${categoryId}-${exportedAt.slice(0, 10)}.csv"`,
          "X-Export-Count": String(rows.length),
          "X-Export-Timestamp": exportedAt,
        },
      });
    }

    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="oracle-topic-clusters-${categoryId}-${exportedAt.slice(0, 10)}.xlsx"`,
        "X-Export-Count": String(rows.length),
        "X-Export-Timestamp": exportedAt,
      },
    });
  } catch (error) {
    return handleInternalLinkApiError(
      "GET /api/admin/internal-links/topic-clusters/export",
      error,
      "Failed to export topic clusters."
    );
  }
}

