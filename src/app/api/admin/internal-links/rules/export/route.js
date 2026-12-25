import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { SITE_URL } from "@/lib/siteUrl";
import { buildMappingsWorkbookBuffer } from "@/lib/internalLinkingExcel";

export const dynamic = "force-dynamic";

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const format = new URL(request.url).searchParams.get("format") === "csv" ? "csv" : "xlsx";
    const rules = await prisma.internalLinkRule.findMany({
      include: {
        destination: { select: { canonicalUrl: true, path: true, title: true, category: true } },
        targetPage: { select: { slug: true, h1Title: true, canonicalUrl: true } },
      },
      orderBy: [{ active: "desc" }, { updatedAt: "desc" }],
    });

    const rows = rules.map((rule) => ({
      keyword: rule.keyword,
      anchor_variations: Array.isArray(rule.anchorVariations) ? rule.anchorVariations.join(", ") : "",
      category: rule.category,
      destination_url:
        rule.destination?.canonicalUrl ||
        rule.targetPage?.canonicalUrl ||
        (rule.targetPage?.slug ? `${SITE_URL}/${rule.targetPage.slug}` : ""),
      destination_title: rule.destination?.title || rule.targetPage?.h1Title || "",
      active: rule.active ? "true" : "false",
    }));

    const file = buildMappingsWorkbookBuffer(
      rows.length
        ? rows
        : [{ keyword: "", anchor_variations: "", category: "category", destination_url: "", destination_title: "", active: "true" }],
      format
    );

    return new NextResponse(file.buffer, {
      status: 200,
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="oracle-eye-keyword-mappings.${file.ext}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/admin/internal-links/rules/export error:", error?.message || error);
    return NextResponse.json({ error: "Failed to export keyword mappings." }, { status: 500 });
  }
}
