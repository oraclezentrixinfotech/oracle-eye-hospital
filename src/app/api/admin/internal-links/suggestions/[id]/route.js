import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import {
  applyInternalLinkSuggestions,
  getInternalLinkPreview,
} from "@/lib/internalLinkingService";
import { resolveRuleDestinationInput } from "@/lib/internalLinkingDestinations";
import { invalidateOrphanDirectoryCache } from "@/lib/internalLinkingOrphans";
import { handleInternalLinkApiError, sanitizeErrorMessage } from "@/lib/internalLinkingApiError";

export const dynamic = "force-dynamic";

const SUGGESTION_INCLUDE = {
  sourcePage: { select: { id: true, slug: true, h1Title: true, keywords: true } },
  targetPage: { select: { id: true, slug: true, h1Title: true, canonicalUrl: true, keywords: true, status: true, noindex: true } },
  destination: { select: { id: true, path: true, slug: true, title: true, canonicalUrl: true, keywords: true, isEligible: true, category: true, sourceType: true, needsReview: true, reviewReason: true } },
};

export async function GET(request, { params }) {
  if (!isAdmin()) return unauthorized();
  const id = Number(params?.id);
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: "Invalid suggestion ID." }, { status: 400 });
  try {
    const suggestion = await prisma.internalLinkSuggestion.findUnique({
      where: { id },
      include: SUGGESTION_INCLUDE,
    });
    if (!suggestion) return NextResponse.json({ error: "Suggestion not found." }, { status: 404 });
    const [preview, inboundCount] = await Promise.all([
      getInternalLinkPreview(suggestion),
      suggestion.destinationId
        ? prisma.internalLinkEdge.count({ where: { destinationId: suggestion.destinationId } })
        : suggestion.targetPageId
        ? prisma.internalLinkEdge.count({ where: { targetPageId: suggestion.targetPageId } })
        : Promise.resolve(0),
    ]);
    return NextResponse.json({
      suggestion: {
        ...suggestion,
        destinationInboundLinks: inboundCount,
        authoritative: preview.authoritative,
      },
      preview,
    });
  } catch (error) {
    return handleInternalLinkApiError(`GET /api/admin/internal-links/suggestions/${id}`, error, "Failed to load suggestion preview.");
  }
}

export async function PATCH(request, { params }) {
  if (!isAdmin()) return unauthorized();
  const id = Number(params?.id);
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: "Invalid suggestion ID." }, { status: 400 });
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid suggestion update." }, { status: 400 });
    }
    const current = await prisma.internalLinkSuggestion.findUnique({
      where: { id },
      include: SUGGESTION_INCLUDE,
    });
    if (!current) return NextResponse.json({ error: "Suggestion not found." }, { status: 404 });
    if (!["pending", "needs_review", "invalid", "stale"].includes(current.status)) {
      return NextResponse.json({ error: "Only unapplied suggestions can be edited or rejected." }, { status: 409 });
    }
    if (body.status === "rejected") {
      const updatedRejected = await prisma.internalLinkSuggestion.update({ where: { id }, data: { status: "rejected" }, include: SUGGESTION_INCLUDE });
      invalidateOrphanDirectoryCache();
      return NextResponse.json(updatedRejected);
    }

    const matchedPhrase = body.matchedPhrase === undefined ? current.matchedPhrase : String(body.matchedPhrase || "").trim();
    if (matchedPhrase.length < 2 || matchedPhrase.length > 160) {
      return NextResponse.json({ error: "Text to find must be between 2 and 160 characters." }, { status: 400 });
    }

    let nextDestinationId = current.destinationId;
    let nextTargetPageId = current.targetPageId;
    if (body.destinationId !== undefined || body.destinationUrl !== undefined) {
      const resolved = await resolveRuleDestinationInput({
        destinationId: body.destinationId,
        destinationUrl: body.destinationUrl,
      });
      if (!resolved.ok) {
        return NextResponse.json({ error: resolved.error }, { status: resolved.status || 400 });
      }
      nextDestinationId = resolved.destination.id;
      nextTargetPageId = resolved.targetPageId;
    }

    const draftAnchorText = body.anchorText === undefined ? current.anchorText : String(body.anchorText || "").trim();
    if (draftAnchorText.length > 200) {
      return NextResponse.json({ error: "Anchor label must be no longer than 200 characters." }, { status: 400 });
    }

    // Evaluate against actual content before saving edits
    const preview = await getInternalLinkPreview(current, {
      matchedPhrase,
      anchorText: draftAnchorText,
      destinationId: nextDestinationId,
    });

    if (preview.isSelfLink || (preview.destinationValid === false)) {
      return NextResponse.json({ error: preview.blockingReason || "Invalid destination selection.", preview }, { status: 422 });
    }

    const finalAnchorText = draftAnchorText || preview.matchedText || matchedPhrase;
    if (finalAnchorText.length < 2 || finalAnchorText.length > 200) {
      return NextResponse.json({ error: "Anchor label must be between 2 and 200 characters." }, { status: 400 });
    }

    const auth = preview.authoritative;
    const nextStatus =
      preview.contentChanged || preview.isSelfLink || preview.destinationValid === false
        ? "stale"
        : !auth || auth.classification === "invalid" || !auth.canApprove
        ? "invalid"
        : auth.classification === "manual_review"
        ? "needs_review"
        : "pending";
    const nextRelevance = auth?.relevance ?? 0;

    const updated = await prisma.internalLinkSuggestion.update({
      where: { id },
      data: {
        matchedPhrase,
        anchorText: finalAnchorText,
        destinationId: nextDestinationId,
        targetPageId: nextTargetPageId,
        status: nextStatus,
        relevance: nextRelevance,
      },
      include: SUGGESTION_INCLUDE,
    });

    // Always return fresh regenerated preview using latest saved values
    const freshPreview = await getInternalLinkPreview(updated);
    return NextResponse.json({
      ...updated,
      suggestion: { ...updated, authoritative: freshPreview.authoritative },
      preview: freshPreview,
    });
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
    return handleInternalLinkApiError(`PATCH /api/admin/internal-links/suggestions/${id}`, error, "Failed to update suggestion.");
  }
}

