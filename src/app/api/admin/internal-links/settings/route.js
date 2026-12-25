import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { getInternalLinkSettings } from "@/lib/internalLinkingService";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isAdmin()) return unauthorized();
  try {
    return NextResponse.json(await getInternalLinkSettings());
  } catch (error) {
    console.error("GET /api/admin/internal-links/settings error:", error?.message || error);
    return NextResponse.json({ error: "Failed to load linking settings." }, { status: 500 });
  }
}

export async function PUT(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid settings request." }, { status: 400 });
    }
    const maxLinksPerPage = Number(body.maxLinksPerPage);
    const relevanceThreshold = Number(body.relevanceThreshold);
    const batchSize = Number(body.batchSize);
    if (!Number.isInteger(maxLinksPerPage) || maxLinksPerPage < 1 || maxLinksPerPage > 30) {
      return NextResponse.json({ error: "Maximum links per page must be from 1 to 30." }, { status: 400 });
    }
    if (!Number.isFinite(relevanceThreshold) || relevanceThreshold < 0.3 || relevanceThreshold > 0.98) {
      return NextResponse.json({ error: "Relevance threshold must be from 0.30 to 0.98." }, { status: 400 });
    }
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) {
      return NextResponse.json({ error: "Scan batch size must be from 1 to 100." }, { status: 400 });
    }
    const settings = await prisma.internalLinkSettings.upsert({
      where: { id: 1 },
      update: { maxLinksPerPage, relevanceThreshold, batchSize },
      create: { id: 1, maxLinksPerPage, relevanceThreshold, batchSize },
    });
    return NextResponse.json(settings);
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
    console.error("PUT /api/admin/internal-links/settings error:", error?.message || error);
    return NextResponse.json({ error: "Failed to save linking settings." }, { status: 500 });
  }
}
