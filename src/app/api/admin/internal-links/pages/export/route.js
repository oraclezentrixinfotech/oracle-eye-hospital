import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import { buildOrphanPagesWorkbookBuffer } from "@/lib/internalLinkingOrphanExport";

export const dynamic = "force-dynamic";

const ALLOWED_HEALTH = new Set(["all", "orphan", "low", "moderate", "well", "zero_outbound"]);
const ALLOWED_STATUS = new Set(["published", "draft", "all"]);
const ALLOWED_SORT = new Set(["priority", "inbound_asc", "inbound_desc", "outbound_asc", "updated_desc"]);

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const params = new URL(request.url).searchParams;
    const format = params.get("format") === "csv" ? "csv" : "xlsx";
    const search = (params.get("q") || "").trim().slice(0, 120);
    const status = ALLOWED_STATUS.has(params.get("status")) ? params.get("status") : "published";
    const linkHealth = ALLOWED_HEALTH.has(params.get("linkHealth")) ? params.get("linkHealth") : "orphan";
    const pageType = (params.get("pageType") || "all").trim().slice(0, 32);
    const categoryId = (params.get("categoryId") || "all").trim().slice(0, 64);
    const sort = ALLOWED_SORT.has(params.get("sort")) ? params.get("sort") : "priority";

    const file = await buildOrphanPagesWorkbookBuffer(
      { search, status, linkHealth, pageType, categoryId, sort },
      format
    );

    const dateStamp = new Date().toISOString().slice(0, 10);
    return new NextResponse(file.buffer, {
      status: 200,
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="oracle-orphan-pages-${dateStamp}.${file.ext}"`,
        "X-Export-Count": String(file.exportedCount ?? 0),
        "X-Export-Timestamp": String(file.exportedAt || new Date().toISOString()),
        "Access-Control-Expose-Headers": "X-Export-Count, X-Export-Timestamp",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleInternalLinkApiError(
      "GET /api/admin/internal-links/pages/export",
      error,
      "Failed to export orphan pages report."
    );
  }
}
