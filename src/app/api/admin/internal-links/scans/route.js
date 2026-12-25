import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { createInternalLinkScan } from "@/lib/internalLinkingService";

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
    console.error("GET /api/admin/internal-links/scans error:", error?.message || error);
    return NextResponse.json({ error: "Failed to load scan history." }, { status: 500 });
  }
}

export async function POST(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid scan request." }, { status: 400 });
    }
    const scan = await createInternalLinkScan({
      pageIds: body.pageIds === undefined ? null : body.pageIds,
      automatic: false,
    });
    return NextResponse.json(scan, { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
    if (error?.message?.includes("Select between") || error?.message?.includes("Page selection")) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error?.message?.includes("already running")) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("POST /api/admin/internal-links/scans error:", error?.message || error);
    return NextResponse.json({ error: "Failed to start internal link scan." }, { status: 500 });
  }
}
