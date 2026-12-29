import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import {
  findAlternativesForBlocked,
  queueEditableAlternativeSuggestion,
} from "@/lib/internalLinkingAlternatives";

export const dynamic = "force-dynamic";

export async function POST(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const body = await request.json().catch(() => ({}));
    if (body?.action === "queue") {
      const result = await queueEditableAlternativeSuggestion(body);
      return NextResponse.json(result);
    }

    const suggestionId = body?.suggestionId ? Number(body.suggestionId) : null;
    const destinationId = body?.destinationId ? Number(body.destinationId) : null;
    if (body?.suggestionId !== undefined && (!Number.isInteger(suggestionId) || suggestionId < 1)) {
      return NextResponse.json({ error: "Invalid suggestionId." }, { status: 400 });
    }
    if (body?.destinationId !== undefined && (!Number.isInteger(destinationId) || destinationId < 1)) {
      return NextResponse.json({ error: "Invalid destinationId." }, { status: 400 });
    }

    const report = await findAlternativesForBlocked({
      suggestionId,
      destinationId,
      offset: body?.offset ? Number(body.offset) : 0,
      batchSize: body?.batchSize ? Number(body.batchSize) : 5,
    });
    return NextResponse.json(report);
  } catch (error) {
    if (/invalid|not found|failed|rejected/i.test(String(error?.message || ""))) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    return handleInternalLinkApiError(
      "POST /api/admin/internal-links/alternatives",
      error,
      "Failed to find alternative internal linking sources."
    );
  }
}
