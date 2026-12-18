import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { slugify } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function GET(req) {
  if (!isAdmin()) return unauthorized();

  const { searchParams } = new URL(req.url);
  const rawSlug = searchParams.get("slug") || "";
  const slug = slugify(rawSlug);
  const excludeIdRaw = searchParams.get("excludeId");
  const excludeId = excludeIdRaw ? Number.parseInt(excludeIdRaw, 10) : null;

  if (!slug) {
    return NextResponse.json(
      { exists: false },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const existing = await prisma.seoPage.findUnique({
    where: { slug },
    select: { id: true, slug: true, h1Title: true },
  });

  const isDuplicate = Boolean(
    existing && (!Number.isFinite(excludeId) || existing.id !== excludeId),
  );

  return NextResponse.json(
    {
      exists: isDuplicate,
      existingId: isDuplicate ? existing.id : null,
      existingTitle: isDuplicate ? existing.h1Title : null,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
