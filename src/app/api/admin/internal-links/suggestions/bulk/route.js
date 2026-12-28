import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { applyInternalLinkSuggestions } from "@/lib/internalLinkingService";
import { invalidateOrphanDirectoryCache } from "@/lib/internalLinkingOrphans";
import { handleInternalLinkApiError, sanitizeErrorMessage } from "@/lib/internalLinkingApiError";

export const dynamic = "force-dynamic";

export async function POST(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid bulk action." }, { status: 400 });
    }
    const ids = [...new Set((Array.isArray(body.ids) ? body.ids : [])
      .map(Number)
      .filter((id) => Number.isInteger(id) && id > 0))];
    if (!ids.length || ids.length > 100) {
      return NextResponse.json({ error: "Select between 1 and 100 suggestions." }, { status: 400 });
    }
    if (body.action === "approve") {
      const result = await applyInternalLinkSuggestions(ids);
      const appliedCount = (result.results || []).filter((r) => r.status === "applied").length;
      if (appliedCount === 0) {
        const firstReason = result.results?.[0]?.reason || "No selected suggestions passed approval validation.";
        return NextResponse.json(
          { error: firstReason, results: result.results || [], changedPages: [] },
          { status: 422 }
        );
      }
      for (const page of result.changedPages) {
        revalidatePath(`/${page.slug}`);
        revalidatePath(`/services/${page.slug}`);
      }
      return NextResponse.json(result);
    }
    if (body.action === "reject") {
      const result = await prisma.internalLinkSuggestion.updateMany({
        where: { id: { in: ids }, status: { in: ["pending", "needs_review", "invalid", "stale"] } },
        data: { status: "rejected" },
      });
      invalidateOrphanDirectoryCache();
      return NextResponse.json({ updated: result.count });
    }
    if (body.action === "remove") {
      const applied = await prisma.internalLinkSuggestion.count({
        where: { id: { in: ids }, status: "applied" },
      });
      if (applied) {
        return NextResponse.json({ error: "Applied links cannot be removed as suggestions; roll them back or edit the page." }, { status: 409 });
      }
      const result = await prisma.internalLinkSuggestion.deleteMany({
        where: { id: { in: ids }, status: { not: "applied" } },
      });
      invalidateOrphanDirectoryCache();
      return NextResponse.json({ removed: result.count });
    }
    return NextResponse.json({ error: "Choose approve, reject, or remove." }, { status: 400 });
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
    return handleInternalLinkApiError(
      "POST /api/admin/internal-links/suggestions/bulk",
      error,
      sanitizeErrorMessage(error?.message || "Bulk action failed.")
    );
  }
}
