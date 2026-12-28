import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";

export const dynamic = "force-dynamic";
const STATUSES = new Set(["pending", "applied", "rejected", "stale", "rolled_back", "all"]);

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const params = new URL(request.url).searchParams;
    const status = STATUSES.has(params.get("status")) ? params.get("status") : "pending";
    const search = (params.get("q") || "").trim().slice(0, 120);
    const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
    const pageSize = Math.min(50, Math.max(1, Number.parseInt(params.get("pageSize") || "20", 10) || 20));
    const where = {
      ...(status === "all" ? {} : { status }),
      ...(search
        ? {
            OR: [
              { matchedPhrase: { contains: search, mode: "insensitive" } },
              { anchorText: { contains: search, mode: "insensitive" } },
              { sourcePage: { h1Title: { contains: search, mode: "insensitive" } } },
              { targetPage: { h1Title: { contains: search, mode: "insensitive" } } },
              { destination: { title: { contains: search, mode: "insensitive" } } },
              { destination: { path: { contains: search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };
    const rawCheckIds = (params.get("checkIds") || "")
      .split(",")
      .map((item) => Number.parseInt(item.trim(), 10))
      .filter((id) => Number.isInteger(id) && id > 0)
      .slice(0, 200);
    const [rows, total, pendingCheckRows] = await Promise.all([
      prisma.internalLinkSuggestion.findMany({
        where,
        select: {
          id: true,
          sourcePageId: true,
          targetPageId: true,
          destinationId: true,
          matchedPhrase: true,
          anchorText: true,
          location: true,
          relevance: true,
          status: true,
          createdAt: true,
          sourcePage: {
            select: { slug: true, h1Title: true, status: true, noindex: true },
          },
          targetPage: {
            select: {
              slug: true,
              h1Title: true,
              status: true,
              noindex: true,
              canonicalUrl: true,
              internalLinkMetric: { select: { inboundLinks: true } },
            },
          },
          destination: {
            select: {
              id: true,
              path: true,
              slug: true,
              title: true,
              canonicalUrl: true,
              category: true,
              sourceType: true,
              isEligible: true,
            },
          },
        },
        orderBy: [{ status: "asc" }, { relevance: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.internalLinkSuggestion.count({ where }),
      rawCheckIds.length
        ? prisma.internalLinkSuggestion.findMany({
            where: { id: { in: rawCheckIds }, status: "pending" },
            select: { id: true },
          })
        : Promise.resolve(null),
    ]);
    return NextResponse.json({
      rows,
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      ...(pendingCheckRows ? { validSelectedIds: pendingCheckRows.map((row) => row.id) } : {}),
    });
  } catch (error) {
    return handleInternalLinkApiError("GET /api/admin/internal-links/suggestions", error, "Failed to load linking opportunities.");
  }
}
