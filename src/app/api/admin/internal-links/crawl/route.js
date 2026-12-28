import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import {
  getPublicCrawlStatus,
  resetPublicCrawlCache,
  runPublicHtmlCrawlBatch,
} from "@/lib/internalLinkingOrphans";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isAdmin()) return unauthorized();
  try {
    return NextResponse.json(await getPublicCrawlStatus());
  } catch (error) {
    return handleInternalLinkApiError(
      "GET /api/admin/internal-links/crawl",
      error,
      "Failed to load public HTML crawl status."
    );
  }
}

export async function POST(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const body = await request.json().catch(() => ({}));
    if (body?.action === "reset") {
      await resetPublicCrawlCache();
      return NextResponse.json({ ok: true, reset: true });
    }
    const offset = Math.max(0, Number.parseInt(String(body?.offset || "0"), 10) || 0);
    const batchSize = Math.min(25, Math.max(1, Number.parseInt(String(body?.batchSize || "15"), 10) || 15));
    const forceRecrawl = Boolean(body?.forceRecrawl);
    const reset = Boolean(body?.reset);

    const result = await runPublicHtmlCrawlBatch({
      offset,
      batchSize,
      forceRecrawl,
      reset,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleInternalLinkApiError(
      "POST /api/admin/internal-links/crawl",
      error,
      "Failed to crawl public HTML batch."
    );
  }
}
