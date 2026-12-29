import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import { getOrphanDestinationCoverageReport } from "@/lib/internalLinkingAlternatives";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isAdmin()) return unauthorized();
  try {
    const report = await getOrphanDestinationCoverageReport();
    return NextResponse.json(report);
  } catch (error) {
    return handleInternalLinkApiError(
      "GET /api/admin/internal-links/orphans/coverage-report",
      error,
      "Failed to generate orphan destination coverage report."
    );
  }
}
