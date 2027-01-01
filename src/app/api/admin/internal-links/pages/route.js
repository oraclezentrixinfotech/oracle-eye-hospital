import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import { queryOrphanDirectory } from "@/lib/internalLinkingOrphans";

export const dynamic = "force-dynamic";

const ALLOWED_HEALTH = new Set(["all", "orphan", "low", "moderate", "well", "zero_outbound"]);
const ALLOWED_STATUS = new Set(["published", "draft", "all"]);
const ALLOWED_SORT = new Set(["priority", "inbound_asc", "inbound_desc", "outbound_asc", "updated_desc"]);

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const params = new URL(request.url).searchParams;
    const search = (params.get("q") || "").trim().slice(0, 120);
    const status = ALLOWED_STATUS.has(params.get("status")) ? params.get("status") : "published";
    const linkHealth = ALLOWED_HEALTH.has(params.get("linkHealth")) ? params.get("linkHealth") : "all";
    const pageType = (params.get("pageType") || "all").trim().slice(0, 32);
    const categoryId = (params.get("categoryId") || "all").trim().slice(0, 64);
    const sort = ALLOWED_SORT.has(params.get("sort")) ? params.get("sort") : "priority";
    const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(params.get("pageSize") || "20", 10) || 20));
    const forceRefresh = params.get("refresh") === "1";

    const data = await queryOrphanDirectory({
      search,
      status,
      linkHealth,
      pageType,
      categoryId,
      sort,
      page,
      pageSize,
      forceRefresh,
    });
    return NextResponse.json(data);
  } catch (error) {
    return handleInternalLinkApiError("GET /api/admin/internal-links/pages", error, "Failed to load pages.");
  }
}
