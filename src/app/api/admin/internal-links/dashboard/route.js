import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { CAPACITY_POLICY_SETTING_KEY, getCapacityPolicy, getInternalLinkSettings } from "@/lib/internalLinkingService";
import { canonicalTarget } from "@/lib/internalLinkingCore.mjs";
import { DEFAULT_SCORING_CONFIG } from "@/lib/internalLinkingRelevance.mjs";
import { SITE_URL } from "@/lib/siteUrl";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";

export const dynamic = "force-dynamic";

const DEFAULT_THRESHOLDS = { lowIncomingMax: 2, moderateIncomingMax: 5 };

function parseOrphanThresholds(row) {
  if (!row?.value) return { ...DEFAULT_THRESHOLDS };
  try {
    const parsed = JSON.parse(row.value);
    const low = Number(parsed?.lowIncomingMax);
    const mod = Number(parsed?.moderateIncomingMax);
    const lowIncomingMax = Number.isInteger(low) && low >= 1 && low <= 10 ? low : DEFAULT_THRESHOLDS.lowIncomingMax;
    const moderateIncomingMax =
      Number.isInteger(mod) && mod > lowIncomingMax && mod <= 30
        ? mod
        : Math.max(lowIncomingMax + 1, DEFAULT_THRESHOLDS.moderateIncomingMax);
    return { lowIncomingMax, moderateIncomingMax };
  } catch {
    return { ...DEFAULT_THRESHOLDS };
  }
}

