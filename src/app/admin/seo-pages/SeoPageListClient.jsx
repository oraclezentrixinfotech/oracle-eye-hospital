"use client";

import { useState, useEffect, useCallback, useMemo, memo } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Plus, Edit2, Trash2, Eye, UploadCloud, Download, ChevronDown, FileSpreadsheet, X, Copy, Check } from "lucide-react";
import DataTable from "../components/DataTable";
import ConfirmModal from "../components/ConfirmModal";
import { toast } from "../components/Toast";
import { normalizeCanonicalUrl } from "@/lib/siteUrl";
import {
  getCachedSeoReferences,
  fetchSeoReferences,
  invalidateSeoReferencesCache,
  saveSeoPagesListUrl,
} from "./seoReferencesCache";
import "../admin.css";
import "../components/datatable.css";

const DocumentImportModal = dynamic(() => import("./components/DocumentImportModal"), {
  ssr: false,
});

function formatDate(iso) {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

const TitleCell = memo(function TitleCell({ r, onPrefetch }) {
  const [expanded, setExpanded] = useState(false);
  const isLong = (r.h1Title || "").length > 55;
  const editHref = `/admin/seo-pages/${r.id}/edit`;

  return (
    <div style={{ maxWidth: 320, minWidth: 180 }}>
      <div
        style={{
          display: "-webkit-box",
          WebkitLineClamp: expanded ? "unset" : 2,
          WebkitBoxOrient: "vertical",
          overflow: expanded ? "visible" : "hidden",
          lineHeight: "1.4",
        }}
      >
        <Link
          href={editHref}
          prefetch={false}
          onMouseEnter={() => onPrefetch?.(editHref)}
          onFocus={() => onPrefetch?.(editHref)}
          title={`Click to edit: ${r.h1Title}`}
          style={{ fontWeight: 600, color: "#0f766e", fontSize: 13.5, textDecoration: "none" }}
        >
          {r.h1Title}
        </Link>
      </div>

      {isLong && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setExpanded(!expanded);
          }}
          style={{
            background: "none",
            border: "none",
            color: "#0284c7",
            cursor: "pointer",
            padding: 0,
            fontSize: 11,
            fontWeight: 600,
            marginTop: 2,
            display: "inline-block",
          }}
        >
          {expanded ? "Show less" : "Read more"}
        </button>
      )}

      {r.heroBadge && (
        <div
          title={r.heroBadge}
          style={{
            fontSize: 11,
            color: "#0d9488",
            fontWeight: 500,
            marginTop: 3,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            maxWidth: 280,
          }}
        >
          {r.heroBadge}
        </div>
      )}
    </div>
  );
});

const SlugCell = memo(function SlugCell({ slug }) {
  const [expanded, setExpanded] = useState(false);
  const isLong = (slug || "").length > 32;

  return (
    <div style={{ maxWidth: 220, minWidth: 140 }}>
      <div
        style={{
          display: "-webkit-box",
          WebkitLineClamp: expanded ? "unset" : 2,
          WebkitBoxOrient: "vertical",
          overflow: expanded ? "visible" : "hidden",
          lineHeight: "1.4",
          wordBreak: "break-all",
          overflowWrap: "anywhere",
        }}
      >
        <code
          style={{
            fontSize: 11.5,
            color: "#374151",
            background: "#f3f4f6",
            padding: "2px 6px",
            borderRadius: 4,
            display: "inline-block",
            wordBreak: "break-all",
            overflowWrap: "anywhere",
          }}
        >
          {slug}
        </code>
      </div>

      {isLong && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setExpanded(!expanded);
          }}
          style={{
            background: "none",
            border: "none",
            color: "#0284c7",
            cursor: "pointer",
            padding: 0,
            fontSize: 11,
            fontWeight: 600,
            marginTop: 2,
            display: "inline-block",
          }}
        >
          {expanded ? "Show less" : "Read more"}
        </button>
      )}
    </div>
  );
});

