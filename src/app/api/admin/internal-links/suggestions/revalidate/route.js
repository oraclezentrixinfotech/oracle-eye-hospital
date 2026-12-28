import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import { revalidatePendingSuggestions } from "@/lib/internalLinkingService";

export const dynamic = "force-dynamic";

export async function POST(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const body = await request.json().catch(() => ({}));
    const batchSize = body?.batchSize ? Number(body.batchSize) : 500;
    const summary = await revalidatePendingSuggestions({ batchSize });
    return NextResponse.json(summary);
  } catch (error) {
    return handleInternalLinkApiError(
      "POST /api/admin/internal-links/suggestions/revalidate",
      error,
      "Failed to revalidate pending opportunities."
    );
  }
}
