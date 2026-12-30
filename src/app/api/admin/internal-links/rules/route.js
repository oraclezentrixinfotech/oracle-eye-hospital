import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import { SITE_URL } from "@/lib/siteUrl";
import { canonicalTarget } from "@/lib/internalLinkingCore.mjs";
import { buildDestinationTopicProfile, checkAnchorDestinationCompatibility } from "@/lib/internalLinkingRelevance.mjs";
import {
  ensureDestinationsBootstrapped,
  resolveRuleDestinationInput,
} from "@/lib/internalLinkingDestinations";

export const dynamic = "force-dynamic";
const CATEGORIES = new Set(["category", "service", "location"]);
class RuleValidationError extends Error {}

function validateRuleBody(body) {
  const keyword = String(body?.keyword || "").trim().replace(/\s+/g, " ");
  const category = String(body?.category || "category").trim();
  if (body?.anchorVariations !== undefined && !Array.isArray(body.anchorVariations)) {
    throw new RuleValidationError("Anchor variations must be a list.");
  }
  const variations = Array.isArray(body?.anchorVariations) ? body.anchorVariations : [];
  const anchorVariations = [...new Set(variations.map((item) => String(item || "").trim().replace(/\s+/g, " ")).filter(Boolean))];
  if (keyword.length < 2 || keyword.length > 160) throw new RuleValidationError("Keyword must be between 2 and 160 characters.");
  if (!CATEGORIES.has(category)) throw new RuleValidationError("Choose category, service, or location.");
  if (anchorVariations.length > 20 || anchorVariations.some((item) => item.length > 160)) {
    throw new RuleValidationError("Use up to 20 anchor variations, each no longer than 160 characters.");
  }
  return { keyword, category, anchorVariations };
}

const DESTINATION_INCLUDE = {
  targetPage: {
    select: { id: true, slug: true, status: true, noindex: true, h1Title: true, canonicalUrl: true },
  },
  destination: {
    select: {
      id: true,
      canonicalUrl: true,
      path: true,
      slug: true,
      title: true,
      category: true,
      sourceType: true,
      seoPageId: true,
      isEligible: true,
      needsReview: true,
      reviewReason: true,
      validationStatus: true,
    },
  },
};

export async function GET() {
  if (!isAdmin()) return unauthorized();
  try {
    await ensureDestinationsBootstrapped();
    const [rules, pages] = await Promise.all([
      prisma.internalLinkRule.findMany({
        include: DESTINATION_INCLUDE,
        orderBy: [{ active: "desc" }, { updatedAt: "desc" }],
      }),
      prisma.seoPage.findMany({
        where: { status: "published", noindex: false },
        select: { id: true, slug: true, h1Title: true, canonicalUrl: true, status: true, noindex: true },
        orderBy: { h1Title: "asc" },
      }),
    ]);
    const activeCount = rules.filter((r) => r.active).length;
    const inactiveCount = rules.length - activeCount;
    return NextResponse.json({
      rules,
      stats: {
        totalCount: rules.length,
        activeCount,
        inactiveCount,
      },
      pages: pages.filter((page) => canonicalTarget(page, SITE_URL)),
    });
  } catch (error) {
    return handleInternalLinkApiError("GET /api/admin/internal-links/rules", error, "Failed to load keyword mappings.");
  }
}

export async function POST(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid mapping request." }, { status: 400 });
    }
    const { keyword, category, anchorVariations } = validateRuleBody(body);
    const resolved = await resolveRuleDestinationInput({
      destinationId: body.destinationId,
      destinationUrl: body.destinationUrl,
      targetPageId: body.targetPageId,
    });
    if (!resolved.ok) {
      return NextResponse.json({ error: resolved.error }, { status: resolved.status || 400 });
    }
    const destProfile = buildDestinationTopicProfile(resolved.destination);
    const compat = checkAnchorDestinationCompatibility(keyword, destProfile, { isRuleMatch: true });
    if (!compat.compatible) {
      return NextResponse.json({ error: compat.reason }, { status: 422 });
    }
    for (const variation of anchorVariations) {
      const varCompat = checkAnchorDestinationCompatibility(variation, destProfile, { isRuleMatch: true });
      if (!varCompat.compatible) {
        return NextResponse.json({ error: `Anchor variation "${variation}": ${varCompat.reason}` }, { status: 422 });
      }
    }
    const rule = await prisma.internalLinkRule.create({
      data: {
        keyword,
        category,
        anchorVariations,
        destinationId: resolved.destination.id,
        targetPageId: resolved.targetPageId,
      },
      include: DESTINATION_INCLUDE,
    });
    return NextResponse.json(rule, { status: 201 });
  } catch (error) {
    if (error?.code === "P2002") {
      return NextResponse.json({ error: "That keyword is already mapped to this destination." }, { status: 409 });
    }
    if (error instanceof SyntaxError) return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
    if (error instanceof RuleValidationError) return NextResponse.json({ error: error.message }, { status: 400 });
    return handleInternalLinkApiError("POST /api/admin/internal-links/rules", error, "Failed to create keyword mapping.");
  }
}
