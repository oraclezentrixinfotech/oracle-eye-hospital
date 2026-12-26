import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { getInternalLinkSettings } from "@/lib/internalLinkingService";
import { ensureDestinationsBootstrapped } from "@/lib/internalLinkingDestinations";
import { SITE_URL } from "@/lib/siteUrl";
import { canonicalTarget } from "@/lib/internalLinkingCore.mjs";

import { sanitizeErrorMessage, handleInternalLinkApiError } from "@/lib/internalLinkingApiError";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isAdmin()) return unauthorized();
  try {
    try {
      await ensureDestinationsBootstrapped();
    } catch (bootstrapError) {
      if (bootstrapError?.code === "P2021" || bootstrapError?.code === "P2022") {
        throw bootstrapError;
      }
      console.warn("GET /api/admin/internal-links/dashboard bootstrap warning:", {
        code: bootstrapError?.code || null,
        message: sanitizeErrorMessage(bootstrapError?.message),
      }); 
    }

    const [
      publishedPages,
      indexablePageRows,
      eligibleDestinations,
      totalDestinations,
      reviewFlaggedDestinations,
      invalidDestinations,
      internalLinks,
      pendingSuggestions,
      brokenLinks,
      inboundTargets,
      completedFullScan,
      latestScans,
      settings,
      activeRules,
    ] = await Promise.all([
      prisma.seoPage.count({ where: { status: "published" } }),
      prisma.seoPage.findMany({
        where: { status: "published", noindex: false },
        select: { id: true, slug: true, status: true, noindex: true, canonicalUrl: true },
      }),
      prisma.internalDestination.count({ where: { isEligible: true } }),
      prisma.internalDestination.count(),
      prisma.internalDestination.count({ where: { needsReview: true } }),
      prisma.internalDestination.count({ where: { isEligible: false } }),
      prisma.internalLinkEdge.count(),
      prisma.internalLinkSuggestion.count({ where: { status: "pending" } }),
      prisma.internalLinkIssue.count({ where: { status: "open" } }),
      prisma.internalLinkEdge.findMany({
        where: { targetPage: { status: "published", noindex: false } },
        select: { targetPageId: true },
        distinct: ["targetPageId"],
      }),
      prisma.internalLinkScan.findFirst({
        where: { status: "completed", isFull: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.internalLinkScan.findMany({
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
      getInternalLinkSettings(),
      prisma.internalLinkRule.count({ where: { active: true } }),
    ]);
    const indexablePages = indexablePageRows.filter((page) => canonicalTarget(page, SITE_URL)).length;
    return NextResponse.json({
      stats: {
        publishedPages,
        indexablePages,
        eligibleDestinations,
        totalDestinations,
        reviewFlaggedDestinations,
        invalidDestinations,
        sitemapDiscovered: settings?.lastSyncStats?.totalDiscovered ?? totalDestinations,
        internalLinks,
        orphanPages: completedFullScan ? Math.max(0, indexablePages - inboundTargets.length) : 0,
        scannedPages: completedFullScan ? indexablePages : 0,
        brokenLinks,
        opportunities: pendingSuggestions,
        activeRules,
      },
      settings,
      scans: latestScans,
    });
  } catch (error) {
    return handleInternalLinkApiError(
      "GET /api/admin/internal-links/dashboard",
      error,
      "Failed to load internal linking dashboard."
    );
  }
}