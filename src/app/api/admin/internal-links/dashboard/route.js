import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { getInternalLinkSettings } from "@/lib/internalLinkingService";
import { sanitizeErrorMessage, handleInternalLinkApiError } from "@/lib/internalLinkingApiError";
import { buildSitewideLinkDirectory } from "@/lib/internalLinkingOrphans";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isAdmin()) return unauthorized();
  try {
    let orphanDir;
    try {
      orphanDir = await buildSitewideLinkDirectory();
    } catch (dirError) {
      if (dirError?.code === "P2021" || dirError?.code === "P2022" || dirError?.code === "P1001" || dirError?.code === "P1002") {
        throw dirError;
      }
      console.warn("GET /api/admin/internal-links/dashboard directory warning:", {
        code: dirError?.code || null,
        message: sanitizeErrorMessage(dirError?.message),
      });
      throw dirError;
    }

    const [latestScans, settings, activeRules] = await Promise.all([
      prisma.internalLinkScan.findMany({
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
      getInternalLinkSettings(),
      prisma.internalLinkRule.count({ where: { active: true } }),
    ]);

    const summary = orphanDir.dashboardSummary || {};
    const indexablePages = summary.indexableSeoPages ?? orphanDir.scanCoverage.seoPagesTotal ?? 0;

    return NextResponse.json({
      stats: {
        publishedPages: summary.publishedSeoPages ?? 0,
        indexablePages,
        eligibleDestinations: summary.eligibleDestinations ?? 0,
        totalDestinations: summary.totalDestinations ?? 0,
        reviewFlaggedDestinations: summary.reviewFlaggedDestinations ?? 0,
        invalidDestinations: summary.invalidDestinations ?? 0,
        sitemapDiscovered: settings?.lastSyncStats?.totalDiscovered ?? summary.totalDestinations ?? 0,
        internalLinks: summary.internalLinksCount ?? 0,
        orphanPages: orphanDir.stats.totalOrphanPages,
        scannedPages: summary.completedFullScan ? indexablePages : orphanDir.scanCoverage.seoPagesScanned,
        brokenLinks: summary.openIssuesCount ?? 0,
        opportunities: summary.pendingSuggestionsCount ?? 0,
        activeRules,
      },
      orphanStats: orphanDir.stats,
      orphanThresholds: orphanDir.thresholds,
      scanCoverage: orphanDir.scanCoverage,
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
