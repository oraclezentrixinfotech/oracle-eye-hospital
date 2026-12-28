import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import {
  findIncomingOpportunitiesForDestinations,
  getExistingIncomingOpportunitiesForDestinations,
} from "@/lib/internalLinkingOrphans";

export const dynamic = "force-dynamic";

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const params = new URL(request.url).searchParams;
    const allOrphans = ["1", "true"].includes(String(params.get("allOrphans") || "").toLowerCase());
    const rawKeys = params.getAll("destinationKeys").flatMap((item) => String(item || "").split(","));
    const destinationKeys = [...new Set(rawKeys.map((k) => k.trim()).filter(Boolean))];
    const includeBlogs = params.get("includeBlogs") !== "false";

    if (!allOrphans && !destinationKeys.length) {
      return NextResponse.json(
        { error: "Provide destinationKeys or allOrphans=1 to restore existing opportunities." },
        { status: 400 }
      );
    }

    const result = await getExistingIncomingOpportunitiesForDestinations({
      destinationKeys,
      allOrphans,
      includeBlogs,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleInternalLinkApiError(
      "GET /api/admin/internal-links/orphans/opportunities",
      error,
      "Failed to restore existing incoming link opportunities."
    );
  }
}

export async function POST(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
    }

    const allOrphans = Boolean(body.allOrphans);
    const destinationKeys = Array.isArray(body.destinationKeys)
      ? body.destinationKeys.map((k) => String(k || "").trim()).filter(Boolean)
      : [];
    const offset = Math.max(0, Number.parseInt(String(body.offset || "0"), 10) || 0);
    const batchSize = Math.min(10, Math.max(1, Number.parseInt(String(body.batchSize || "5"), 10) || 5));

    if (!allOrphans && !destinationKeys.length) {
      return NextResponse.json(
        { error: "Select at least one page or choose Find Opportunities for All Orphan Pages." },
        { status: 400 }
      );
    }

    const result = await findIncomingOpportunitiesForDestinations({
      destinationKeys,
      allOrphans,
      offset,
      batchSize,
      includeBlogs: body.includeBlogs !== false,
    });

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
    }
    return handleInternalLinkApiError(
      "POST /api/admin/internal-links/orphans/opportunities",
      error,
      "Failed to generate incoming link opportunities."
    );
  }
}
