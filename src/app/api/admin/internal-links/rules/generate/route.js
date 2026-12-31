import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import {
  commitGeneratedKeywordRules,
  exportGeneratedKeywordCandidates,
  generateKeywordRuleCandidates,
  revalidateKeywordRuleCandidates,
} from "@/lib/internalLinkingKeywordGenerator";

export const dynamic = "force-dynamic";

export async function POST(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const body = await request.json().catch(() => ({}));
    const mode = String(body?.mode || "preview").trim();

    if (mode === "preview") {
      const result = await generateKeywordRuleCandidates({
        scope: body?.scope || "missing_all",
        categoryIds: Array.isArray(body?.categoryIds) ? body.categoryIds : body?.categoryId ? [body.categoryId] : [],
        destinationIds: Array.isArray(body?.destinationIds) ? body.destinationIds : [],
        destinationKeys: Array.isArray(body?.destinationKeys) ? body.destinationKeys : [],
        limit: body?.limit ? Number(body.limit) : 400,
      });
      return NextResponse.json({ mode: "preview", ...result });
    }

    if (mode === "revalidate") {
      if (!Array.isArray(body?.rows)) {
        return NextResponse.json({ error: "Expected rows array for revalidation." }, { status: 400 });
      }
      const res = await revalidateKeywordRuleCandidates(body.rows, {
        scope: body?.scope || "missing_all",
        categoryIds: Array.isArray(body?.categoryIds) ? body.categoryIds : body?.categoryId ? [body.categoryId] : [],
        destinationIds: Array.isArray(body?.destinationIds) ? body.destinationIds : [],
        destinationKeys: Array.isArray(body?.destinationKeys) ? body.destinationKeys : [],
        limit: body?.limit ? Number(body.limit) : 400,
      });
      return NextResponse.json({ mode: "revalidate", ...res });
    }

    if (mode === "commit") {
      if (!Array.isArray(body?.rows) || !body.rows.length) {
        return NextResponse.json({ error: "Select at least one generated keyword mapping to save." }, { status: 400 });
      }
      if (body.rows.length > 1000) {
        return NextResponse.json({ error: "Activation is limited to 1,000 mappings per batch." }, { status: 400 });
      }
      const res = await commitGeneratedKeywordRules(body.rows, {
        allowSemanticReview: Boolean(body.allowSemanticReview ?? body.allowConflicts),
      });
      if (!res.ok) {
        return NextResponse.json(res, { status: 422 });
      }
      return NextResponse.json({ mode: "commit", ...res });
    }

    if (mode === "export") {
      let rows = Array.isArray(body?.rows) ? body.rows : null;
      if (rows) {
        const reval = await revalidateKeywordRuleCandidates(rows);
        rows = reval.candidates;
      } else {
        rows = (
          await generateKeywordRuleCandidates({
            scope: body?.scope || "missing_all",
            categoryIds: Array.isArray(body?.categoryIds) ? body.categoryIds : [],
          })
        ).candidates;
      }
      const format = body?.format === "csv" ? "csv" : "xlsx";
      const file = exportGeneratedKeywordCandidates(rows, format);
      return new NextResponse(file.buffer, {
        status: 200,
        headers: {
          "Content-Type": file.contentType,
          "Content-Disposition": `attachment; filename="oracle-eye-generated-keyword-rules.${file.ext}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json({ error: "Invalid generator mode." }, { status: 400 });
  } catch (error) {
    return handleInternalLinkApiError(
      "POST /api/admin/internal-links/rules/generate",
      error,
      "Failed to process keyword generator request."
    );
  }
}
