import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import {
  computeDryRunCapacityReport,
  getCapacityPolicy,
  getInternalLinkSettings,
  getScoringConfig,
  saveCapacityPolicy,
  saveScoringConfig,
} from "@/lib/internalLinkingService";
import { getOrphanThresholdSettings, saveOrphanThresholdSettings } from "@/lib/internalLinkingOrphans";
import { handleInternalLinkApiError } from "@/lib/internalLinkingApiError";

export const dynamic = "force-dynamic";

export async function GET(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";
    const [settings, thresholds, scoringConfig, capacityPolicy] = await Promise.all([
      getInternalLinkSettings(),
      getOrphanThresholdSettings(),
      getScoringConfig(),
      getCapacityPolicy(),
    ]);
    const dryRunReport = dryRun ? await computeDryRunCapacityReport(capacityPolicy) : null;
    return NextResponse.json({
      ...settings,
      ...thresholds,
      scoringConfig,
      capacityPolicy,
      ...(dryRunReport ? { dryRunReport } : {}),
    });
  } catch (error) {
    return handleInternalLinkApiError("GET /api/admin/internal-links/settings", error, "Failed to load linking settings.");
  }
}

export async function POST(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const body = await request.json().catch(() => ({}));
    const policyOverride = body?.capacityPolicy && typeof body.capacityPolicy === "object" ? body.capacityPolicy : null;
    const report = await computeDryRunCapacityReport(policyOverride);
    return NextResponse.json(report);
  } catch (error) {
    return handleInternalLinkApiError("POST /api/admin/internal-links/settings", error, "Failed to run dry-run capacity report.");
  }
}

export async function PUT(request) {
  if (!isAdmin()) return unauthorized();
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid settings request." }, { status: 400 });
    }
    const maxLinksPerPage = Number(body.maxLinksPerPage);
    const relevanceThreshold = Number(body.relevanceThreshold);
    const batchSize = Number(body.batchSize);
    const lowIncomingMax = body.lowIncomingMax === undefined ? 2 : Number(body.lowIncomingMax);
    const moderateIncomingMax = body.moderateIncomingMax === undefined ? 5 : Number(body.moderateIncomingMax);

    if (!Number.isInteger(maxLinksPerPage) || maxLinksPerPage < 1 || maxLinksPerPage > 30) {
      return NextResponse.json({ error: "Maximum links per page must be from 1 to 30." }, { status: 400 });
    }
    if (!Number.isFinite(relevanceThreshold) || relevanceThreshold < 0.3 || relevanceThreshold > 0.98) {
      return NextResponse.json({ error: "Relevance threshold must be from 0.30 to 0.98." }, { status: 400 });
    }
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) {
      return NextResponse.json({ error: "Scan batch size must be from 1 to 100." }, { status: 400 });
    }
    if (!Number.isInteger(lowIncomingMax) || lowIncomingMax < 1 || lowIncomingMax > 10) {
      return NextResponse.json({ error: "Low incoming link max must be between 1 and 10." }, { status: 400 });
    }
    if (!Number.isInteger(moderateIncomingMax) || moderateIncomingMax <= lowIncomingMax || moderateIncomingMax > 30) {
      return NextResponse.json({ error: "Moderately linked max must be greater than low limit and at most 30." }, { status: 400 });
    }

    const [settings, thresholds, scoringConfig, capacityPolicy] = await Promise.all([
      prisma.internalLinkSettings.upsert({
        where: { id: 1 },
        update: { maxLinksPerPage, relevanceThreshold, batchSize },
        create: { id: 1, maxLinksPerPage, relevanceThreshold, batchSize },
      }),
      saveOrphanThresholdSettings({ lowIncomingMax, moderateIncomingMax }),
      body.scoringConfig ? saveScoringConfig(body.scoringConfig) : getScoringConfig(),
      saveCapacityPolicy(body.capacityPolicy || {}, prisma, maxLinksPerPage),
    ]);

    return NextResponse.json({
      ...settings,
      ...thresholds,
      scoringConfig,
      capacityPolicy,
    });
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
    return handleInternalLinkApiError("PUT /api/admin/internal-links/settings", error, "Failed to save linking settings.");
  }
}
