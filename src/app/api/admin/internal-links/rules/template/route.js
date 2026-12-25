import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { SITE_URL } from "@/lib/siteUrl";
import { ensureDestinationsBootstrapped } from "@/lib/internalLinkingDestinations";
import { buildMappingsWorkbookBuffer } from "@/lib/internalLinkingExcel";

export const dynamic = "force-dynamic";

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const format = new URL(request.url).searchParams.get("format") === "csv" ? "csv" : "xlsx";
    await ensureDestinationsBootstrapped();

    const samples = await prisma.internalDestination.findMany({
      where: { isEligible: true, needsReview: false },
      orderBy: [{ inDatabase: "desc" }, { id: "asc" }],
      take: 3,
      select: { title: true, slug: true, canonicalUrl: true, category: true },
    });

    const rows = samples.length
      ? samples.map((dest) => ({
          keyword: dest.title,
          anchor_variations: `${dest.title}, ${dest.title.toLowerCase()}`,
          category: dest.category === "service" ? "service" : dest.category === "location" ? "location" : "category",
          destination_url: dest.canonicalUrl,
        }))
      : [
          {
            keyword: "eye care services",
            anchor_variations: "oracle eye hospital services, comprehensive eye care",
            category: "service",
            destination_url: `${SITE_URL}/services`,
          },
        ];

    const file = buildMappingsWorkbookBuffer(rows, format);
    return new NextResponse(file.buffer, {
      status: 200,
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="internal-link-mappings-template.${file.ext}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/admin/internal-links/rules/template error:", error?.message || error);
    return NextResponse.json({ error: "Failed to generate sample template." }, { status: 500 });
  }
}