const ActionButtons = memo(function ActionButtons({ r, onOpenDelete, onPrefetch }) {
  const [copied, setCopied] = useState(false);
  const cleanSlug = String(r.slug || "").trim().replace(/^\/+/, "");
  const editHref = `/admin/seo-pages/${r.id}/edit`;
  const liveUrl = normalizeCanonicalUrl(r.canonicalUrl || cleanSlug);

  async function handleCopyUrl() {
    let ok = false;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(liveUrl);
        ok = true;
      }
    } catch {
      ok = false;
    }

    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = liveUrl;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }

    if (ok) {
      setCopied(true);
      toast(`Copied: ${liveUrl}`, "success");
      setTimeout(() => setCopied(false), 1600);
    } else {
      toast("Could not copy URL.", "error");
    }
  }

  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
      <a
        href={`/${cleanSlug}`}
        target="_blank"
        rel="noopener noreferrer"
        title="View live page"
        className="adt-action-btn adt-action-view"
      >
        <Eye size={15} color="#2563eb" strokeWidth={2} />
      </a>

      <Link
        href={editHref}
        prefetch={false}
        onMouseEnter={() => onPrefetch?.(editHref)}
        onFocus={() => onPrefetch?.(editHref)}
        title="Edit page"
        className="adt-action-btn adt-action-edit"
      >
        <Edit2 size={14} color="#b45309" strokeWidth={2} />
      </Link>

      <button
        type="button"
        onClick={handleCopyUrl}
        title={copied ? "Copied!" : `Copy URL (${liveUrl})`}
        aria-label="Copy page URL"
        className={`adt-action-btn adt-action-copy ${copied ? "is-copied" : ""}`}
      >
        {copied ? (
          <Check size={15} color="#15803d" strokeWidth={2.4} />
        ) : (
          <Copy size={14} color="#0f766e" strokeWidth={2} />
        )}
        {copied && <span className="adt-copied-badge">Copied!</span>}
      </button>

      <button
        type="button"
        title="Delete page"
        onClick={() => onOpenDelete(r)}
        className="adt-action-btn adt-action-delete"
      >
        <Trash2 size={15} color="#dc2626" strokeWidth={2} />
      </button>
    </div>
  );
});

const StatusCell = memo(function StatusCell({ r, onStatusChange }) {
  const [updating, setUpdating] = useState(false);
  const isPublished = r.status === "published";

  async function handleToggle(nextStatus) {
    if (nextStatus === r.status || updating) return;
    setUpdating(true);
    await onStatusChange(r.id, nextStatus, r.status);
    setUpdating(false);
  }

  return (
    <div style={{ display: "inline-flex", alignItems: "center", position: "relative" }}>
      <select
        value={r.status}
        disabled={updating}
        onChange={(e) => handleToggle(e.target.value)}
        aria-label="Change status"
        style={{
          appearance: "none",
          WebkitAppearance: "none",
          background: isPublished ? "#e8f5e9" : "#f1f5f9",
          color: isPublished ? "#2e7d32" : "#64748b",
          border: `1px solid ${isPublished ? "#a5d6a7" : "#cbd5e1"}`,
          padding: "3px 22px 3px 9px",
          borderRadius: 999,
          fontSize: 11.5,
          fontWeight: 700,
          cursor: updating ? "wait" : "pointer",
          outline: "none",
          transition: "all 0.15s ease",
          opacity: updating ? 0.6 : 1,
        }}
        title="Click to toggle between Published & Draft"
      >
        <option value="published">Published</option>
        <option value="draft">Draft</option>
      </select>
      <ChevronDown
        size={11}
        style={{
          position: "absolute",
          right: 7,
          pointerEvents: "none",
          color: isPublished ? "#2e7d32" : "#64748b",
          opacity: 0.8,
        }}
      />
    </div>
  );
});

