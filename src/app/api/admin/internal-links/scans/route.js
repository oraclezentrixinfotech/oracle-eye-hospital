import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { createCategoryInternalLinkScan } from "@/lib/internalLinkingOrphans";
import { createInternalLinkScan } from "@/lib/internalLinkingService";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isAdmin()) return unauthorized();
  try {
    const scans = await prisma.internalLinkScan.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
    });
    return NextResponse.json(scans);
  } catch (error) {
    return handleInternalLinkApiError("GET /api/admin/internal-links/scans", error, "Failed to load scan history.");
  }
}

export async function POST(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid scan request." }, { status: 400 });
    }
    const categoryId = typeof body.categoryId === "string" ? body.categoryId.trim() : "";
    if (categoryId && categoryId !== "all") {
      const result = await createCategoryInternalLinkScan(categoryId);
      const statusCode = result.mode === "category_directory_refresh" ? 200 : 201;
      return NextResponse.json(result, { status: statusCode });
    }
    const scan = await createInternalLinkScan({
      pageIds: body.pageIds === undefined ? null : body.pageIds,
      automatic: false,
    });
    return NextResponse.json(scan, { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
    if (
      error?.message?.includes("Select between") ||
      error?.message?.includes("Page selection") ||
      error?.message?.includes("Unknown medical category") ||
      error?.message?.includes("Select a specific medical category")
    ) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error?.message?.includes("already running")) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return handleInternalLinkApiError("POST /api/admin/internal-links/scans", error, "Failed to start internal link scan.");
  }
}
