import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { getInternalLinkPreview } from "@/lib/internalLinkingService";

export const dynamic = "force-dynamic";

export async function POST(request, { params }) {
  if (!isAdmin()) return unauthorized();
  const id = Number(params?.id);
  if (!Number.isInteger(id) || id < 1) {
    return NextResponse.json({ error: "Invalid suggestion ID." }, { status: 400 });
  }
  try {
    const body = await request.json().catch(() => ({}));
    const suggestion = await prisma.internalLinkSuggestion.findUnique({
      where: { id },
      include: {
        sourcePage: { select: { id: true, slug: true, h1Title: true } },
        targetPage: { select: { id: true, slug: true, h1Title: true, canonicalUrl: true, status: true, noindex: true } },
        destination: { select: { id: true, path: true, slug: true, title: true, canonicalUrl: true, isEligible: true, category: true } },
      },
    });
    if (!suggestion) {
      return NextResponse.json({ error: "Suggestion not found." }, { status: 404 });
    }

    const preview = await getInternalLinkPreview(suggestion, {
      matchedPhrase: body?.matchedPhrase,
      anchorText: body?.anchorText,
      destinationId: body?.destinationId,
      destinationUrl: body?.destinationUrl,
    });

    return NextResponse.json({ suggestion, preview });
  } catch (error) {
    console.error(`POST /api/admin/internal-links/suggestions/${id}/preview error:`, error?.message || error);
    return NextResponse.json({ error: "Failed to generate live preview." }, { status: 500 });
  }
}
