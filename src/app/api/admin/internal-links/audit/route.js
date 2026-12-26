import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isAdmin()) return unauthorized();
  try {
    const records = await prisma.internalLinkAudit.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    const pageIds = [...new Set(records.map((record) => record.sourcePageId))];
    const pages = await prisma.seoPage.findMany({
      where: { id: { in: pageIds } },
      select: { id: true, slug: true, h1Title: true },
    });
    const byId = new Map(pages.map((page) => [page.id, page]));
    return NextResponse.json(records.map((record) => ({
      id: record.id,
      sourcePageId: record.sourcePageId,
      page: byId.get(record.sourcePageId) || null,
      operation: record.operation,
      rolledBackAt: record.rolledBackAt,
      createdAt: record.createdAt,
      suggestionCount: Array.isArray(record.suggestionIds) ? record.suggestionIds.length : 0,
    })));
  } catch (error) {
    return handleInternalLinkApiError("GET /api/admin/internal-links/audit", error, "Failed to load change history.");
  }
}
