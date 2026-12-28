import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isAdmin()) return unauthorized();
  try {
    const records = await prisma.$queryRaw`
      SELECT
        a.id,
        a.source_page_id AS "sourcePageId",
        a.operation,
        a.rolled_back_at AS "rolledBackAt",
        a.created_at AS "createdAt",
        COALESCE(jsonb_array_length(a.suggestion_ids), 0)::int AS "suggestionCount",
        p.slug AS "pageSlug",
        p.h1_title AS "pageTitle"
      FROM internal_link_audits a
      LEFT JOIN seo_pages p ON p.id = a.source_page_id
      ORDER BY a.created_at DESC
      LIMIT 50
    `;

    return NextResponse.json(
      records.map((record) => ({
        id: record.id,
        sourcePageId: record.sourcePageId,
        page: record.pageTitle
          ? { id: record.sourcePageId, slug: record.pageSlug, h1Title: record.pageTitle }
          : null,
        operation: record.operation,
        rolledBackAt: record.rolledBackAt,
        createdAt: record.createdAt,
        suggestionCount: Number(record.suggestionCount || 0),
      }))
    );
  } catch (error) {
    return handleInternalLinkApiError("GET /api/admin/internal-links/audit", error, "Failed to load change history.");
  }
}
