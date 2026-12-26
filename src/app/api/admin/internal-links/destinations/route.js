import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { queryDestinations } from "@/lib/internalLinkingDestinations";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";

export const dynamic = "force-dynamic";

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const params = new URL(request.url).searchParams;
    const search = params.get("search") || "";
    const category = params.get("category") || "all";
    const eligibleOnly = params.get("eligibleOnly") !== "false";
    const needsReview = params.get("needsReview") || "all";
    const includeIdsRaw = params.get("includeIds") || "";
    const includeIds = includeIdsRaw
      .split(",")
      .map((item) => Number.parseInt(item.trim(), 10))
      .filter((num) => Number.isInteger(num) && num > 0);
    const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(params.get("pageSize") || "25", 10) || 25));

    const data = await queryDestinations({
      search,
      category,
      eligibleOnly,
      needsReview,
      includeIds,
      page,
      pageSize,
    });

    return NextResponse.json(data);
  } catch (error) {
    return handleInternalLinkApiError(
      "GET /api/admin/internal-links/destinations",
      error,
      "Failed to load unified destination registry."
    );
  }
}
