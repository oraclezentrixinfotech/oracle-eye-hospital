import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import { auditAppliedInternalLinks } from "@/lib/internalLinkingService";

export const dynamic = "force-dynamic";

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const params = new URL(request.url).searchParams;
    const limit = Number.parseInt(params.get("limit") || "200", 10) || 200;
    const report = await auditAppliedInternalLinks({ limit });
    return NextResponse.json(report);
  } catch (error) {
    return handleInternalLinkApiError(
      "GET /api/admin/internal-links/audit/review",
      error,
      "Failed to run read-only audit of applied links."
    );
  }
}
