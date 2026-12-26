import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";

export const dynamic = "force-dynamic";

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const params = new URL(request.url).searchParams;
    const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
    const pageSize = Math.min(50, Math.max(1, Number.parseInt(params.get("pageSize") || "20", 10) || 20));
    const [rows, total] = await Promise.all([
      prisma.internalLinkIssue.findMany({
        where: { status: "open" },
        include: { sourcePage: { select: { id: true, slug: true, h1Title: true } } },
        orderBy: { lastSeenAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.internalLinkIssue.count({ where: { status: "open" } }),
    ]);
    return NextResponse.json({ rows, pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } });
  } catch (error) {
    return handleInternalLinkApiError("GET /api/admin/internal-links/issues", error, "Failed to load broken-link reports.");
  }
}
