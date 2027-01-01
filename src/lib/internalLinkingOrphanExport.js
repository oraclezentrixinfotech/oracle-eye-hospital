import * as XLSX from "xlsx";
import { queryOrphanDirectory } from "@/lib/internalLinkingOrphans";

export async function buildOrphanPagesWorkbookBuffer(filters = {}, format = "xlsx") {
  const exportedAt = new Date().toISOString();
  const result = await queryOrphanDirectory({
    ...filters,
    page: 1,
    exportAll: true,
  });

  const exportRows = result.rows.map((row) => ({
    "Page title": row.title,
    "Page URL": row.canonicalUrl,
    "Page type": row.pageType.replace(/_/g, " "),
    "Medical category": row.primaryCategoryName || "Uncategorized",
    "Publication status": `${row.status}${row.isIndexable ? "" : " (noindex)"}`,
    "Incoming links": row.inboundLinks,
    "Outgoing links": row.sourceWasScanned ? row.outboundLinks : "Not scanned",
    "Orphan status": row.orphanStatus?.label || "Unknown",
    "Suggested source pages": row.suggestedSourcePages?.length
      ? row.suggestedSourcePages.map((s) => `${s.sourceTitle} (${s.sourcePath})`).join("; ")
      : "None queued (run Find Opportunities)",
    "Available opportunities": row.availableOpportunities,
    Priority: row.priority,
    "Last scanned date": row.sourceWasScanned && row.lastScannedAt
      ? new Date(row.lastScannedAt).toISOString().slice(0, 10)
      : "Not scanned",
  }));

  const worksheet = XLSX.utils.json_to_sheet(
    exportRows.length
      ? exportRows
      : [
          {
            "Page title": "No matching pages found",
            "Page URL": "",
            "Page type": "",
            "Medical category": "",
            "Publication status": "",
            "Incoming links": 0,
            "Outgoing links": "Not scanned",
            "Orphan status": "",
            "Suggested source pages": "",
            "Available opportunities": 0,
            Priority: "",
            "Last scanned date": "",
          },
        ]
  );
  worksheet["!cols"] = [
    { wch: 38 },
    { wch: 48 },
    { wch: 16 },
    { wch: 18 },
    { wch: 15 },
    { wch: 16 },
    { wch: 30 },
    { wch: 48 },
    { wch: 22 },
    { wch: 12 },
    { wch: 18 },
  ];

  const summaryRows = [
    { Metric: "Export timestamp (UTC)", Value: exportedAt },
    { Metric: "Exported record count", Value: exportRows.length },
    { Metric: "Filter - Link health", Value: filters.linkHealth || "orphan" },
    { Metric: "Filter - Publication status", Value: filters.status || "published" },
    { Metric: "Filter - Page type", Value: filters.pageType || "all" },
    { Metric: "Filter - Search query", Value: filters.search || "(none)" },
    { Metric: "Sitewide coverage %", Value: `${result.scanCoverage?.coveragePercent ?? 0}%` },
    { Metric: "DB SEO pages scanned", Value: `${result.scanCoverage?.seoPagesScanned ?? 0} / ${result.scanCoverage?.seoPagesTotal ?? 0}` },
    { Metric: "Published blogs scanned", Value: result.scanCoverage?.blogsScanned ?? 0 },
    { Metric: "Static templates scanned", Value: result.scanCoverage?.staticPagesScanned ?? 0 },
    { Metric: "Public HTML URLs crawled", Value: result.scanCoverage?.crawledPublicPages ?? 0 },
    { Metric: "Unscanned eligible URLs", Value: result.scanCoverage?.sitemapOnlyUnscannedCount ?? 0 },
    { Metric: "Total published pages", Value: result.stats?.totalPublishedPages ?? 0 },
    { Metric: "Total orphan pages (0 incoming)", Value: result.stats?.totalOrphanPages ?? 0 },
    { Metric: "Orphan page percentage", Value: `${result.stats?.orphanPercentage ?? 0}%` },
    { Metric: `Low incoming links (1–${result.thresholds?.lowIncomingMax ?? 2})`, Value: result.stats?.lowIncomingPages ?? 0 },
    { Metric: `Moderately linked (${(result.thresholds?.lowIncomingMax ?? 2) + 1}–${result.thresholds?.moderateIncomingMax ?? 5})`, Value: result.stats?.moderatelyLinkedPages ?? 0 },
    { Metric: `Well-linked (${(result.thresholds?.moderateIncomingMax ?? 5) + 1}+)`, Value: result.stats?.wellLinkedPages ?? 0 },
    { Metric: "Confirmed zero outgoing links (scanned only)", Value: result.stats?.zeroOutgoingPages ?? 0 },
    { Metric: "Unscanned outgoing pages", Value: result.stats?.unscannedOutgoingPages ?? 0 },
    { Metric: "Total unique contextual incoming links", Value: result.stats?.totalIncomingLinks ?? 0 },
    { Metric: "Total unique contextual outgoing links", Value: result.stats?.totalOutgoingLinks ?? 0 },
    { Metric: "Resolved orphan pages", Value: result.stats?.resolvedOrphanPages ?? 0 },
  ];
  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  summarySheet["!cols"] = [{ wch: 42 }, { wch: 42 }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Orphan Pages Report");
  XLSX.utils.book_append_sheet(workbook, summarySheet, "Export Summary");

  if (format === "csv") {
    return {
      buffer: Buffer.from(XLSX.utils.sheet_to_csv(worksheet), "utf8"),
      contentType: "text/csv; charset=utf-8",
      ext: "csv",
      exportedCount: exportRows.length,
      exportedAt,
    };
  }

  return {
    buffer: Buffer.from(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" })),
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ext: "xlsx",
    exportedCount: exportRows.length,
    exportedAt,
  };
}
