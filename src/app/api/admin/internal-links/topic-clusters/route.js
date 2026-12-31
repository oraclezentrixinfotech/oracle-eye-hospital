import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import {
  assignPagesToTopicCategory,
  createTopicCategory,
  createTopicSubcategory,
  exportCategorySourceDiagnostics,
  findCategorySources,
  generateCategorySourceOpportunities,
  mergeTopicCategories,
  queryTopicClusters,
  runAutomaticTopicClassification,
  setCategoryPillarPage,
  updateTopicCategory,
  validateCategorySourceMatches,
} from "@/lib/topicClustersService";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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
    const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(params.get("pageSize") || "25", 10) || 25));
    const includeDiagnostics = params.get("diagnostics") === "1";

    const result = await queryTopicClusters({
      categoryId,
      subcategory,
      pageType,
      orphanStatus,
      searchIntent,
      role,
      search,
      page,
      pageSize,
      includeDiagnostics,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleInternalLinkApiError(
      "GET /api/admin/internal-links/topic-clusters",
      error,
      "Failed to load medical topic clusters."
    );
  }
}

export async function POST(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || "").trim();

    if (action === "auto_classify") {
      const result = await runAutomaticTopicClassification({
        overwriteManual: Boolean(body?.overwriteManual),
      });
      return NextResponse.json(result);
    }

    if (action === "create_category") {
      const created = await createTopicCategory({
        name: body?.name,
        description: body?.description,
        color: body?.color,
        subcategories: body?.subcategories,
      });
      return NextResponse.json(created, { status: 201 });
    }

    if (action === "update_category") {
      const updated = await updateTopicCategory({
        id: body?.id,
        name: body?.name,
        description: body?.description,
        color: body?.color,
        subcategories: body?.subcategories,
      });
      return NextResponse.json(updated);
    }

    if (action === "create_subcategory") {
      const created = await createTopicSubcategory({
        categoryId: body?.categoryId,
        subcategoryName: body?.subcategoryName,
      });
      return NextResponse.json(created, { status: 201 });
    }

    if (action === "merge_categories") {
      const merged = await mergeTopicCategories({
        sourceCategoryId: body?.sourceCategoryId,
        targetCategoryId: body?.targetCategoryId,
      });
      return NextResponse.json(merged);
    }

    if (action === "assign_pages") {
      const updated = await assignPagesToTopicCategory({
        pagePaths: body?.pagePaths,
        primaryCategory: body?.primaryCategory,
        secondaryCategories: body?.secondaryCategories,
        subcategory: body?.subcategory,
        medicalCondition: body?.medicalCondition,
        treatmentType: body?.treatmentType,
        diagnosticProcedure: body?.diagnosticProcedure,
        location: body?.location,
        clusterRole: body?.clusterRole,
        searchIntent: body?.searchIntent,
      });
      return NextResponse.json(updated);
    }

    if (action === "set_pillar") {
      const result = await setCategoryPillarPage({
        categoryId: body?.categoryId,
        pagePath: body?.pagePath,
      });
      return NextResponse.json(result);
    }

    if (action === "find_category_sources") {
      const result = await findCategorySources({
        categoryId: body?.categoryId || null,
        allCategories: Boolean(body?.allCategories),
        offset: body?.offset ? Number(body.offset) : 0,
        batchSize: body?.batchSize ? Number(body.batchSize) : 2,
        orphanOffset: body?.orphanOffset ? Number(body.orphanOffset) : 0,
        orphanBatchSize: body?.orphanBatchSize ? Number(body.orphanBatchSize) : 15,
      });
      return NextResponse.json(result);
    }

    if (action === "validate_category_sources") {
      const result = await validateCategorySourceMatches({
        matches: Array.isArray(body?.matches) ? body.matches : [],
      });
      return NextResponse.json(result);
    }

    if (action === "generate_category_opportunities") {
      if (!Array.isArray(body?.matches) || !body.matches.length) {
        return NextResponse.json({ error: "Select at least one validated source match to generate opportunities." }, { status: 400 });
      }
      const result = await generateCategorySourceOpportunities({
        matches: body.matches,
        categoryId: body?.categoryId || null,
      });
      return NextResponse.json(result);
    }

    if (action === "export_category_sources") {
      const format = body?.format === "csv" ? "csv" : "xlsx";
      const file = exportCategorySourceDiagnostics({
        results: Array.isArray(body?.results) ? body.results : [],
        summary: body?.summary || null,
        format,
      });
      return new NextResponse(file.buffer, {
        status: 200,
        headers: {
          "Content-Type": file.contentType,
          "Content-Disposition": `attachment; filename="oracle-eye-source-discovery.${file.ext}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json({ error: "Unknown topic cluster action." }, { status: 400 });
  } catch (error) {
    const msg = String(error?.message || "");
    const isClientValidation =
      error?.statusCode === 422 ||
      (!(error instanceof TypeError) &&
        !error?.code &&
        !/Cannot read properties/i.test(msg) &&
        /must be|already exists|not found|cannot be selected|cannot merge|cannot set|duplicate alias|not eligible|choose two|select at least|non-canonical|unpublished|noindex|broken|missing/i.test(msg));
    if (isClientValidation) {
      return NextResponse.json({ error: msg }, { status: 422 });
    }
    return handleInternalLinkApiError(
      "POST /api/admin/internal-links/topic-clusters",
      error,
      "Failed to update medical topic clusters."
    );
  }
}

