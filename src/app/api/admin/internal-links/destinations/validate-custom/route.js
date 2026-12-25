import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { validateAndUpsertCustomDestination } from "@/lib/internalLinkingDestinations";

export const dynamic = "force-dynamic";

export async function POST(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const body = await request.json();
    const url = typeof body?.url === "string" ? body.url.trim() : "";
    const save = body?.save !== false;

    if (!url) {
      return NextResponse.json({ error: "Please enter an internal destination URL or path." }, { status: 400 });
    }

    const result = await validateAndUpsertCustomDestination(url, { save });
    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: result.error,
          errorCode: result.errorCode,
          httpStatus: result.httpStatus ?? null,
          resolvedCanonicalUrl: result.resolvedCanonicalUrl ?? null,
        },
        { status: 422 }
      );
    }

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
    }
    console.error("POST /api/admin/internal-links/destinations/validate-custom error:", error?.message || error);
    return NextResponse.json({ error: "Failed to validate custom destination URL." }, { status: 500 });
  }
}