export async function GET() {
  if (!isAdmin()) return unauthorized();
  try {
    // Wave 1: compact, lightweight aggregate & stored-setting queries only (no crawling, no sitemap sync, no fs walks)
    const [seoPageRows, destGroups, latestScans, settings, settingRows] = await Promise.all([
      prisma.seoPage.findMany({
        select: {
          id: true,
          slug: true,
          status: true,
          noindex: true,
          canonicalUrl: true,
          internalLinkMetric: { select: { inboundLinks: true, outboundLinks: true } },
        },
      }),
      prisma.internalDestination.groupBy({
        by: ["isPublished", "isIndexable", "isEligible", "needsReview"],
        _count: { id: true },
      }),
      prisma.internalLinkScan.findMany({
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          status: true,
          automatic: true,
          isFull: true,
          totalPages: true,
          processedPages: true,
          error: true,
          createdAt: true,
          completedAt: true,
        },
      }),
      getInternalLinkSettings(),
      prisma.setting.findMany({
        where: {
          key: {
            in: [
              "internal_linking_orphan_thresholds",
              "internal_linking_orphan_snapshot",
              "internal_linking_scoring_config",
              CAPACITY_POLICY_SETTING_KEY,
            ],
          },
        },
      }),
    ]);

    // Wave 2: fast count & distinct queries
    const [
      internalLinks,
      pendingSuggestions,
      manualReviewSuggestions,
      brokenLinks,
      activeRules,
      completedFullScan,
      inboundTargets,
    ] = await Promise.all([
      prisma.internalLinkEdge.count(),
      prisma.internalLinkSuggestion.count({ where: { status: "pending" } }),
      prisma.internalLinkSuggestion.count({ where: { status: "needs_review" } }),
      prisma.internalLinkIssue.count({ where: { status: "open" } }),
      prisma.internalLinkRule.count({ where: { active: true } }),
      prisma.internalLinkScan.findFirst({
        where: { status: "completed", isFull: true },
        select: { id: true },
      }),
      prisma.internalLinkEdge.findMany({
        where: { targetPage: { status: "published", noindex: false } },
        select: { targetPageId: true },
        distinct: ["targetPageId"],
      }),
    ]);

    let publishedPages = 0;
    let indexablePages = 0;
    let scannedSeoCount = 0;
    for (const page of seoPageRows) {
      if (page.status === "published") {
        publishedPages += 1;
        if (!page.noindex && canonicalTarget(page, SITE_URL)) {
          indexablePages += 1;
          if (page.internalLinkMetric) scannedSeoCount += 1;
        }
      }
    }

    let eligibleDestinations = 0;
    let totalDestinations = 0;
    let reviewFlaggedDestinations = 0;
    let invalidDestinations = 0;
    let publishedDestinations = 0;
    for (const grp of destGroups) {
      const cnt = grp._count?.id || 0;
      totalDestinations += cnt;
      if (grp.isPublished) publishedDestinations += cnt;
      if (grp.isEligible) eligibleDestinations += cnt;
      else invalidDestinations += cnt;
      if (grp.needsReview) reviewFlaggedDestinations += cnt;
    }

    const settingsMap = new Map(settingRows.map((r) => [r.key, r]));
    const orphanThresholds = parseOrphanThresholds(settingsMap.get("internal_linking_orphan_thresholds"));

    let snapshot = null;
    try {
      const snapRow = settingsMap.get("internal_linking_orphan_snapshot");
      if (snapRow?.value) snapshot = JSON.parse(snapRow.value);
    } catch {
      snapshot = null;
    }
    let scoringConfig = { ...DEFAULT_SCORING_CONFIG, weights: { ...DEFAULT_SCORING_CONFIG.weights } };
    try {
      const scRow = settingsMap.get("internal_linking_scoring_config");
      if (scRow?.value) {
        const parsed = JSON.parse(scRow.value);
        scoringConfig = {
          highConfidenceMin: Number(parsed?.highConfidenceMin) || DEFAULT_SCORING_CONFIG.highConfidenceMin,
          reviewMin: Number(parsed?.reviewMin) || DEFAULT_SCORING_CONFIG.reviewMin,
          weights: { ...DEFAULT_SCORING_CONFIG.weights, ...(parsed?.weights || {}) },
        };
      }
    } catch {
      // use defaults
    }

    // Fallback DB-only orphan metrics when Pages & Scan sitewide snapshot has not been generated yet
    const inboundSet = new Set(inboundTargets.map((item) => item.targetPageId).filter(Boolean));
    let dbOrphanCount = 0;
    let dbLowCount = 0;
    let dbModerateCount = 0;
    let dbWellCount = 0;
    let dbZeroOutCount = 0;
    let dbTotalIn = 0;
    let dbTotalOut = 0;
    for (const page of seoPageRows) {
      if (page.status !== "published" || page.noindex || !canonicalTarget(page, SITE_URL)) continue;
      const inCount = page.internalLinkMetric?.inboundLinks ?? (inboundSet.has(page.id) ? 1 : 0);
      dbTotalIn += inCount;
      if (inCount === 0) dbOrphanCount += 1;
      else if (inCount <= orphanThresholds.lowIncomingMax) dbLowCount += 1;
      else if (inCount <= orphanThresholds.moderateIncomingMax) dbModerateCount += 1;
      else dbWellCount += 1;

      if (page.internalLinkMetric) {
        dbTotalOut += page.internalLinkMetric.outboundLinks ?? 0;
        if ((page.internalLinkMetric.outboundLinks ?? 0) === 0) dbZeroOutCount += 1;
      }
    }

    const fallbackStats = {
      totalPublishedPages: publishedDestinations || publishedPages,
      totalEligiblePublished: eligibleDestinations || indexablePages,
      totalOrphanPages: completedFullScan ? Math.max(0, (eligibleDestinations || indexablePages) - inboundSet.size) : dbOrphanCount,
      lowIncomingPages: dbLowCount,
      moderatelyLinkedPages: dbModerateCount,
      wellLinkedPages: dbWellCount,
      zeroOutgoingPages: dbZeroOutCount,
      unscannedOutgoingPages: Math.max(0, (publishedDestinations || publishedPages) - scannedSeoCount),
      totalIncomingLinks: dbTotalIn,
      totalOutgoingLinks: dbTotalOut,
      orphanPercentage: (eligibleDestinations || indexablePages)
        ? Number((((completedFullScan ? Math.max(0, (eligibleDestinations || indexablePages) - inboundSet.size) : dbOrphanCount) / (eligibleDestinations || indexablePages)) * 100).toFixed(1))
        : 0,
      resolvedOrphanPages: 0,
    };

    const orphanStats = snapshot?.stats || fallbackStats;
    const scanCoverage = snapshot?.scanCoverage
      ? {
          ...snapshot.scanCoverage,
          seoPagesScanned: scannedSeoCount,
          seoPagesTotal: indexablePages,
        }
      : {
          fullCoverage: false,
          coveragePercent: (eligibleDestinations || indexablePages)
            ? Number(((scannedSeoCount / (eligibleDestinations || indexablePages)) * 100).toFixed(1))
            : 0,
          totalEligiblePublished: eligibleDestinations || indexablePages,
          totalScannedPublished: scannedSeoCount,
          seoPagesScanned: scannedSeoCount,
          seoPagesTotal: indexablePages,
          blogsScanned: 0,
          staticPagesScanned: 0,
          crawledPublicPages: 0,
          crawlFailedPages: 0,
          crawlSkippedPages: 0,
          lastCrawledAt: null,
          navLinksCount: 0,
          footerLinksCount: 0,
          sitemapOnlyUnscannedCount: Math.max(0, (eligibleDestinations || indexablePages) - scannedSeoCount),
          limitations: ["Open Pages & Scan to compute live blog, template, and public HTML crawl coverage."],
        };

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
        orphanPages: snapshot?.stats?.totalOrphanPages ?? (completedFullScan ? Math.max(0, indexablePages - inboundTargets.length) : 0),
        scannedPages: completedFullScan ? indexablePages : scannedSeoCount,
        brokenLinks,
        opportunities: pendingSuggestions + manualReviewSuggestions,
        highConfidenceOpportunities: pendingSuggestions,
        manualReviewOpportunities: manualReviewSuggestions,
        activeRules,
      },
      orphanStats,
      orphanThresholds,
      scoringConfig,
      capacityPolicy: await getCapacityPolicy(prisma, settings),
      scanCoverage,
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
