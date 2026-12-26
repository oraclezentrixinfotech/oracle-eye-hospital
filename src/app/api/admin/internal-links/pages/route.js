import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";

export const dynamic = "force-dynamic";

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const params = new URL(request.url).searchParams;
    const search = (params.get("q") || "").trim().slice(0, 120);
    const status = ["published", "draft", "all"].includes(params.get("status"))
      ? params.get("status")
      : "published";
    const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(params.get("pageSize") || "20", 10) || 20));
    const where = {
      ...(status === "all" ? {} : { status }),
      ...(search
        ? {
            OR: [
              { h1Title: { contains: search, mode: "insensitive" } },
              { slug: { contains: search, mode: "insensitive" } },
              { keywords: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.seoPage.findMany({
        where,
        select: {
          id: true,
          slug: true,
          status: true,
          noindex: true,
          h1Title: true,
          canonicalUrl: true,
          internalLinkMetric: { select: { inboundLinks: true, outboundLinks: true, lastScannedAt: true } },
        },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.seoPage.count({ where }),
    ]);
    return NextResponse.json({
      rows,
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    });
  } catch (error) {
    return handleInternalLinkApiError("GET /api/admin/internal-links/pages", error, "Failed to load SEO pages.");
  }
}
