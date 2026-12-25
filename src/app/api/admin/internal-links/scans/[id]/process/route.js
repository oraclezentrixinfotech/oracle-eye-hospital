import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { processInternalLinkScanBatch } from "@/lib/internalLinkingService";

export const dynamic = "force-dynamic";

export async function POST(request, { params }) {
  if (!isAdmin()) return unauthorized();
  const id = Number(params?.id);
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: "Invalid scan ID." }, { status: 400 });
  try {
    const result = await processInternalLinkScanBatch(id);
    return NextResponse.json(result);
  } catch (error) {
    console.error(`POST /api/admin/internal-links/scans/${id}/process error:`, error?.message || error);
    return NextResponse.json({ error: error?.message || "Failed to process scan batch." }, { status: 500 });
  }
}
