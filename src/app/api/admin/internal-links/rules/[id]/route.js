import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { resolveRuleDestinationInput } from "@/lib/internalLinkingDestinations";

const CATEGORIES = new Set(["category", "service", "location"]);

export async function PATCH(request, { params }) {
  if (!isAdmin()) return unauthorized();
  const id = Number(params?.id);
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: "Invalid mapping ID." }, { status: 400 });
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid mapping update." }, { status: 400 });
    }
    const current = await prisma.internalLinkRule.findUnique({ where: { id } });
    if (!current) return NextResponse.json({ error: "Mapping not found." }, { status: 404 });
    const data = {};
    if (body.keyword !== undefined) {
      const keyword = String(body.keyword || "").trim().replace(/\s+/g, " ");
      if (keyword.length < 2 || keyword.length > 160) return NextResponse.json({ error: "Keyword must be between 2 and 160 characters." }, { status: 400 });
      data.keyword = keyword;
    }
    if (body.category !== undefined) {
      if (!CATEGORIES.has(body.category)) return NextResponse.json({ error: "Invalid mapping category." }, { status: 400 });
      data.category = body.category;
    }
    if (body.anchorVariations !== undefined) {
      if (!Array.isArray(body.anchorVariations) || body.anchorVariations.length > 20) {
        return NextResponse.json({ error: "Use up to 20 anchor variations." }, { status: 400 });
      }
      const variations = [...new Set(body.anchorVariations.map((item) => String(item || "").trim().replace(/\s+/g, " ")).filter(Boolean))];
      if (variations.some((item) => item.length > 160)) return NextResponse.json({ error: "Anchor variations must be no longer than 160 characters." }, { status: 400 });
      data.anchorVariations = variations;
    }
    if (body.active !== undefined) {
      if (typeof body.active !== "boolean") return NextResponse.json({ error: "Invalid active value." }, { status: 400 });
      data.active = body.active;
    }
    if (body.destinationId !== undefined || body.destinationUrl !== undefined || body.targetPageId !== undefined) {
      const resolved = await resolveRuleDestinationInput({
        destinationId: body.destinationId,
        destinationUrl: body.destinationUrl,
        targetPageId: body.targetPageId,
      });
      if (!resolved.ok) {
        return NextResponse.json({ error: resolved.error }, { status: resolved.status || 400 });
      }
      data.destinationId = resolved.destination.id;
      data.targetPageId = resolved.targetPageId;
    }
    const updated = await prisma.internalLinkRule.update({
      where: { id },
      data,
      include: {
        targetPage: { select: { id: true, slug: true, h1Title: true, canonicalUrl: true } },
        destination: {
          select: {
            id: true,
            canonicalUrl: true,
            path: true,
            slug: true,
            title: true,
            category: true,
            sourceType: true,
            isEligible: true,
            needsReview: true,
          },
        },
      },
    });
    return NextResponse.json(updated);
  } catch (error) {
    if (error?.code === "P2002") return NextResponse.json({ error: "That keyword is already mapped to this destination." }, { status: 409 });
    if (error instanceof SyntaxError) return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
    console.error("PATCH /api/admin/internal-links/rules/[id] error:", error?.message || error);
    return NextResponse.json({ error: "Failed to update keyword mapping." }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  if (!isAdmin()) return unauthorized();
  const id = Number(params?.id);
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: "Invalid mapping ID." }, { status: 400 });
  try {
    await prisma.internalLinkRule.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error?.code === "P2025") return NextResponse.json({ error: "Mapping not found." }, { status: 404 });
    console.error("DELETE /api/admin/internal-links/rules/[id] error:", error?.message || error);
    return NextResponse.json({ error: "Failed to delete keyword mapping." }, { status: 500 });
  }
}