export async function POST(request, { params }) {
  if (!isAdmin()) return unauthorized();
  const id = Number(params?.id);
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: "Invalid suggestion ID." }, { status: 400 });
  try {
    const body = await request.json().catch(() => null);
    if (body && typeof body === "object" && (body.matchedPhrase !== undefined || body.anchorText !== undefined || body.destinationId !== undefined || body.destinationUrl !== undefined)) {
      const current = await prisma.internalLinkSuggestion.findUnique({ where: { id } });
      if (!current) return NextResponse.json({ error: "Suggestion not found." }, { status: 404 });
      if (!["pending", "needs_review", "invalid", "stale"].includes(current.status)) {
        return NextResponse.json({ error: "Only unapplied suggestions can be edited and approved." }, { status: 409 });
      }

      const matchedPhrase = body.matchedPhrase === undefined ? current.matchedPhrase : String(body.matchedPhrase || "").trim();
      const draftAnchorText = body.anchorText === undefined ? current.anchorText : String(body.anchorText || "").trim();
      let nextDestinationId = current.destinationId;
      let nextTargetPageId = current.targetPageId;
      if (body.destinationId !== undefined || body.destinationUrl !== undefined) {
        const resolved = await resolveRuleDestinationInput({
          destinationId: body.destinationId,
          destinationUrl: body.destinationUrl,
        });
        if (!resolved.ok) {
          return NextResponse.json({ error: resolved.error }, { status: resolved.status || 400 });
        }
        nextDestinationId = resolved.destination.id;
        nextTargetPageId = resolved.targetPageId;
      }

      const preflight = await getInternalLinkPreview(current, {
        matchedPhrase,
        anchorText: draftAnchorText,
        destinationId: nextDestinationId,
      });
      if (!preflight.valid || !preflight.authoritative?.canApprove) {
        return NextResponse.json(
          { error: preflight.blockingReason || "Cannot approve this suggestion until validation issues are resolved.", preview: preflight },
          { status: 422 }
        );
      }

      await prisma.internalLinkSuggestion.update({
        where: { id },
        data: {
          matchedPhrase,
          anchorText: preflight.appliedAnchorText || draftAnchorText || matchedPhrase,
          destinationId: nextDestinationId,
          targetPageId: nextTargetPageId,
          status: preflight.authoritative.classification === "manual_review" ? "needs_review" : "pending",
          relevance: preflight.authoritative.relevance,
        },
      });
    }

    const result = await applyInternalLinkSuggestions([id]);
    if (!result.changedPages?.length) {
      const reason = result.results?.[0]?.reason || "Suggestion could not be applied.";
      return NextResponse.json({ error: reason, results: result.results }, { status: 422 });
    }
    for (const page of result.changedPages) {
      revalidatePath(`/${page.slug}`);
      revalidatePath(`/services/${page.slug}`);
    }
    return NextResponse.json(result);
  } catch (error) {
    return handleInternalLinkApiError(
      `POST /api/admin/internal-links/suggestions/${id}`,
      error,
      sanitizeErrorMessage(error?.message || "Failed to approve suggestion.")
    );
  }
}

export async function DELETE(request, { params }) {
  if (!isAdmin()) return unauthorized();
  const id = Number(params?.id);
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: "Invalid suggestion ID." }, { status: 400 });
  try {
    const suggestion = await prisma.internalLinkSuggestion.findUnique({ where: { id } });
    if (!suggestion) return NextResponse.json({ error: "Suggestion not found." }, { status: 404 });
    if (suggestion.status === "applied") {
      return NextResponse.json({ error: "Applied links must be removed from the page editor or rolled back from history." }, { status: 409 });
    }
    await prisma.internalLinkSuggestion.delete({ where: { id } });
    invalidateOrphanDirectoryCache();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleInternalLinkApiError(`DELETE /api/admin/internal-links/suggestions/${id}`, error, "Failed to remove suggestion.");
  }
}
