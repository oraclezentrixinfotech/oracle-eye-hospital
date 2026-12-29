import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import { getTopicClusterMapData } from "@/lib/topicClustersService";

export const dynamic = "force-dynamic";

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const params = new URL(request.url).searchParams;
    const categoryId = (params.get("categoryId") || "cataract").trim();
    const statusFilter = (params.get("status") || "all").trim();
    const data = await getTopicClusterMapData({ categoryId, statusFilter });
    return NextResponse.json(data);
  } catch (error) {
    return handleInternalLinkApiError(
      "GET /api/admin/internal-links/topic-clusters/map",
      error,
      "Failed to build topic cluster map."
    );
  }
}

