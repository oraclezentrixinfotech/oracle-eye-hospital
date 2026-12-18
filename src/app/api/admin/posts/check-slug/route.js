import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { slugify } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function GET(req) {
  if (!isAdmin()) return unauthorized();

  const { searchParams } = new URL(req.url);
  const rawSlug = searchParams.get("slug") || "";
  const excludeId = searchParams.get("excludeId") || "";
  const slug = slugify(rawSlug);

  if (!slug) {
    return NextResponse.json({ exists: false, slug: "" });
  }

  try {
    const found = await prisma.post.findUnique({
      where: { slug },
      select: { id: true, slug: true, title: true },
    });

    const exists = Boolean(found && found.id !== excludeId);
    return NextResponse.json({ exists, slug, existingTitle: found?.title || null });
  } catch (err) {
    console.error("GET /api/admin/posts/check-slug error:", err?.message || err);
    return NextResponse.json({ exists: false, slug });
  }
}
