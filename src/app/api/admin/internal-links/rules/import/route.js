import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import {
  analyzeImportedRuleRows,
  insertValidatedRulesTransactionally,
  parseMappingsSpreadsheetBuffer,
} from "@/lib/internalLinkingExcel";

export const dynamic = "force-dynamic";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = 2000;

export async function POST(request) {
  if (!isAdmin()) return unauthorized();
  let mode = "unknown";
  let rowCount = 0;
  let eligibleCount = 0;
  try {
    const contentType = request.headers.get("content-type") || "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      mode = String(formData.get("mode") || "preview");
      const allowLiveLookup = formData.get("allowLiveLookup") === "true";
      const batchSizeParam = formData.get("batchSize");

      if (!file || typeof file.arrayBuffer !== "function") {
        return NextResponse.json({ error: "Please attach an Excel (.xlsx/.xls) or CSV (.csv) file." }, { status: 400 });
      }
      if (file.size > MAX_FILE_BYTES) {
        return NextResponse.json({ error: "Uploaded file exceeds the 10 MB limit." }, { status: 400 });
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      const rawRows = parseMappingsSpreadsheetBuffer(buffer);
      rowCount = rawRows.length;
      if (rawRows.length > MAX_ROWS) {
        return NextResponse.json({ error: `Import is limited to ${MAX_ROWS} rows per file.` }, { status: 400 });
      }

      const analysis = await analyzeImportedRuleRows(rawRows, { allowLiveLookup });
      if (mode === "preview") {
        return NextResponse.json({ mode: "preview", ...analysis });
      }

      const toInsert = analysis.rows.filter((r) => r.status === "valid" && r.destinationId);
      eligibleCount = toInsert.length;
      if (!toInsert.length) {
        return NextResponse.json(
          {
            error: "No valid non-duplicate mappings found to import.",
            insertedCount: 0,
            skippedCount: analysis.rows.length - analysis.counts.invalid,
            failedCount: analysis.counts.invalid,
            ...analysis,
          },
          { status: 400 }
        );
      }

      const { insertedCount, batches, batchSize } = await insertValidatedRulesTransactionally(toInsert, {
        batchSize: batchSizeParam ? Number(batchSizeParam) : undefined,
      });

      const failedCount = analysis.counts.invalid;
      const skippedCount = Math.max(0, analysis.rows.length - insertedCount - failedCount);

      return NextResponse.json({
        ok: true,
        mode: "commit",
        insertedCount,
        createdCount: insertedCount,
        skippedCount,
        failedCount,
        batches,
        batchSize,
        counts: analysis.counts,
      });
    }

    mode = "commit";
    const body = await request.json();
    if (!body || typeof body !== "object" || !Array.isArray(body.rows)) {
      return NextResponse.json({ error: "Expected rows array for import confirmation." }, { status: 400 });
    }
    rowCount = body.rows.length;
    if (body.rows.length > MAX_ROWS) {
      return NextResponse.json({ error: `Import is limited to ${MAX_ROWS} rows per batch.` }, { status: 400 });
    }

    const allowConflicts = Boolean(body.allowConflicts);
    const analysis = await analyzeImportedRuleRows(body.rows, {
      allowLiveLookup: Boolean(body.allowLiveLookup),
    });

    const approvedSet = new Set(
      body.rows.filter((r) => r.approved !== false).map((r) => Number(r.rowNumber))
    );

    const eligibleRows = analysis.rows.filter((row) => {
      if (!approvedSet.has(row.rowNumber) || !row.destinationId) return false;
      if (row.status === "valid") return true;
      if (row.status === "conflict" && allowConflicts) return true;
      return false;
    });
    eligibleCount = eligibleRows.length;

    if (!eligibleRows.length) {
      const skippedCount = analysis.rows.length - analysis.counts.invalid;
      return NextResponse.json(
        {
          error:
            analysis.counts.duplicate > 0 && analysis.counts.valid === 0
              ? `No new mappings to insert (${analysis.counts.duplicate} duplicate(s) already exist in the database).`
              : "No valid approved rows to save.",
          insertedCount: 0,
          createdCount: 0,
          skippedCount,
          failedCount: analysis.counts.invalid,
          ...analysis,
        },
        { status: 400 }
      );
    }

    const { insertedCount, batches, batchSize } = await insertValidatedRulesTransactionally(eligibleRows, {
      batchSize: body.batchSize,
    });

    const failedCount = analysis.counts.invalid;
    const skippedCount = Math.max(0, analysis.rows.length - insertedCount - failedCount);

    return NextResponse.json({
      ok: true,
      mode: "commit",
      insertedCount,
      createdCount: insertedCount,
      skippedCount,
      failedCount,
      batches,
      batchSize,
      counts: analysis.counts,
    });
  } catch (error) {
    console.error("POST /api/admin/internal-links/rules/import error:", {
      mode,
      rowCount,
      eligibleCount,
      code: error?.code || null,
      meta: error?.meta || null,
      message: error?.message || String(error),
      stack: error?.stack || null,
    });
    if (error?.code === "P2002") {
      return NextResponse.json(
        { error: "Transaction rolled back because a duplicate keyword mapping already exists for one of the destinations." },
        { status: 409 }
      );
    }
    if (error?.code === "P2003") {
      return NextResponse.json(
        { error: "Transaction rolled back because a referenced destination page could not be found. Re-sync the sitemap and try again." },
        { status: 400 }
      );
    }
    if (error?.code === "P2028") {
      return NextResponse.json(
        { error: "Import transaction timed out before completion; no partial mappings were saved. Try a smaller batch or retry." },
        { status: 504 }
      );
    }
    if (error?.code === "P1001" || error?.code === "P1002") {
      return NextResponse.json(
        { error: "Database connection timed out; no mappings were saved. Please retry in a few seconds." },
        { status: 503 }
      );
    }
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "Invalid JSON request payload." }, { status: 400 });
    }
    return NextResponse.json({ error: error?.message || "Failed to process bulk import." }, { status: 500 });
  }
}
