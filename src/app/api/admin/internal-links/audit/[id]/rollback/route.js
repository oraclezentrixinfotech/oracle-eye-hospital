import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { isAdmin, unauthorized } from "@/lib/auth";
import { rollbackInternalLinkAudit } from "@/lib/internalLinkingService";

export const dynamic = "force-dynamic";

export async function POST(request, { params }) {
  if (!isAdmin()) return unauthorized();
  const id = Number(params?.id);
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: "Invalid history record ID." }, { status: 400 });
  try {
    const result = await rollbackInternalLinkAudit(id);
    revalidatePath(`/${result.slug}`);
    revalidatePath(`/services/${result.slug}`);
    return NextResponse.json(result);
  } catch (error) {
    const message = error?.message || "Rollback failed.";
    if (message.includes("not found") || message.includes("no longer exists")) {
      return NextResponse.json({ error: message }, { status: 404 });
    }
    if (message.includes("already been rolled back") || message.includes("content has changed")) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    console.error(`POST /api/admin/internal-links/audit/${id}/rollback error:`, message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
