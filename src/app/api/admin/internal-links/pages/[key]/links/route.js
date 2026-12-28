import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import { getPageLinkDetails } from "@/lib/internalLinkingOrphans";

export const dynamic = "force-dynamic";

export async function GET(request, { params }) {
  if (!isAdmin()) return unauthorized();
  const key = decodeURIComponent(String(params?.key || "")).trim();
  if (!key || key.length > 64) {
    return NextResponse.json({ error: "Invalid page identifier." }, { status: 400 });
  }
  try {
    const details = await getPageLinkDetails(key);
    if (!details) {
      return NextResponse.json({ error: "Page not found in link directory." }, { status: 404 });
    }
    return NextResponse.json(details);
  } catch (error) {
    return handleInternalLinkApiError(
      `GET /api/admin/internal-links/pages/${key}/links`,
      error,
      "Failed to load incoming and outgoing link details."
    );
  }
}