export default function SeoPageListClient({ rows = [], serverPagination }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();

  const [listRows, setListRows] = useState(rows);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportStartDate, setExportStartDate] = useState("");
  const [exportEndDate, setExportEndDate] = useState("");
  const [downloadingExport, setDownloadingExport] = useState(false);
  const [importReferences, setImportReferences] = useState(() => getCachedSeoReferences());
  const [loadingImportReferences, setLoadingImportReferences] = useState(false);
  const [importReferencesError, setImportReferencesError] = useState("");

  // Persist current list URL (pagination, search, sort) so Back/Cancel/Save restores it
  useEffect(() => {
    const fullUrl = queryString ? `${pathname}?${queryString}` : pathname;
    saveSeoPagesListUrl(fullUrl);
  }, [pathname, queryString]);

  // Sync if parent rows change
  useEffect(() => {
    setListRows(rows);
  }, [rows]);

  const handlePrefetchRoute = useCallback((href) => {
    if (href) router.prefetch(href);
  }, [router]);

  const loadImportReferences = useCallback(async ({ force = false } = {}) => {
    if (!force) {
      const cached = getCachedSeoReferences();
      if (cached) {
        setImportReferences(cached);
        setImportReferencesError("");
        setLoadingImportReferences(false);
        return;
      }
    }

    setLoadingImportReferences(true);
    setImportReferencesError("");
    try {
      const data = await fetchSeoReferences({ force });
      setImportReferences(data);
    } catch (error) {
      setImportReferencesError(error?.message || "Failed to load SEO references.");
    } finally {
      setLoadingImportReferences(false);
    }
  }, []);

  function openImportModal() {
    // Open modal immediately without blocking on API calls
    setImportModalOpen(true);
    loadImportReferences();
  }

  const handleStatusChange = useCallback(async (pageId, nextStatus, oldStatus) => {
    // 1. Optimistic update
    setListRows((prev) =>
      prev.map((item) => (item.id === pageId ? { ...item, status: nextStatus } : item))
    );

    try {
      const res = await fetch(`/api/admin/seo-pages/${pageId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        // Rollback
        setListRows((prev) =>
          prev.map((item) => (item.id === pageId ? { ...item, status: oldStatus } : item))
        );
        toast(data.error || "Failed to update status.", "error");
      } else {
        invalidateSeoReferencesCache();
        toast(`Status changed to ${nextStatus === "published" ? "Published" : "Draft"}!`, "success");
        router.refresh();
      }
    } catch {
      // Rollback on network error
      setListRows((prev) =>
        prev.map((item) => (item.id === pageId ? { ...item, status: oldStatus } : item))
      );
      toast("Network error. Could not update status.", "error");
    }
  }, [router]);

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);

    try {
      const res = await fetch(`/api/admin/seo-pages/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast(data.error || "Delete failed.", "error");
      } else {
        invalidateSeoReferencesCache();
        toast("SEO page deleted successfully.", "success");
        setListRows((prev) => prev.filter((item) => item.id !== deleteTarget.id));
        router.refresh();
      }
    } catch {
      toast("Network error. Could not delete page.", "error");
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  }

  const columns = useMemo(() => [
    {
      key: "heroImage",
      label: "Image",
      sortable: false,
      render: (r) =>
        r.heroImage ? (
          <img
            src={r.heroImage}
            alt=""
            loading="lazy"
            style={{
              width: 48,
              height: 36,
              objectFit: "cover",
              borderRadius: 4,
              display: "block",
              border: "1px solid #e2e8f0",
            }}
          />
        ) : (
          <div
            style={{
              width: 48,
              height: 36,
              borderRadius: 4,
              background: "#f1f5f9",
              color: "#94a3b8",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 10,
              fontWeight: 600,
              border: "1px dashed #cbd5e1",
            }}
          >
            No img
          </div>
        ),
    },
    {
      key: "h1Title",
      label: "Title",
      sortable: true,
      render: (r) => <TitleCell r={r} onPrefetch={handlePrefetchRoute} />,
    },
    {
      key: "slug",
      label: "Slug",
      sortable: true,
      render: (r) => <SlugCell slug={r.slug} />,
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      render: (r) => <StatusCell r={r} onStatusChange={handleStatusChange} />,
    },
    {
      key: "createdAt",
      label: "Date",
      sortable: true,
      render: (r) => (
        <span style={{ color: "#6b7280", fontSize: 13, whiteSpace: "nowrap" }}>
          {formatDate(r.createdAt)}
        </span>
      ),
    },
    {
      key: "actions",
      label: "Actions",
      sortable: false,
      render: (r) => (
        <ActionButtons
          r={r}
          onOpenDelete={setDeleteTarget}
          onPrefetch={handlePrefetchRoute}
        />
      ),
    },
  ], [handlePrefetchRoute, handleStatusChange]);

  return (
    <>
      {/* Header Card - Slim, Sleek, Sticky & Single-line */}
      <div
        className="adt-header-card"
        style={{
          position: "sticky",
          top: 0,
          zIndex: 40,
          marginBottom: 16,
          padding: "10px 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "nowrap",
          gap: 12,
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 8,
          boxShadow: "0 4px 12px rgba(0,0,0,0.06)",
          minHeight: 52,
        }}
      >
        <div style={{ minWidth: 0, overflow: "hidden" }}>
          <h2
            style={{
              margin: 0,
              fontSize: 16,
              fontWeight: 700,
              color: "#0f172a",
              lineHeight: 1.3,
              whiteSpace: "nowrap",
            }}
          >
            Manage SEO Pages
          </h2>
          <p
            style={{
              margin: "2px 0 0 0",
              fontSize: 11.5,
              color: "#64748b",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            Create and manage keyword-targeted landing pages under{" "}
            <code
              style={{
                background: "#f1f5f9",
                padding: "1px 5px",
                borderRadius: 4,
                color: "#0f766e",
                fontSize: 11,
              }}
            >
              /[slug]
            </code>
            .
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            title="Export CSV spreadsheet containing SEO page titles and URLs (with date range filter)"
            style={{
              height: 32,
              padding: "0 11px",
              background: "#ffffff",
              borderColor: "#a7f3d0",
              border: "1px solid #a7f3d0",
              color: "#059669",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontSize: 12,
              fontWeight: 600,
              borderRadius: 6,
              whiteSpace: "nowrap",
              boxShadow: "0 1px 2px rgba(0,0,0,0.03)",
            }}
          >
            <FileSpreadsheet size={13} />
            <span>Export Sheet</span>
          </button>

          <a
            href="/api/admin/seo-pages/download-template"
            download="template.docx"
            title="Download Word Document Content Template (template.docx)"
            style={{
              height: 32,
              padding: "0 11px",
              background: "#ffffff",
              borderColor: "#e2e8f0",
              border: "1px solid #cbd5e1",
              color: "#475569",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              textDecoration: "none",
              fontSize: 12,
              fontWeight: 600,
              borderRadius: 6,
              whiteSpace: "nowrap",
              boxShadow: "0 1px 2px rgba(0,0,0,0.03)",
            }}
          >
            <Download size={13} />
            <span>Template (.docx)</span>
          </a>

          <button
            type="button"
            onClick={openImportModal}
            onMouseEnter={() => {
              import("./components/DocumentImportModal");
              if (!getCachedSeoReferences()) loadImportReferences();
            }}
            title="Import content from Word (.docx) or Text document"
            style={{
              height: 32,
              padding: "0 11px",
              background: "#ffffff",
              borderColor: "#bae6fd",
              border: "1px solid #bae6fd",
              color: "#0284c7",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontSize: 12,
              fontWeight: 600,
              borderRadius: 6,
              whiteSpace: "nowrap",
              boxShadow: "0 1px 2px rgba(0,0,0,0.03)",
            }}
          >
            <UploadCloud size={13} />
            <span>Import Page</span>
          </button>

          <Link
            href="/admin/seo-pages/new"
            prefetch={false}
            onMouseEnter={() => handlePrefetchRoute("/admin/seo-pages/new")}
            onFocus={() => handlePrefetchRoute("/admin/seo-pages/new")}
            title="Create a new keyword-targeted SEO Page"
            style={{
              height: 32,
              padding: "0 13px",
              background: "#0d9488",
              borderColor: "#0f766e",
              border: "1px solid #0f766e",
              color: "#ffffff",
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              textDecoration: "none",
              fontSize: 12,
              fontWeight: 600,
              borderRadius: 6,
              whiteSpace: "nowrap",
              boxShadow: "0 1px 2px rgba(13, 148, 136, 0.2)",
            }}
          >
            <Plus size={14} />
            <span>Add SEO Page</span>
          </Link>
        </div>
      </div>

      {/* Table Card */}
      <div className="adt-content-card">
        <DataTable
          columns={columns}
          rows={listRows}
          searchKeys={["h1Title", "slug", "metaTitle", "keywords", "heroBadge"]}
          serverPagination={serverPagination}
        />
      </div>

      {/* Export Sheet Modal with Date Filter */}
      {exportModalOpen && (
        <div className="adt-modal-overlay" onClick={() => !downloadingExport && setExportModalOpen(false)}>
          <div
            className="adt-modal"
            style={{ maxWidth: 480, width: "95%" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "16px 20px",
                borderBottom: "1px solid #e2e8f0",
              }}
            >
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#0f172a", display: "flex", alignItems: "center", gap: 8 }}>
                <FileSpreadsheet size={18} color="#059669" />
                <span>Export SEO Pages Sheet</span>
              </h3>
              <button
                type="button"
                onClick={() => setExportModalOpen(false)}
                style={{
                  background: "none",
                  border: "none",
                  fontSize: 20,
                  cursor: "pointer",
                  color: "#94a3b8",
                }}
              >
                &times;
              </button>
            </div>

            <div style={{ padding: "20px" }}>
              <p style={{ margin: "0 0 16px 0", fontSize: 13, color: "#475569", lineHeight: 1.5 }}>
                Download an Excel/CSV spreadsheet containing exclusively <strong>Title</strong> and <strong>URL</strong>. You can filter by creation date or leave blank to export all pages.
              </p>

              {/* Date Filters */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 16 }}>
                <div>
                  <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, color: "#334155", marginBottom: 6 }}>
                    From Date (Start):
                  </label>
                  <input
                    type="date"
                    value={exportStartDate}
                    onChange={(e) => setExportStartDate(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "8px 10px",
                      borderRadius: 6,
                      border: "1px solid #cbd5e1",
                      fontSize: 13,
                      boxSizing: "border-box",
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, color: "#334155", marginBottom: 6 }}>
                    To Date (End):
                  </label>
                  <input
                    type="date"
                    value={exportEndDate}
                    onChange={(e) => setExportEndDate(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "8px 10px",
                      borderRadius: 6,
                      border: "1px solid #cbd5e1",
                      fontSize: 13,
                      boxSizing: "border-box",
                    }}
                  />
                </div>
              </div>

              {/* Quick Preset Buttons */}
              <div style={{ display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => {
                    const today = new Date().toISOString().split("T")[0];
                    setExportStartDate(today);
                    setExportEndDate(today);
                  }}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 4,
                    background: "#f1f5f9",
                    border: "1px solid #e2e8f0",
                    fontSize: 11.5,
                    color: "#334155",
                    cursor: "pointer",
                  }}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    d.setDate(d.getDate() - 7);
                    setExportStartDate(d.toISOString().split("T")[0]);
                    setExportEndDate(new Date().toISOString().split("T")[0]);
                  }}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 4,
                    background: "#f1f5f9",
                    border: "1px solid #e2e8f0",
                    fontSize: 11.5,
                    color: "#334155",
                    cursor: "pointer",
                  }}
                >
                  Last 7 Days
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    d.setDate(d.getDate() - 30);
                    setExportStartDate(d.toISOString().split("T")[0]);
                    setExportEndDate(new Date().toISOString().split("T")[0]);
                  }}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 4,
                    background: "#f1f5f9",
                    border: "1px solid #e2e8f0",
                    fontSize: 11.5,
                    color: "#334155",
                    cursor: "pointer",
                  }}
                >
                  Last 30 Days
                </button>
                {(exportStartDate || exportEndDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setExportStartDate("");
                      setExportEndDate("");
                    }}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 4,
                      background: "#fee2e2",
                      border: "1px solid #fecaca",
                      fontSize: 11.5,
                      color: "#dc2626",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <X size={12} /> Clear Dates (All Pages)
                  </button>
                )}
              </div>

              {/* Modal Actions */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: 10,
                  paddingTop: 14,
                  borderTop: "1px solid #f1f5f9",
                }}
              >
                <button
                  type="button"
                  onClick={() => setExportModalOpen(false)}
                  style={{
                    padding: "8px 16px",
                    borderRadius: 6,
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    color: "#475569",
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>

                <a
                  href={`/api/admin/seo-pages/export?${new URLSearchParams({
                    ...(exportStartDate ? { startDate: exportStartDate } : {}),
                    ...(exportEndDate ? { endDate: exportEndDate } : {}),
                  }).toString()}`}
                  download
                  onClick={() => {
                    toast("Generating and downloading sheet...", "success");
                    setTimeout(() => setExportModalOpen(false), 500);
                  }}
                  style={{
                    padding: "8px 18px",
                    borderRadius: 6,
                    border: "none",
                    background: "#059669",
                    color: "#ffffff",
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    textDecoration: "none",
                  }}
                >
                  <Download size={15} /> Download CSV Sheet
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Document Import Modal */}
      {importModalOpen && (
        <DocumentImportModal
          isOpen={importModalOpen}
          onClose={() => setImportModalOpen(false)}
          doctorsList={importReferences?.doctorsList || []}
          allPages={importReferences?.allPages || []}
          loadingReferences={loadingImportReferences}
          referencesError={importReferencesError}
          onRetryReferences={() => loadImportReferences({ force: true })}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <ConfirmModal
          message={`Are you sure you want to delete "${deleteTarget.h1Title}" (${deleteTarget.slug})? This cannot be undone.`}
          onConfirm={handleDelete}
          onCancel={() => !deleting && setDeleteTarget(null)}
        />
      )}
    </>
  );
}
