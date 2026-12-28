import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { DEFAULT_SITEMAP_URL, syncUnifiedDestinations } from "@/lib/internalLinkingDestinations";
import { invalidateOrphanDirectoryCache } from "@/lib/internalLinkingOrphans";

export const dynamic = "force-dynamic";

export async function POST(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const body = await request.json().catch(() => ({}));
    const sitemapUrl = typeof body?.sitemapUrl === "string" && body.sitemapUrl.trim()
      ? body.sitemapUrl.trim()
      : DEFAULT_SITEMAP_URL;
    const validateLive = body?.validateLive !== false;
    const revalidateAll = Boolean(body?.revalidateAll);

    const stats = await syncUnifiedDestinations({
      sitemapUrl,
      validateLive,
      revalidateAll,
    });
    invalidateOrphanDirectoryCache();

    return NextResponse.json({ ok: true, stats });
  } catch (error) {
    console.error("POST /api/admin/internal-links/destinations/sync error:", error?.message || error);
    return NextResponse.json(
      { error: error?.message || "Failed to sync sitemap destinations." },
      { status: 500 }
    );
  }
}
