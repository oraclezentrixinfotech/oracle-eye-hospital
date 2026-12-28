import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import {
  buildDestinationTopicProfile,
  checkAnchorDestinationCompatibility,
} from "@/lib/internalLinkingRelevance.mjs";
import {
  ensureDestinationsBootstrapped,
  normalizeDestinationUrl,
  validateAndUpsertCustomDestination,
} from "@/lib/internalLinkingDestinations";

export const VALID_RULE_CATEGORIES = new Set(["category", "service", "location"]);

function normalizeHeaderKey(key) {
  return String(key || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

export function normalizeCategoryValue(rawCategory) {
  const cleaned = String(rawCategory || "").trim().toLowerCase();
  if (!cleaned) return { ok: true, value: "category" };
  if (VALID_RULE_CATEGORIES.has(cleaned)) return { ok: true, value: cleaned };
  if (["seo_page", "seo", "blog", "doctor", "homepage", "info", "topic", "condition"].includes(cleaned)) {
    return { ok: true, value: "category" };
  }
  if (["services", "treatment", "procedure", "clinic"].includes(cleaned)) {
    return { ok: true, value: "service" };
  }
  if (["city", "area", "near", "locations", "branch"].includes(cleaned)) {
    return { ok: true, value: "location" };
  }
  return { ok: false, value: cleaned };
}

export function parseAnchorVariations(rawValue) {
  if (Array.isArray(rawValue)) {
    return [...new Set(rawValue.map((v) => String(v || "").trim().replace(/\s+/g, " ")).filter(Boolean))].slice(0, 20);
  }
  const str = String(rawValue || "").trim();
  if (!str) return [];
  const seen = new Set();
  const list = [];
  for (const part of str.split(",")) {
    const cleaned = part.trim().replace(/\s+/g, " ");
    if (!cleaned || cleaned.length > 160) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(cleaned);
    if (list.length >= 20) break;
  }
  return list;
}

export function parseMappingsSpreadsheetBuffer(buffer) {
  const workbook = XLSX.read(buffer, { type: "buffer", raw: false });
  const firstSheetName = workbook.SheetNames?.[0];
  if (!firstSheetName) {
    throw new Error("The uploaded file has no worksheets.");
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: "", blankrows: false });
  if (!rawRows.length) {
    throw new Error("The uploaded file is empty.");
  }

  const parsed = rawRows.map((rowObj, idx) => {
    const normalized = {};
    for (const [k, v] of Object.entries(rowObj)) {
      normalized[normalizeHeaderKey(k)] = v;
    }
    const keyword = String(normalized.keyword ?? normalized.primary_keyword ?? "").trim().replace(/\s+/g, " ");
    const anchorVariationsRaw = String(
      normalized.anchor_variations ?? normalized.anchors ?? normalized.variations ?? ""
    ).trim();
    const categoryRaw = String(normalized.category ?? "category").trim();
    const destinationUrl = String(
      normalized.destination_url ?? normalized.target_url ?? normalized.url ?? normalized.destination ?? ""
    ).trim();

    return {
      rowNumber: idx + 2,
      keyword,
      anchorVariationsRaw,
      anchorVariations: parseAnchorVariations(anchorVariationsRaw),
      categoryRaw,
      destinationUrl,
    };
  });

  return parsed;
}

export function buildMappingsWorkbookBuffer(rows, format = "xlsx") {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Keyword Mappings");

  if (format === "csv") {
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    return {
      buffer: Buffer.from(csv, "utf8"),
      contentType: "text/csv; charset=utf-8",
      ext: "csv",
    };
  }

  const xlsxBuffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  return {
    buffer: Buffer.from(xlsxBuffer),
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ext: "xlsx",
  };
}

export async function analyzeImportedRuleRows(rawRows, { allowLiveLookup = false } = {}) {
  await ensureDestinationsBootstrapped();

  const [destinations, existingRules] = await Promise.all([
    prisma.internalDestination.findMany(),
    prisma.internalLinkRule.findMany({
      include: {
        destination: { select: { id: true, path: true, canonicalUrl: true, title: true } },
        targetPage: { select: { id: true, slug: true, h1Title: true, canonicalUrl: true } },
      },
    }),
  ]);

  const destByPath = new Map(destinations.map((d) => [d.path.toLowerCase(), d]));
  const existingByKeywordDest = new Set();
  const existingByKeywordPath = new Set();
  const existingKeywordMap = new Map();

  for (const rule of existingRules) {
    const kw = rule.keyword.toLowerCase();
    const destId = rule.destinationId || null;
    const pathKey = rule.destination?.path?.toLowerCase() || (rule.targetPage?.slug ? `/${rule.targetPage.slug.toLowerCase()}` : "");
    if (destId) existingByKeywordDest.add(`${kw}::${destId}`);
    if (pathKey) {
      existingByKeywordPath.add(`${kw}::${pathKey}`);
      if (!existingKeywordMap.has(kw)) existingKeywordMap.set(kw, []);
      existingKeywordMap.get(kw).push({ id: rule.id, path: pathKey, destinationId: destId, title: rule.destination?.title || rule.targetPage?.h1Title || pathKey });
    }
  }

  const seenInFileKeywordDest = new Set();
  const seenInFileKeywordPaths = new Map();
  const liveCache = new Map();

  const analyzed = [];
  for (const row of rawRows) {
    const issues = [];
    const warnings = [];
    const keyword = String(row.keyword || "").trim().replace(/\s+/g, " ");
    const anchorVariations = Array.isArray(row.anchorVariations)
      ? row.anchorVariations
      : parseAnchorVariations(row.anchorVariationsRaw);
    const catNorm = normalizeCategoryValue(row.categoryRaw || row.category);
    const rawDestUrl = String(row.destinationUrl || row.normalizedUrl || "").trim();

    if (keyword.length < 2 || keyword.length > 160) {
      issues.push("Keyword must be 2–160 characters.");
    }
    if (!catNorm.ok) {
      issues.push(`Invalid category "${row.categoryRaw}". Use category, service, or location.`);
    }

    const urlNorm = normalizeDestinationUrl(rawDestUrl);
    let resolvedDest = null;

    if (!urlNorm.ok) {
      issues.push(urlNorm.reason);
    } else {
      resolvedDest = destByPath.get(urlNorm.path.toLowerCase()) || null;
      if (!resolvedDest && allowLiveLookup && row.approved !== false) {
        if (liveCache.has(urlNorm.path)) {
          resolvedDest = liveCache.get(urlNorm.path);
        } else {
          const check = await validateAndUpsertCustomDestination(urlNorm.canonicalUrl, { save: true });
          resolvedDest = check.ok ? check.destination : { isEligible: false, validationStatus: check.errorCode, error: check.error };
          liveCache.set(urlNorm.path, resolvedDest);
          if (check.ok) destByPath.set(urlNorm.path.toLowerCase(), check.destination);
        }
      }

      if (!resolvedDest) {
        issues.push(`Destination "${urlNorm.path}" was not found in the synced destination registry. Sync sitemap or validate it first.`);
      } else if (!resolvedDest.isEligible || resolvedDest.isPublished === false || resolvedDest.isIndexable === false) {
        issues.push(
          resolvedDest.error ||
            `Destination "${urlNorm.path}" is ineligible (${resolvedDest.validationStatus || "unpublished/noindex"}).`
        );
      } else {
        if (resolvedDest.needsReview) {
          warnings.push(resolvedDest.reviewReason || "Destination flagged for review.");
        }
        const destProfile = buildDestinationTopicProfile(resolvedDest);
        const kwCompat = checkAnchorDestinationCompatibility(keyword, destProfile, { isRuleMatch: true });
        if (!kwCompat.compatible) {
          issues.push(kwCompat.reason);
        }
      }
    }

    let status = "valid";
    const kwLower = keyword.toLowerCase();
    const destId = resolvedDest?.id || null;
    const destPathLower = resolvedDest?.path?.toLowerCase() || (urlNorm.ok ? urlNorm.path.toLowerCase() : "");

    if (issues.length > 0) {
      status = "invalid";
    } else if (destId && seenInFileKeywordDest.has(`${kwLower}::${destId}`)) {
      status = "duplicate";
      issues.push("Duplicate keyword and destination in uploaded file.");
    } else if (
      (destId && existingByKeywordDest.has(`${kwLower}::${destId}`)) ||
      (destPathLower && existingByKeywordPath.has(`${kwLower}::${destPathLower}`))
    ) {
      status = "duplicate";
      issues.push("Mapping already exists in database for this keyword and destination.");
    } else {
      const existingForKw = existingKeywordMap.get(kwLower) || [];
      const conflictingDb = existingForKw.find((entry) => entry.path !== destPathLower);
      const filePaths = seenInFileKeywordPaths.get(kwLower);
      const conflictingFile = filePaths && [...filePaths].some((p) => p !== destPathLower);
      if (conflictingDb) {
        status = "conflict";
        warnings.push(`Conflicts with existing mapping pointing to ${conflictingDb.path}.`);
      } else if (conflictingFile) {
        status = "conflict";
        warnings.push("Same keyword appears in file pointing to a different destination URL.");
      }
    }

    if (kwLower && destId) {
      seenInFileKeywordDest.add(`${kwLower}::${destId}`);
    }
    if (kwLower && destPathLower) {
      if (!seenInFileKeywordPaths.has(kwLower)) seenInFileKeywordPaths.set(kwLower, new Set());
      seenInFileKeywordPaths.get(kwLower).add(destPathLower);
    }

    analyzed.push({
      rowNumber: row.rowNumber,
      keyword,
      anchorVariations,
      anchorVariationsRaw: anchorVariations.join(", "),
      category: catNorm.ok ? catNorm.value : "category",
      destinationUrl: rawDestUrl,
      normalizedUrl: resolvedDest?.canonicalUrl || (urlNorm.ok ? urlNorm.canonicalUrl : null),
      destinationId: resolvedDest?.id || null,
      targetPageId: resolvedDest?.seoPageId || null,
      destinationTitle: resolvedDest?.title || null,
      destinationCategory: resolvedDest?.category || null,
      status,
      issues,
      warnings,
      approved: status === "valid",
    });
  }

  const counts = {
    total: analyzed.length,
    valid: analyzed.filter((r) => r.status === "valid").length,
    invalid: analyzed.filter((r) => r.status === "invalid").length,
    duplicate: analyzed.filter((r) => r.status === "duplicate").length,
    conflict: analyzed.filter((r) => r.status === "conflict").length,
  };

  return { rows: analyzed, counts };
}

export const DEFAULT_IMPORT_BATCH_SIZE = 100;

export function resolveImportBatchSize(requested) {
  const fallback = Number.parseInt(process.env.INTERNAL_LINK_IMPORT_BATCH_SIZE || "", 10);
  const raw = requested !== undefined && requested !== null ? Number(requested) : fallback;
  if (!Number.isInteger(raw) || raw < 1) return DEFAULT_IMPORT_BATCH_SIZE;
  return Math.min(500, Math.max(10, raw));
}

export async function insertValidatedRulesTransactionally(eligibleRows, { batchSize } = {}) {
  const size = resolveImportBatchSize(batchSize);
  const now = new Date();
  const payloadRows = eligibleRows.map((row) => ({
    keyword: String(row.keyword).trim(),
    anchorVariations: Array.isArray(row.anchorVariations) ? row.anchorVariations : [],
    category: String(row.category || "category"),
    active: true,
    destinationId: Number(row.destinationId),
    targetPageId: row.targetPageId ? Number(row.targetPageId) : null,
    updatedAt: now,
  }));

  const chunks = [];
  for (let i = 0; i < payloadRows.length; i += size) {
    chunks.push(payloadRows.slice(i, i + size));
  }

  const insertedCount = await prisma.$transaction(
    async (tx) => {
      let totalInserted = 0;
      for (const chunk of chunks) {
        const res = await tx.internalLinkRule.createMany({
          data: chunk,
          skipDuplicates: false,
        });
        totalInserted += res.count;
      }
      return totalInserted;
    },
    { maxWait: 10000, timeout: 60000 }
  );

  return { insertedCount, batches: chunks.length, batchSize: size };
}
