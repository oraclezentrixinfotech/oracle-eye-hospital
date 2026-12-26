"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  FileSpreadsheet,
  FileText,
  Globe,
  Link2,
  Loader2,
  MapPin,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Stethoscope,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import "../admin.css";

const API = "/api/admin/internal-links";
const TABS = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "opportunities", label: "Opportunities", icon: Sparkles },
  { id: "mappings", label: "Keyword mappings", icon: Link2 },
  { id: "pages", label: "Pages & scan", icon: FileText },
  { id: "issues", label: "Broken links", icon: AlertTriangle },
  { id: "history", label: "History", icon: Clock3 },
  { id: "settings", label: "Settings", icon: Settings2 },
];

const cardStyle = {
  background: "#fff",
  border: "1px solid #e2e8f0",
  borderRadius: 12,
  boxShadow: "0 4px 16px rgba(15, 23, 42, 0.04)",
};
const primaryButton = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 7,
  border: "1px solid #0f766e",
  borderRadius: 7,
  padding: "9px 13px",
  background: "#0d9488",
  color: "#fff",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
};
const subtleButton = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
  border: "1px solid #cbd5e1",
  borderRadius: 7,
  padding: "8px 11px",
  background: "#fff",
  color: "#334155",
  fontSize: 12,
  fontWeight: 650,
  cursor: "pointer",
};
const inputStyle = {
  width: "100%",
  minHeight: 40,
  border: "1px solid #cbd5e1",
  borderRadius: 7,
  padding: "8px 11px",
  color: "#0f172a",
  background: "#fff",
  fontSize: 13,
};

async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
  return result;
}

function Pill({ children, color = "teal" }) {
  const styles = {
    teal: { background: "#ccfbf1", color: "#0f766e" },
    green: { background: "#dcfce7", color: "#15803d" },
    amber: { background: "#fef3c7", color: "#92400e" },
    red: { background: "#fee2e2", color: "#b91c1c" },
    gray: { background: "#f1f5f9", color: "#475569" },
  };
  return (
    <span style={{ ...styles[color], display: "inline-flex", borderRadius: 999, padding: "3px 8px", fontSize: 11, fontWeight: 750 }}>
      {children}
    </span>
  );
}

function PanelTitle({ title, description, action }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 18 }}>
      <div>
        <h2 style={{ margin: 0, color: "#0f172a", fontSize: 18, fontWeight: 800 }}>{title}</h2>
        {description && <p style={{ margin: "4px 0 0", color: "#64748b", fontSize: 12.5 }}>{description}</p>}
      </div>
      {action}
    </div>
  );
}

function Pager({ pagination, onPage }) {
  if (!pagination || pagination.totalPages <= 1) return null;
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "14px 0 2px", color: "#64748b", fontSize: 12 }}>
      <span>{pagination.total} results · Page {pagination.page} of {pagination.totalPages}</span>
      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" style={subtleButton} disabled={pagination.page <= 1} onClick={() => onPage(pagination.page - 1)}><ChevronLeft size={15} />Previous</button>
        <button type="button" style={subtleButton} disabled={pagination.page >= pagination.totalPages} onClick={() => onPage(pagination.page + 1)}>Next<ChevronRight size={15} /></button>
      </div>
    </div>
  );
}

function StatCard({ label, value, detail, icon: Icon, tone }) {
  const colors = {
    teal: ["#ccfbf1", "#0f766e"],
    blue: ["#dbeafe", "#1d4ed8"],
    amber: ["#fef3c7", "#b45309"],
    red: ["#fee2e2", "#b91c1c"],
    violet: ["#ede9fe", "#6d28d9"],
  };
  const [background, color] = colors[tone] || colors.teal;
  return (
    <div style={{ ...cardStyle, padding: 18, minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
        <div>
          <div style={{ color: "#64748b", fontSize: 12, fontWeight: 650 }}>{label}</div>
          <div style={{ marginTop: 7, color: "#0f172a", fontSize: 28, lineHeight: 1, fontWeight: 850 }}>{value ?? "—"}</div>
          <div style={{ marginTop: 7, color: "#94a3b8", fontSize: 11.5 }}>{detail}</div>
        </div>
        <div style={{ width: 38, height: 38, borderRadius: 10, display: "grid", placeItems: "center", color, background }}>
          <Icon size={18} />
        </div>
      </div>
    </div>
  );
}

const DESTINATION_CATEGORIES = [
  { value: "all", label: "All categories" },
  { value: "homepage", label: "Homepage" },
  { value: "seo_page", label: "SEO pages" },
  { value: "service", label: "Services" },
  { value: "blog", label: "Blog" },
  { value: "doctor", label: "Doctors" },
  { value: "location", label: "Locations" },
  { value: "info", label: "About & info" },
  { value: "other", label: "Other" },
];

const SOURCE_LABELS = {
  db_seo_page: "DB SEO Page",
  code_seo_page: "Code SEO Page",
  static_page: "Static Route",
  blog: "Blog Post",
  doctor: "Doctor Profile",
  sitemap_only: "Sitemap Page",
  custom: "Custom Verified URL",
};

function getRuleTargetDisplay(rule) {
  return {
    title: rule.destination?.title || rule.targetPage?.h1Title || rule.destination?.path || "Destination page",
    url: rule.destination?.canonicalUrl || rule.targetPage?.canonicalUrl || "",
    path: rule.destination?.path || (rule.targetPage?.slug ? `/${rule.targetPage.slug}` : ""),
    sourceType: rule.destination?.sourceType || (rule.targetPage ? "db_seo_page" : "sitemap_only"),
    needsReview: Boolean(rule.destination?.needsReview),
    reviewReason: rule.destination?.reviewReason || null,
  };
}

function getSuggestionTargetDisplay(item) {
  const title = item.destination?.title || item.targetPage?.h1Title || item.destination?.path || "Destination page";
  const url = item.destination?.canonicalUrl || item.targetPage?.canonicalUrl || "";
  const href = item.destination?.path || (item.targetPage?.slug ? `/${item.targetPage.slug}` : "#");
  return { title, url, href };
}

function DestinationSelector({
  selectedDestination,
  onSelect,
  syncInfo,
  onSyncSitemap,
  syncing,
  onNotify,
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [reviewFilter, setReviewFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [counts, setCounts] = useState(null);
  const [loading, setLoading] = useState(false);
  const [customMode, setCustomMode] = useState(false);
  const [customUrl, setCustomUrl] = useState("");
  const [validatingCustom, setValidatingCustom] = useState(false);
  const [customError, setCustomError] = useState("");
  const containerRef = useRef(null);

  const fetchDestinations = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        search,
        category,
        needsReview: reviewFilter,
        eligibleOnly: "true",
        page: String(page),
        pageSize: "20",
      });
      const data = await request(`${API}/destinations?${params}`);
      setItems(data.rows || []);
      setPagination(data.pagination || null);
      setCounts(data.counts || null);
    } catch (reason) {
      onNotify?.(reason.message, true);
    } finally {
      setLoading(false);
    }
  }, [search, category, reviewFilter, page, onNotify]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      fetchDestinations();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open, fetchDestinations]);

  useEffect(() => {
    function handleOutsideClick(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleOutsideClick);
      return () => document.removeEventListener("mousedown", handleOutsideClick);
    }
  }, [open]);

  async function handleValidateCustom() {
    if (!customUrl.trim() || validatingCustom) return;
    setValidatingCustom(true);
    setCustomError("");
    try {
      const result = await request(`${API}/destinations/validate-custom`, {
        method: "POST",
        body: JSON.stringify({ url: customUrl.trim(), save: true }),
      });
      onSelect(result.destination);
      setCustomMode(false);
      setCustomUrl("");
      setOpen(false);
      onNotify?.(`Validated & selected destination: ${result.destination.path}`);
    } catch (reason) {
      setCustomError(reason.message);
    } finally {
      setValidatingCustom(false);
    }
  }

  return (
    <div ref={containerRef} style={{ position: "relative" }}>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          style={{
            ...inputStyle,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            textAlign: "left",
            cursor: "pointer",
            borderColor: open ? "#0d9488" : "#cbd5e1",
          }}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: selectedDestination ? "#0f172a" : "#94a3b8" }}>
            {selectedDestination
              ? `${selectedDestination.title} (${selectedDestination.path})`
              : "Search sitemap, SEO, service, blog, doctor pages…"}
          </span>
          <ChevronDown size={15} style={{ flex: "0 0 auto", color: "#64748b" }} />
        </button>
        <button
          type="button"
          style={{ ...subtleButton, padding: "9px 10px", flex: "0 0 auto" }}
          onClick={() => setCustomMode((v) => !v)}
          title="Enter custom internal URL"
        >
          <Globe size={14} />
        </button>
      </div>

      {customMode && (
        <div style={{ marginTop: 8, padding: 11, border: "1px solid #cbd5e1", borderRadius: 8, background: "#f8fafc" }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: "#334155", marginBottom: 6 }}>
            Validate custom internal URL (same domain, HTTP 200, canonical &amp; indexable)
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              type="text"
              value={customUrl}
              onChange={(e) => { setCustomUrl(e.target.value); setCustomError(""); }}
              placeholder="e.g. /glaucoma-service or https://www.oracleeyehospital.com/..."
              style={{ ...inputStyle, minHeight: 36, fontSize: 12.5 }}
            />
            <button
              type="button"
              style={{ ...primaryButton, padding: "7px 11px", fontSize: 12, whiteSpace: "nowrap" }}
              disabled={validatingCustom || !customUrl.trim()}
              onClick={handleValidateCustom}
            >
              {validatingCustom ? <Loader2 size={13} className="adt-spin" /> : <Check size={13} />}
              Validate
            </button>
          </div>
          {customError && (
            <div style={{ marginTop: 6, color: "#b91c1c", fontSize: 11.5 }}>{customError}</div>
          )}
        </div>
      )}

      {selectedDestination && (
        <div style={{ marginTop: 8, padding: "9px 11px", borderRadius: 8, border: `1px solid ${selectedDestination.needsReview ? "#fcd34d" : "#99f6e4"}`, background: selectedDestination.needsReview ? "#fffbeb" : "#f0fdfa", fontSize: 11.5 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <strong style={{ color: "#0f172a" }}>{selectedDestination.title}</strong>
            <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
              <Pill color="teal">{selectedDestination.category.replace("_", " ")}</Pill>
              <Pill color="gray">{SOURCE_LABELS[selectedDestination.sourceType] || selectedDestination.sourceType}</Pill>
              {selectedDestination.needsReview && <Pill color="amber">Needs review</Pill>}
            </div>
          </div>
          <div style={{ marginTop: 4, color: "#475569", wordBreak: "break-all" }}>
            <code>{selectedDestination.canonicalUrl}</code>
            {selectedDestination.editableSource ? " · Editable source & destination" : " · Verified link destination"}
          </div>
          {selectedDestination.needsReview && selectedDestination.reviewReason && (
            <div style={{ marginTop: 4, color: "#92400e", fontWeight: 600 }}>
              Warning: {selectedDestination.reviewReason}
            </div>
          )}
        </div>
      )}

      {open && (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 44,
            zIndex: 60,
            background: "#fff",
            border: "1px solid #cbd5e1",
            borderRadius: 10,
            boxShadow: "0 18px 40px rgba(15, 23, 42, 0.16)",
            padding: 10,
          }}
        >
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
            <div style={{ position: "relative", flex: "1 1 180px" }}>
              <Search size={14} style={{ position: "absolute", left: 9, top: 11, color: "#94a3b8" }} />
              <input
                autoFocus
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search title, slug, URL, keyword…"
                style={{ ...inputStyle, minHeight: 35, paddingLeft: 29, fontSize: 12.5 }}
              />
            </div>
            <select
              value={category}
              onChange={(e) => { setCategory(e.target.value); setPage(1); }}
              style={{ ...inputStyle, minHeight: 35, width: "auto", fontSize: 12 }}
            >
              {DESTINATION_CATEGORIES.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.label}
                  {cat.value !== "all" && counts?.categoryCounts?.[cat.value] ? ` (${counts.categoryCounts[cat.value]})` : ""}
                </option>
              ))}
            </select>
            <select
              value={reviewFilter}
              onChange={(e) => { setReviewFilter(e.target.value); setPage(1); }}
              style={{ ...inputStyle, minHeight: 35, width: "auto", fontSize: 12 }}
              title="Review status filter"
            >
              <option value="all">All ({counts?.eligibleTotal ?? "—"})</option>
              <option value="clean">Eye / Clean only</option>
              <option value="only">Flagged for review ({counts?.reviewTotal ?? 0})</option>
            </select>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, paddingBottom: 7, marginBottom: 7, borderBottom: "1px solid #f1f5f9", fontSize: 11, color: "#64748b" }}>
            <span>
              {loading ? "Loading…" : `${pagination?.total ?? 0} verified destinations`}
              {syncInfo?.lastSitemapSyncAt ? ` · Synced ${new Date(syncInfo.lastSitemapSyncAt).toLocaleDateString()}` : ""}
            </span>
            <button
              type="button"
              style={{ ...subtleButton, padding: "4px 8px", fontSize: 11 }}
              disabled={syncing}
              onClick={async () => {
                await onSyncSitemap();
                fetchDestinations();
              }}
            >
              {syncing ? <Loader2 size={12} className="adt-spin" /> : <RefreshCw size={12} />}
              {syncing ? "Syncing…" : "Sync Sitemap"}
            </button>
          </div>

          <div style={{ maxHeight: 270, overflowY: "auto", display: "grid", gap: 4 }}>
            {items.map((dest) => {
              const active = selectedDestination?.id === dest.id;
              return (
                <button
                  key={dest.id}
                  type="button"
                  onClick={() => { onSelect(dest); setOpen(false); }}
                  style={{
                    textAlign: "left",
                    padding: "8px 10px",
                    borderRadius: 7,
                    border: `1px solid ${active ? "#0d9488" : dest.needsReview ? "#fde68a" : "#f1f5f9"}`,
                    background: active ? "#f0fdfa" : dest.needsReview ? "#fffbeb" : "#fff",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: "#0f172a" }}>{dest.title}</span>
                    <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                      <Pill color={dest.needsReview ? "amber" : "teal"}>{dest.category.replace("_", " ")}</Pill>
                      {dest.inSitemap && <Pill color="gray">sitemap</Pill>}
                    </div>
                  </div>
                  <div style={{ marginTop: 2, fontSize: 11, color: "#64748b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {dest.canonicalUrl}
                  </div>
                  {dest.needsReview && dest.reviewReason && (
                    <div style={{ marginTop: 2, fontSize: 10.5, color: "#b45309", fontWeight: 600 }}>
                      ⚠ {dest.reviewReason}
                    </div>
                  )}
                </button>
              );
            })}
            {!loading && !items.length && (
              <div style={{ padding: 18, textAlign: "center", color: "#64748b", fontSize: 12 }}>
                No verified destinations match this filter. Try clearing search or syncing sitemap.
              </div>
            )}
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8, paddingTop: 7, borderTop: "1px solid #f1f5f9", fontSize: 11, color: "#64748b" }}>
              <span>Page {pagination.page} / {pagination.totalPages}</span>
              <div style={{ display: "flex", gap: 5 }}>
                <button type="button" style={{ ...subtleButton, padding: "4px 8px", fontSize: 11 }} disabled={pagination.page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</button>
                <button type="button" style={{ ...subtleButton, padding: "4px 8px", fontSize: 11 }} disabled={pagination.page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function InternalLinksManager() {
  const [tab, setTab] = useState("overview");
  const [dashboard, setDashboard] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [activeScan, setActiveScan] = useState(null);
  const autoStartedScans = useRef(new Set());
  const runScanRef = useRef(null);

  const [pageRows, setPageRows] = useState([]);
  const [pagePagination, setPagePagination] = useState(null);
  const [pageSearch, setPageSearch] = useState("");
  const [pageStatus, setPageStatus] = useState("published");
  const [pageNumber, setPageNumber] = useState(1);
  const [selectedPages, setSelectedPages] = useState([]);

  const [suggestions, setSuggestions] = useState([]);
  const [suggestionPagination, setSuggestionPagination] = useState(null);
  const [suggestionStatus, setSuggestionStatus] = useState("pending");
  const [suggestionSearch, setSuggestionSearch] = useState("");
  const [suggestionPage, setSuggestionPage] = useState(1);
  const [selectedSuggestions, setSelectedSuggestions] = useState([]);
  const [previewedSuggestions, setPreviewedSuggestions] = useState([]);
  const [preview, setPreview] = useState(null);
  const [editingSuggestion, setEditingSuggestion] = useState(null);
  const [editPreview, setEditPreview] = useState(null);
  const [editPreviewLoading, setEditPreviewLoading] = useState(false);

  const [rules, setRules] = useState([]);
  const [selectedDestination, setSelectedDestination] = useState(null);
  const [syncingSitemap, setSyncingSitemap] = useState(false);
  const [ruleForm, setRuleForm] = useState({ keyword: "", anchorVariations: "", category: "service" });
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importAllowLiveLookup, setImportAllowLiveLookup] = useState(true);
  const [importAllowConflicts, setImportAllowConflicts] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState("");
  const [importPreview, setImportPreview] = useState(null);
  const [importFileName, setImportFileName] = useState("");
  const [issues, setIssues] = useState([]);
  const [issuePagination, setIssuePagination] = useState(null);
  const [issuePage, setIssuePage] = useState(1);
  const [audit, setAudit] = useState([]);
  const [settingsForm, setSettingsForm] = useState({ maxLinksPerPage: 5, relevanceThreshold: 0.55, batchSize: 10 });

  const loadDashboard = useCallback(async () => {
    const data = await request(`${API}/dashboard`);
    setDashboard(data);
    setSettingsForm({
      maxLinksPerPage: data.settings.maxLinksPerPage,
      relevanceThreshold: data.settings.relevanceThreshold,
      batchSize: data.settings.batchSize,
    });
    setActiveScan((current) => current ||
      data.scans?.find((scan) => scan.status === "running") ||
      data.scans?.find((scan) => scan.status === "queued") ||
      null
    );
    return data;
  }, []);

  const loadPages = useCallback(async () => {
    const params = new URLSearchParams({ q: pageSearch, status: pageStatus, page: String(pageNumber), pageSize: "20" });
    const data = await request(`${API}/pages?${params}`);
    setPageRows(data.rows);
    setPagePagination(data.pagination);
  }, [pageSearch, pageStatus, pageNumber]);

  const loadSuggestions = useCallback(async () => {
    const params = new URLSearchParams({
      q: suggestionSearch,
      status: suggestionStatus,
      page: String(suggestionPage),
      pageSize: "20",
    });
    const data = await request(`${API}/suggestions?${params}`);
    setSuggestions(data.rows);
    setSuggestionPagination(data.pagination);
  }, [suggestionSearch, suggestionStatus, suggestionPage]);

  const loadRules = useCallback(async () => {
    const data = await request(`${API}/rules`);
    setRules(data.rules || []);
  }, []);

  const loadIssues = useCallback(async () => {
    const data = await request(`${API}/issues?page=${issuePage}&pageSize=20`);
    setIssues(data.rows);
    setIssuePagination(data.pagination);
  }, [issuePage]);

  const loadAudit = useCallback(async () => {
    setAudit(await request(`${API}/audit`));
  }, []);

  useEffect(() => {
    loadDashboard().catch((reason) => setError(reason.message));
  }, [loadDashboard]);
  useEffect(() => {
    if (tab === "pages") loadPages().catch((reason) => setError(reason.message));
  }, [tab, loadPages]);
  useEffect(() => {
    if (tab === "opportunities") loadSuggestions().catch((reason) => setError(reason.message));
  }, [tab, loadSuggestions]);
  useEffect(() => {
    if (tab === "mappings") loadRules().catch((reason) => setError(reason.message));
  }, [tab, loadRules]);
  useEffect(() => {
    if (tab === "issues") loadIssues().catch((reason) => setError(reason.message));
  }, [tab, loadIssues]);
  useEffect(() => {
    if (tab === "history") loadAudit().catch((reason) => setError(reason.message));
  }, [tab, loadAudit]);
  useEffect(() => {
    if (
      activeScan?.automatic &&
      (activeScan.status === "running" || activeScan.status === "queued") &&
      !busy &&
      !autoStartedScans.current.has(activeScan.id)
    ) {
      autoStartedScans.current.add(activeScan.id);
      runScanRef.current?.(activeScan);
    }
  }, [activeScan?.id, activeScan?.automatic, activeScan?.status, busy]);

  const notify = useCallback((text, isError = false) => {
    setMessage(isError ? "" : text);
    setError(isError ? text : "");
    window.setTimeout(() => {
      setMessage((value) => value === text ? "" : value);
      setError((value) => value === text ? "" : value);
    }, 5000);
  }, []);

  async function reloadDashboardAndSuggestions() {
    await Promise.all([
      loadDashboard(),
      loadSuggestions(),
      loadIssues(),
    ]);
  }

  async function runScan(scan = activeScan) {
    if (!scan?.id || busy) return;
    setBusy(true);
    setError("");
    setMessage(`Scanning pages (${scan.processedPages || 0}/${scan.totalPages || 0})…`);
    let current = scan;
    let totalNewSuggestions = 0;
    let totalEdges = 0;
    let totalIssues = 0;
    try {
      while (current.status === "running" || current.status === "queued") {
        current = await request(`${API}/scans/${current.id}/process`, { method: "POST" });
        totalNewSuggestions += current.batch?.suggestions ?? 0;
        totalEdges += current.batch?.edges ?? 0;
        totalIssues += current.batch?.issues ?? 0;
        setActiveScan(current.status === "running" ? current : null);
        if (current.status === "running") {
          setMessage(
            `Scanning pages: ${current.processedPages}/${current.totalPages} completed (+${totalNewSuggestions} new opportunities, ${totalEdges} links verified)…`
          );
          await new Promise((resolve) => window.setTimeout(resolve, 200));
        }
      }
      if (current.status === "failed") throw new Error(current.error || "The scan failed.");
      setMessage(
        `Scan complete: processed ${current.processedPages}/${current.totalPages} page(s) — +${totalNewSuggestions} new opportunities, ${totalEdges} internal links checked${totalIssues ? `, ${totalIssues} issue(s)` : ""}.`
      );
      await reloadDashboardAndSuggestions();
      await loadPages();
    } catch (reason) {
      notify(reason.message || "Scan batch failed.", true);
      await loadDashboard().catch(() => {});
    } finally {
      setBusy(false);
      if (current.status !== "running") setActiveScan(null);
    }
  }
  runScanRef.current = runScan;

  async function startScan() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const body = selectedPages.length ? { pageIds: selectedPages } : {};
      const scan = await request(`${API}/scans`, { method: "POST", body: JSON.stringify(body) });
      setActiveScan(scan);
      setSelectedPages([]);
      setMessage("Scan started.");
      await runScan(scan);
    } catch (reason) {
      setBusy(false);
      notify(reason.message, true);
    }
  }

  async function suggestionAction(id, action) {
    if (action === "approve" && !previewedSuggestions.includes(id)) {
      await openPreview(id);
      notify("Review the before-and-after preview before applying this link.");
      return;
    }
    setBusy(true);
    try {
      if (action === "approve") {
        await request(`${API}/suggestions/${id}`, { method: "POST" });
        notify("Link approved and applied.");
      } else if (action === "reject") {
        await request(`${API}/suggestions/${id}`, { method: "PATCH", body: JSON.stringify({ status: "rejected" }) });
        notify("Suggestion rejected.");
      } else {
        await request(`${API}/suggestions/${id}`, { method: "DELETE" });
        notify("Suggestion removed.");
      }
      setPreview((current) => current?.suggestion?.id === id ? null : current);
      setPreviewedSuggestions((current) => current.filter((itemId) => itemId !== id));
      await reloadDashboardAndSuggestions();
    } catch (reason) {
      notify(reason.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function bulkSuggestionAction(action) {
    if (!selectedSuggestions.length || busy) return;
    const idsToProcess = [...new Set(selectedSuggestions)];
    const batchSize = action === "approve" ? 20 : 50;
    setBusy(true);
    setError("");
    const processedIds = new Set();
    let appliedCount = 0;
    let skippedCount = 0;
    let firstSkipReason = "";
    let updatedCount = 0;
    let removedCount = 0;
    try {
      for (let index = 0; index < idsToProcess.length; index += batchSize) {
        const chunk = idsToProcess.slice(index, index + batchSize);
        if (idsToProcess.length > batchSize) {
          const actionLabel = action === "approve" ? "Approving" : action === "reject" ? "Rejecting" : "Removing";
          setMessage(`${actionLabel} ${Math.min(index + chunk.length, idsToProcess.length)} of ${idsToProcess.length} selected suggestions…`);
        } else if (action === "approve") {
          setMessage(`Approving ${chunk.length} selected suggestion(s)…`);
        }
        const result = await request(`${API}/suggestions/bulk`, {
          method: "POST",
          body: JSON.stringify({ action, ids: chunk }),
        });
        for (const id of chunk) processedIds.add(id);
        if (action === "approve") {
          const results = Array.isArray(result.results) ? result.results : [];
          const chunkApplied = results.filter((item) => item.status === "applied").length;
          const chunkSkipped = results.filter((item) => item.status !== "applied");
          appliedCount += chunkApplied;
          skippedCount += chunkSkipped.length;
          if (!firstSkipReason && chunkSkipped[0]?.reason) {
            firstSkipReason = chunkSkipped[0].reason;
          }
        } else if (action === "reject") {
          updatedCount += Number(result.updated || 0);
        } else {
          removedCount += Number(result.removed || 0);
        }
      }
      setSelectedSuggestions((current) => current.filter((id) => !processedIds.has(id)));
      setPreviewedSuggestions((current) => current.filter((id) => !processedIds.has(id)));
      setPreview((current) => (current?.suggestion?.id && processedIds.has(current.suggestion.id) ? null : current));
      setEditingSuggestion((current) => (current?.id && processedIds.has(current.id) ? null : current));

      if (action === "approve") {
        if (appliedCount === 0 && skippedCount > 0) {
          notify(
            `0 links applied (${skippedCount} skipped${firstSkipReason ? `: ${firstSkipReason}` : ""}).`,
            true
          );
        } else if (skippedCount > 0) {
          notify(
            `${appliedCount} link(s) applied, ${skippedCount} skipped${firstSkipReason ? ` (${firstSkipReason})` : ""}.`
          );
        } else {
          notify(`${appliedCount} link(s) applied.`);
        }
      } else if (action === "reject") {
        notify(`${updatedCount} suggestion(s) rejected.`);
      } else {
        notify(`${removedCount} suggestion(s) removed.`);
      }
      await reloadDashboardAndSuggestions();
    } catch (reason) {
      if (processedIds.size > 0) {
        setSelectedSuggestions((current) => current.filter((id) => !processedIds.has(id)));
        setPreviewedSuggestions((current) => current.filter((id) => !processedIds.has(id)));
        await reloadDashboardAndSuggestions().catch(() => {});
      }
      notify(reason.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function openPreview(id) {
    try {
      const data = await request(`${API}/suggestions/${id}`);
      setPreview(data);
      setPreviewedSuggestions((current) =>
        data.preview?.valid
          ? (current.includes(id) ? current : [...current, id])
          : current.filter((itemId) => itemId !== id)
      );
    } catch (reason) {
      notify(reason.message, true);
    }
  }

  function startEditingSuggestion(item) {
    const destObj = item.destination || (item.targetPage ? {
      id: item.destinationId || null,
      title: item.targetPage.h1Title,
      canonicalUrl: item.targetPage.canonicalUrl,
      path: `/${item.targetPage.slug}`,
      category: "seo_page",
      sourceType: "db_seo_page",
      isEligible: item.targetPage.status === "published" && !item.targetPage.noindex,
    } : null);
    setEditingSuggestion({
      id: item.id,
      matchedPhrase: item.matchedPhrase,
      anchorText: item.anchorText,
      destinationId: item.destinationId || null,
      destinationUrl: destObj?.canonicalUrl || "",
      selectedDestination: destObj,
    });
    setEditPreview(null);
  }

  useEffect(() => {
    if (!editingSuggestion?.id) return;
    let cancelled = false;
    setEditPreviewLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const data = await request(`${API}/suggestions/${editingSuggestion.id}/preview`, {
          method: "POST",
          body: JSON.stringify({
            matchedPhrase: editingSuggestion.matchedPhrase,
            anchorText: editingSuggestion.anchorText,
            destinationId: editingSuggestion.destinationId || undefined,
            destinationUrl: editingSuggestion.destinationUrl,
          }),
        });
        if (!cancelled) {
          setEditPreview(data.preview || null);
        }
      } catch (reason) {
        if (!cancelled) {
          setEditPreview({
            valid: false,
            matchFound: false,
            destinationValid: false,
            hyperlinkGenerated: false,
            blockingReason: reason.message || "Preview failed.",
            beforeHtml: "",
            afterHtml: null,
          });
        }
      } finally {
        if (!cancelled) setEditPreviewLoading(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    editingSuggestion?.id,
    editingSuggestion?.matchedPhrase,
    editingSuggestion?.anchorText,
    editingSuggestion?.destinationId,
    editingSuggestion?.destinationUrl,
  ]);

  async function saveSuggestionEdit() {
    if (!editingSuggestion || busy) return;
    setBusy(true);
    try {
      const result = await request(`${API}/suggestions/${editingSuggestion.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          matchedPhrase: editingSuggestion.matchedPhrase,
          anchorText: editingSuggestion.anchorText,
          destinationId: editingSuggestion.destinationId || undefined,
          destinationUrl: editingSuggestion.destinationUrl,
        }),
      });
      const updated = result.suggestion || result;
      const freshPreview = result.preview || null;
      setEditPreview(freshPreview);
      setEditingSuggestion((prev) =>
        prev
          ? {
              ...prev,
              matchedPhrase: updated.matchedPhrase,
              anchorText: updated.anchorText,
              destinationId: updated.destinationId || null,
              destinationUrl: updated.destination?.canonicalUrl || prev.destinationUrl,
              selectedDestination: updated.destination || prev.selectedDestination,
            }
          : null
      );
      if (freshPreview?.valid) {
        setPreviewedSuggestions((current) =>
          current.includes(editingSuggestion.id) ? current : [...current, editingSuggestion.id]
        );
      } else {
        setPreviewedSuggestions((current) => current.filter((id) => id !== editingSuggestion.id));
      }
      if (preview?.suggestion?.id === editingSuggestion.id) {
        setPreview({ suggestion: updated, preview: freshPreview });
      }
      notify(
        freshPreview?.valid
          ? "Changes saved and live preview updated."
          : `Changes saved. Note: ${freshPreview?.blockingReason || "review preview warnings before approving."}`
      );
      await loadSuggestions();
    } catch (reason) {
      notify(reason.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function saveAndApproveSuggestion() {
    if (!editingSuggestion || busy || editPreviewLoading || !editPreview?.valid) return;
    setBusy(true);
    try {
      await request(`${API}/suggestions/${editingSuggestion.id}`, {
        method: "POST",
        body: JSON.stringify({
          matchedPhrase: editingSuggestion.matchedPhrase,
          anchorText: editingSuggestion.anchorText,
          destinationId: editingSuggestion.destinationId || undefined,
          destinationUrl: editingSuggestion.destinationUrl,
        }),
      });
      setEditingSuggestion(null);
      setEditPreview(null);
      setPreview(null);
      setPreviewedSuggestions((current) => current.filter((id) => id !== editingSuggestion.id));
      notify("Changes saved, hyperlink applied to page, and recorded in history.");
      await reloadDashboardAndSuggestions();
    } catch (reason) {
      notify(reason.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function syncSitemapNow(revalidateAll = false) {
    if (syncingSitemap) return;
    setSyncingSitemap(true);
    setError("");
    setMessage("Syncing https://www.oracleeyehospital.com/sitemap.xml and validating destinations…");
    try {
      const result = await request(`${API}/destinations/sync`, {
        method: "POST",
        body: JSON.stringify({ validateLive: true, revalidateAll }),
      });
      const stats = result.stats || {};
      await loadDashboard();
      if (tab === "mappings") await loadRules();
      notify(
        `Sitemap synced: ${stats.totalDiscovered ?? 0} discovered, ${stats.validCount ?? 0} valid destinations, ${stats.invalidCount ?? 0} invalid, ${stats.duplicateCount ?? 0} duplicates removed.`
      );
    } catch (reason) {
      notify(reason.message, true);
    } finally {
      setSyncingSitemap(false);
    }
  }

  async function handleImportFileUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    setImportBusy(true);
    setImportError("");
    setImportPreview(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("mode", "preview");
      formData.append("allowLiveLookup", importAllowLiveLookup ? "true" : "false");
      const response = await fetch(`${API}/rules/import`, { method: "POST", body: formData });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Upload failed (${response.status}).`);
      setImportPreview(data);
    } catch (reason) {
      setImportError(reason.message || "Failed to read the uploaded file.");
      notify(reason.message, true);
    } finally {
      setImportBusy(false);
      event.target.value = "";
    }
  }

  async function commitBulkImport() {
    if (!importPreview?.rows?.length || importBusy) return;
    setImportBusy(true);
    setImportError("");
    try {
      const result = await request(`${API}/rules/import`, {
        method: "POST",
        body: JSON.stringify({
          mode: "commit",
          rows: importPreview.rows,
          allowLiveLookup: false,
          allowConflicts: importAllowConflicts,
        }),
      });
      const inserted = result.insertedCount ?? result.createdCount ?? 0;
      const skipped = result.skippedCount ?? 0;
      const failed = result.failedCount ?? 0;
      setImportModalOpen(false);
      setImportPreview(null);
      setImportFileName("");
      setImportError("");
      await Promise.all([loadRules(), loadDashboard()]);
      notify(`Imported ${inserted} keyword mapping(s)${skipped || failed ? ` (${skipped} skipped, ${failed} failed)` : ""}.`);
    } catch (reason) {
      setImportError(reason.message || "Failed to import mappings. No partial rows were saved.");
      notify(reason.message, true);
    } finally {
      setImportBusy(false);
    }
  }

  async function createRule(event) {
    event.preventDefault();
    if (!selectedDestination?.id) {
      notify("Please select a verified destination page or validate a custom internal URL.", true);
      return;
    }
    setBusy(true);
    try {
      const anchorVariations = ruleForm.anchorVariations
        .split(/\n|,/)
        .map((item) => item.trim())
        .filter(Boolean);
      await request(`${API}/rules`, {
        method: "POST",
        body: JSON.stringify({
          keyword: ruleForm.keyword,
          anchorVariations,
          category: ruleForm.category,
          destinationId: selectedDestination.id,
          targetPageId: selectedDestination.seoPageId || undefined,
        }),
      });
      setRuleForm({ keyword: "", anchorVariations: "", category: "service" });
      setSelectedDestination(null);
      notify("Keyword mapping added. Run a scan to create suggestions.");
      await Promise.all([loadRules(), loadDashboard()]);
    } catch (reason) {
      notify(reason.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function saveSettings(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const saved = await request(`${API}/settings`, {
        method: "PUT",
        body: JSON.stringify({
          maxLinksPerPage: Number(settingsForm.maxLinksPerPage),
          relevanceThreshold: Number(settingsForm.relevanceThreshold),
          batchSize: Number(settingsForm.batchSize),
        }),
      });
      setSettingsForm({
        maxLinksPerPage: saved.maxLinksPerPage,
        relevanceThreshold: saved.relevanceThreshold,
        batchSize: saved.batchSize,
      });
      notify("Linking settings saved.");
      await loadDashboard();
    } catch (reason) {
      notify(reason.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function rollback(auditId) {
    if (!window.confirm("Undo this linking change? This only works if the page content has not changed since it was applied.")) return;
    setBusy(true);
    try {
      await request(`${API}/audit/${auditId}/rollback`, { method: "POST" });
      notify("Linking change rolled back.");
      await Promise.all([loadAudit(), reloadDashboardAndSuggestions()]);
    } catch (reason) {
      notify(reason.message, true);
    } finally {
      setBusy(false);
    }
  }

  const allVisiblePagesSelected = pageRows.length > 0 && pageRows.every((row) => selectedPages.includes(row.id));
  const allVisibleSuggestionsSelected = suggestions.length > 0 && suggestions.every((row) => selectedSuggestions.includes(row.id));
  const progress = activeScan?.totalPages
    ? Math.min(100, Math.round((activeScan.processedPages / activeScan.totalPages) * 100))
    : 0;

  const statCards = useMemo(() => {
    const stats = dashboard?.stats || {};
    return [
      {
        label: "Verified destinations",
        value: stats.eligibleDestinations ?? stats.publishedPages,
        detail: `${stats.publishedPages ?? 0} editable DB SEO pages · ${stats.indexablePages ?? 0} indexable`,
        icon: Globe,
        tone: "teal",
      },
      { label: "Internal links", value: stats.internalLinks, detail: "Canonical links found in scans", icon: Link2, tone: "blue" },
      { label: "Orphan pages", value: stats.scannedPages ? stats.orphanPages : "—", detail: stats.scannedPages ? `${stats.scannedPages} pages analyzed` : "Run a scan to calculate", icon: MapPin, tone: "amber" },
      { label: "Broken links", value: stats.brokenLinks, detail: "Open SEO destination issues", icon: AlertTriangle, tone: "red" },
      { label: "Opportunities", value: stats.opportunities, detail: "Pending linking suggestions", icon: Sparkles, tone: "violet" },
    ];
  }, [dashboard]);

  return (
    <main style={{ maxWidth: 1440, margin: "0 auto", padding: "18px 20px 44px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18, flexWrap: "wrap" }}>
        <Link href="/admin/seo-pages" aria-label="Back to SEO pages" style={{ ...subtleButton, padding: 8, color: "#0f766e" }}>
          <ArrowLeft size={16} />
        </Link>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ color: "#64748b", fontSize: 11.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".08em" }}>SEO tools</div>
          <h1 style={{ margin: "2px 0 0", color: "#0f172a", fontSize: 24, fontWeight: 850, letterSpacing: "-.03em" }}>Internal Linking Manager</h1>
          <p style={{ margin: "3px 0 0", color: "#64748b", fontSize: 13 }}>Discover relevant page connections, approve them safely, and keep every change reversible.</p>
        </div>
        <button type="button" onClick={() => syncSitemapNow(false)} style={primaryButton} disabled={busy || syncingSitemap}>
          {syncingSitemap ? <Loader2 size={14} className="adt-spin" /> : <Globe size={14} />}
          {syncingSitemap ? "Syncing sitemap…" : "Sync Sitemap"}
        </button>
        <button type="button" onClick={() => loadDashboard().catch((reason) => notify(reason.message, true))} style={subtleButton} disabled={busy || syncingSitemap}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {(message || error) && (
        <div role={error ? "alert" : "status"} style={{ marginBottom: 14, padding: "10px 13px", borderRadius: 8, border: `1px solid ${error ? "#fecaca" : "#99f6e4"}`, color: error ? "#991b1b" : "#0f766e", background: error ? "#fef2f2" : "#f0fdfa", fontSize: 13 }}>
          {error || message}
        </div>
      )}

      {activeScan && (
        <div style={{ ...cardStyle, marginBottom: 16, padding: 14, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div style={{ color: "#0f766e", display: "grid", placeItems: "center" }}>{busy ? <Loader2 size={18} className="adt-spin" /> : <Activity size={18} />}</div>
          <div style={{ flex: 1, minWidth: 180 }}>
            <div style={{ color: "#0f172a", fontWeight: 750, fontSize: 13 }}>{busy ? "Scanning pages" : "A scan is waiting to continue"}</div>
            <div style={{ color: "#64748b", fontSize: 11.5, marginTop: 3 }}>{activeScan.processedPages} of {activeScan.totalPages} pages · batch processing</div>
            <div style={{ height: 6, marginTop: 8, borderRadius: 9, background: "#e2e8f0", overflow: "hidden" }}>
              <div style={{ width: `${progress}%`, height: "100%", borderRadius: 9, background: "linear-gradient(90deg,#0d9488,#38bdf8)", transition: "width .2s" }} />
            </div>
          </div>
          {!busy && <button type="button" style={primaryButton} onClick={() => runScan(activeScan)}><Play size={14} />Resume scan</button>}
        </div>
      )}

      <div style={{ display: "flex", gap: 5, padding: 5, marginBottom: 18, overflowX: "auto", ...cardStyle }}>
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" onClick={() => setTab(id)} style={{ display: "inline-flex", alignItems: "center", gap: 7, whiteSpace: "nowrap", border: 0, borderRadius: 8, padding: "9px 12px", background: tab === id ? "#0d9488" : "transparent", color: tab === id ? "#fff" : "#475569", fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
            <Icon size={15} />{label}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12, marginBottom: 18 }}>
            {statCards.map((item) => <StatCard key={item.label} {...item} />)}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.3fr) minmax(260px,.7fr)", gap: 14 }}>
            <section style={{ ...cardStyle, padding: 20 }}>
              <PanelTitle title="Build a stronger page network" description="Scanning analyzes saved SEO content and records opportunities without changing page content." />
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 11 }}>
                {[
                  ["1", "Scan pages", "Analyze content, existing links, orphan pages, and invalid SEO destinations."],
                  ["2", "Review suggestions", "Preview the exact text change and edit or reject any recommendation."],
                  ["3", "Approve & undo", "Apply selected links transactionally; every change is saved to history."],
                ].map(([number, title, text]) => (
                  <div key={number} style={{ padding: 14, borderRadius: 9, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
                    <span style={{ width: 25, height: 25, display: "grid", placeItems: "center", background: "#ccfbf1", borderRadius: 8, color: "#0f766e", fontWeight: 800, fontSize: 12 }}>{number}</span>
                    <h3 style={{ margin: "10px 0 4px", fontSize: 13.5, color: "#0f172a" }}>{title}</h3>
                    <p style={{ margin: 0, color: "#64748b", fontSize: 12, lineHeight: 1.55 }}>{text}</p>
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 9, marginTop: 16 }}>
                <button type="button" style={primaryButton} disabled={busy} onClick={() => { setTab("pages"); }}>
                  <FileText size={15} />Select pages &amp; scan
                </button>
                <button type="button" style={subtleButton} disabled={busy} onClick={() => setTab("opportunities")}>
                  Review opportunities<ArrowRight size={14} />
                </button>
              </div>
            </section>
            <section style={{ ...cardStyle, padding: 20 }}>
              <PanelTitle title="Latest scan" description="Batch jobs can be resumed if you leave this page." />
              {dashboard?.scans?.length ? dashboard.scans.slice(0, 3).map((scan) => (
                <div key={scan.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "11px 0", borderTop: "1px solid #f1f5f9" }}>
                  <div>
                    <div style={{ color: "#334155", fontSize: 12.5, fontWeight: 700 }}>{scan.automatic ? "Automatic publish scan" : scan.isFull ? "Full SEO page scan" : "Selected page scan"}</div>
                    <div style={{ color: "#94a3b8", fontSize: 11.5, marginTop: 3 }}>{scan.processedPages}/{scan.totalPages} pages</div>
                  </div>
                  <Pill color={scan.status === "completed" ? "green" : scan.status === "failed" ? "red" : "amber"}>{scan.status}</Pill>
                </div>
              )) : <p style={{ color: "#94a3b8", fontSize: 13 }}>No scans have been run yet.</p>}
              <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid #e2e8f0" }}>
                <div style={{ fontSize: 12, fontWeight: 750, color: "#0f172a", marginBottom: 6 }}>Sitemap &amp; Registry Status</div>
                <div style={{ fontSize: 11.5, color: "#64748b", display: "grid", gap: 4 }}>
                  <div>Last sync: <strong>{dashboard?.settings?.lastSitemapSyncAt ? new Date(dashboard.settings.lastSitemapSyncAt).toLocaleString() : "Auto-bootstrapped (run Sync Sitemap for full HTTP check)"}</strong></div>
                  <div>Discovered in sitemap: <strong>{dashboard?.stats?.sitemapDiscovered ?? 0}</strong> · Valid registry: <strong>{dashboard?.stats?.eligibleDestinations ?? 0}</strong></div>
                  <div>Invalid / excluded: <strong>{dashboard?.stats?.invalidDestinations ?? 0}</strong> · Duplicates removed: <strong>{dashboard?.settings?.lastSyncStats?.duplicateCount ?? 0}</strong></div>
                  {(dashboard?.stats?.reviewFlaggedDestinations ?? 0) > 0 && (
                    <div style={{ color: "#b45309" }}>⚠ <strong>{dashboard.stats.reviewFlaggedDestinations}</strong> non-ophthalmology / third-party page(s) flagged for review in destination registry.</div>
                  )}
                </div>
              </div>
            </section>
          </div>
        </>
      )}

      {tab === "opportunities" && (
        <section style={{ ...cardStyle, padding: 18 }}>
          <PanelTitle
            title="Internal linking opportunities"
            description="Suggestions are generated from page titles, keywords, and active mappings. Existing anchors are preserved."
            action={<span style={{ color: "#64748b", fontSize: 12 }}>{suggestionPagination?.total ?? 0} items</span>}
          />
          <div style={{ display: "flex", gap: 9, marginBottom: 14, flexWrap: "wrap" }}>
            <div style={{ position: "relative", flex: "1 1 240px" }}>
              <Search size={15} style={{ position: "absolute", left: 10, top: 12, color: "#94a3b8" }} />
              <input value={suggestionSearch} onChange={(event) => { setSuggestionSearch(event.target.value); setSuggestionPage(1); }} placeholder="Search phrase, source, or destination" style={{ ...inputStyle, paddingLeft: 32 }} />
            </div>
            <select value={suggestionStatus} onChange={(event) => { setSuggestionStatus(event.target.value); setSuggestionPage(1); setSelectedSuggestions([]); }} style={{ ...inputStyle, width: "auto", minWidth: 145 }}>
              {["pending", "applied", "rejected", "stale", "rolled_back", "all"].map((value) => <option key={value} value={value}>{value === "all" ? "All statuses" : value.replace("_", " ")}</option>)}
            </select>
          </div>
          {suggestionStatus === "pending" && suggestions.length > 0 && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 12, padding: "9px 11px", borderRadius: 8, background: "#f8fafc" }}>
              <label style={{ display: "flex", alignItems: "center", gap: 7, color: "#475569", fontSize: 12, fontWeight: 650 }}>
                <input type="checkbox" checked={allVisibleSuggestionsSelected} onChange={(event) => setSelectedSuggestions(event.target.checked ? [...new Set([...selectedSuggestions, ...suggestions.map((row) => row.id)])] : selectedSuggestions.filter((id) => !suggestions.some((row) => row.id === id)))} />
                Select visible
              </label>
              {selectedSuggestions.length > 0 && <>
                <span style={{ color: "#64748b", fontSize: 12 }}>{selectedSuggestions.length} selected</span>
                <button type="button" style={{ border: 0, background: "transparent", color: "#0f766e", fontSize: 12, fontWeight: 650, cursor: "pointer", padding: "2px 4px" }} disabled={busy} onClick={() => setSelectedSuggestions([])}>Clear</button>
                <button type="button" style={primaryButton} disabled={busy} onClick={() => bulkSuggestionAction("approve")}>{busy ? <Loader2 size={14} className="adt-spin" /> : <CheckCheck size={14} />}{busy ? "Approving…" : "Approve selected"}</button>
                <button type="button" style={subtleButton} disabled={busy} onClick={() => bulkSuggestionAction("reject")}><X size={14} />Reject</button>
                <button type="button" style={subtleButton} disabled={busy} onClick={() => bulkSuggestionAction("remove")}><Trash2 size={14} />Remove</button>
              </>}
            </div>
          )}
          <div style={{ display: "grid", gap: 10 }}>
            {suggestions.map((item) => {
              const target = getSuggestionTargetDisplay(item);
              return (
              <article key={item.id} style={{ padding: 14, border: "1px solid #e2e8f0", borderRadius: 9, background: "#fff" }}>
                <div style={{ display: "flex", gap: 11, alignItems: "flex-start" }}>
                  {item.status === "pending" && <input type="checkbox" checked={selectedSuggestions.includes(item.id)} onChange={(event) => setSelectedSuggestions((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} aria-label={`Select suggestion ${item.id}`} style={{ marginTop: 4 }} />}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 7 }}>
                      <Pill color={item.status === "pending" ? "amber" : item.status === "applied" ? "green" : item.status === "stale" ? "red" : "gray"}>{item.status.replace("_", " ")}</Pill>
                      <Pill>{Math.round(item.relevance * 100)}% relevance</Pill>
                      {item.targetPage?.internalLinkMetric?.inboundLinks === 0 && <Pill color="amber">Orphan destination</Pill>}
                      {item.destination?.category && <Pill color="gray">{item.destination.category.replace("_", " ")}</Pill>}
                    </div>
                    <div style={{ marginTop: 8, color: "#0f172a", fontSize: 14, fontWeight: 750 }}>
                      <Link href={`/${item.sourcePage.slug}`} target="_blank" style={{ color: "#0f766e", textDecoration: "none" }}>{item.sourcePage.h1Title}</Link>
                      <ArrowRight size={14} style={{ display: "inline", margin: "0 6px", color: "#94a3b8" }} />
                      <Link href={target.href} target="_blank" style={{ color: "#0f766e", textDecoration: "none" }}>{target.title}</Link>
                    </div>
                    <div style={{ marginTop: 5, color: "#64748b", fontSize: 12 }}>
                      Link <strong style={{ color: "#334155" }}>{item.matchedPhrase}</strong> as “{item.anchorText}” · <code>{target.url}</code>
                    </div>
                    <div style={{ display: "flex", gap: 7, flexWrap: "wrap", marginTop: 11 }}>
                      <button type="button" style={subtleButton} onClick={() => openPreview(item.id)}><FileText size={13} />Preview</button>
                      {item.status === "pending" && <>
                        <button type="button" style={primaryButton} disabled={busy} onClick={() => suggestionAction(item.id, "approve")}><Check size={14} />Approve</button>
                        <button type="button" style={subtleButton} disabled={busy} onClick={() => editingSuggestion?.id === item.id ? setEditingSuggestion(null) : startEditingSuggestion(item)}><Settings2 size={13} />{editingSuggestion?.id === item.id ? "Close edit" : "Edit"}</button>
                        <button type="button" style={subtleButton} disabled={busy} onClick={() => suggestionAction(item.id, "reject")}><X size={14} />Reject</button>
                      </>}
                      {item.status !== "applied" && <button type="button" style={{ ...subtleButton, color: "#b91c1c" }} disabled={busy} onClick={() => suggestionAction(item.id, "remove")}><Trash2 size={13} />Remove</button>}
                    </div>
                    {editingSuggestion?.id === item.id && (
                      <div style={{ marginTop: 12, padding: 14, background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: 10, display: "grid", gap: 12 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                          <div style={{ fontSize: 12, color: "#334155" }}>
                            <strong>{item.sourcePage.h1Title}</strong>
                            {editPreview?.sectionName && <> · Section: <strong>{editPreview.sectionName}</strong></>}
                            {editPreview?.paragraphLabel && <> · Location: <strong>{editPreview.paragraphLabel}</strong></>}
                          </div>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            {editPreviewLoading ? (
                              <Pill color="gray">Checking live match…</Pill>
                            ) : editPreview ? (
                              <>
                                <Pill color={editPreview.matchFound ? "green" : "red"}>
                                  {editPreview.matchFound ? `Match: "${editPreview.matchedText}"` : "Keyword not found"}
                                </Pill>
                                <Pill color={editPreview.destinationValid ? "green" : "red"}>
                                  {editPreview.destinationValid ? "Destination valid" : "Destination invalid"}
                                </Pill>
                                <Pill color={editPreview.hyperlinkGenerated && !editPreview.alreadyLinked && !editPreview.isSelfLink ? "teal" : "red"}>
                                  {editPreview.valid ? "Hyperlink ready" : "Approval blocked"}
                                </Pill>
                              </>
                            ) : null}
                          </div>
                        </div>

                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
                          <label style={{ color: "#475569", fontSize: 11.5, fontWeight: 700 }}>Text to find (case-insensitive)
                            <input
                              style={{ ...inputStyle, marginTop: 4 }}
                              value={editingSuggestion.matchedPhrase}
                              onChange={(event) => setEditingSuggestion({ ...editingSuggestion, matchedPhrase: event.target.value })}
                              placeholder="Exact phrase inside paragraph"
                            />
                          </label>
                          <label style={{ color: "#475569", fontSize: 11.5, fontWeight: 700 }}>Anchor label <span style={{ fontWeight: 400 }}>(blank = preserve paragraph case)</span>
                            <input
                              style={{ ...inputStyle, marginTop: 4 }}
                              value={editingSuggestion.anchorText}
                              onChange={(event) => setEditingSuggestion({ ...editingSuggestion, anchorText: event.target.value })}
                              placeholder={editPreview?.matchedText || "Leave blank to preserve paragraph case"}
                            />
                          </label>
                        </div>

                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 10, alignItems: "start" }}>
                          <div>
                            <div style={{ color: "#475569", fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Destination page</div>
                            <DestinationSelector
                              selectedDestination={editingSuggestion.selectedDestination}
                              onSelect={(dest) =>
                                setEditingSuggestion((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        destinationId: dest.id,
                                        destinationUrl: dest.canonicalUrl,
                                        selectedDestination: dest,
                                      }
                                    : null
                                )
                              }
                              syncInfo={dashboard?.settings}
                              onSyncSitemap={() => syncSitemapNow(false)}
                              syncing={syncingSitemap}
                              onNotify={notify}
                            />
                          </div>
                          <label style={{ color: "#475569", fontSize: 11.5, fontWeight: 700 }}>Destination URL
                            <input
                              style={{ ...inputStyle, marginTop: 4 }}
                              value={editingSuggestion.destinationUrl}
                              onChange={(event) =>
                                setEditingSuggestion((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        destinationUrl: event.target.value,
                                        destinationId: null,
                                      }
                                    : null
                                )
                              }
                              placeholder="https://www.oracleeyehospital.com/..."
                            />
                          </label>
                        </div>

                        {editPreview && !editPreview.valid && editPreview.blockingReason && (
                          <div role="alert" style={{ padding: "8px 11px", borderRadius: 7, border: "1px solid #fecaca", background: "#fef2f2", color: "#991b1b", fontSize: 12 }}>
                            {editPreview.blockingReason}
                          </div>
                        )}

                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 10 }}>
                          <div style={{ border: "1px solid #e2e8f0", borderRadius: 8, background: "#fff", overflow: "hidden" }}>
                            <div style={{ padding: "7px 10px", background: "#f1f5f9", color: "#475569", fontSize: 11.5, fontWeight: 800 }}>Original paragraph (Before)</div>
                            <div className="seo-link-preview seo-link-preview--before" style={{ maxHeight: 220, overflow: "auto", padding: 12, color: "#334155", fontSize: 12.5, lineHeight: 1.65 }} dangerouslySetInnerHTML={{ __html: editPreview?.beforeHtml || "<em>Loading paragraph…</em>" }} />
                          </div>
                          <div style={{ border: "1px solid #cbd5e1", borderRadius: 8, background: "#fff", overflow: "hidden" }}>
                            <div style={{ padding: "7px 10px", background: editPreview?.valid ? "#f0fdfa" : "#fff1f2", color: editPreview?.valid ? "#0f766e" : "#9f1239", fontSize: 11.5, fontWeight: 800 }}>
                              Updated paragraph (After — live hyperlink preview)
                            </div>
                            <div className="seo-link-preview seo-link-preview--after" style={{ maxHeight: 220, overflow: "auto", padding: 12, color: "#334155", fontSize: 12.5, lineHeight: 1.65 }} dangerouslySetInnerHTML={{ __html: editPreview?.afterHtml || "<em style='color:#94a3b8'>No hyperlink generated yet. Check text to find and destination URL.</em>" }} />
                          </div>
                        </div>

                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                          <button type="button" style={subtleButton} disabled={busy} onClick={() => { setEditingSuggestion(null); setEditPreview(null); }}>Cancel</button>
                          <button type="button" style={subtleButton} disabled={busy || editPreviewLoading} onClick={saveSuggestionEdit}>
                            <Check size={13} />Save Changes
                          </button>
                          <button
                            type="button"
                            style={{ ...primaryButton, opacity: (busy || editPreviewLoading || !editPreview?.valid) ? 0.55 : 1, cursor: (busy || editPreviewLoading || !editPreview?.valid) ? "not-allowed" : "pointer" }}
                            disabled={busy || editPreviewLoading || !editPreview?.valid}
                            onClick={saveAndApproveSuggestion}
                          >
                            <CheckCheck size={14} />Save &amp; Approve
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </article>
              );
            })}
            {!suggestions.length && <div style={{ padding: 28, textAlign: "center", color: "#64748b", fontSize: 13 }}>No suggestions match these filters. Scan pages or add a keyword mapping to discover opportunities.</div>}
          </div>
          <Pager pagination={suggestionPagination} onPage={setSuggestionPage} />
        </section>
      )}

      {tab === "mappings" && (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(320px,.9fr) minmax(0,1.1fr)", gap: 14, alignItems: "start" }}>
          <form onSubmit={createRule} style={{ ...cardStyle, padding: 18 }}>
            <PanelTitle
              title="Add keyword mapping"
              description="Search verified site & sitemap destinations or validate any internal URL."
            />
            <label style={{ display: "block", marginBottom: 12, color: "#475569", fontSize: 12, fontWeight: 700 }}>Keyword or phrase
              <input required minLength={2} maxLength={160} value={ruleForm.keyword} onChange={(event) => setRuleForm({ ...ruleForm, keyword: event.target.value })} placeholder="e.g. cataract surgery in Moradabad" style={{ ...inputStyle, marginTop: 5 }} />
            </label>
            <label style={{ display: "block", marginBottom: 12, color: "#475569", fontSize: 12, fontWeight: 700 }}>Anchor variations <span style={{ fontWeight: 400 }}>(comma or newline separated)</span>
              <textarea value={ruleForm.anchorVariations} onChange={(event) => setRuleForm({ ...ruleForm, anchorVariations: event.target.value })} rows={3} placeholder={"cataract treatment\nphaco cataract surgery"} style={{ ...inputStyle, marginTop: 5, resize: "vertical" }} />
            </label>
            <div style={{ display: "grid", gap: 12 }}>
              <label style={{ color: "#475569", fontSize: 12, fontWeight: 700 }}>Link category
                <select value={ruleForm.category} onChange={(event) => setRuleForm({ ...ruleForm, category: event.target.value })} style={{ ...inputStyle, marginTop: 5 }}>
                  <option value="category">Category</option><option value="service">Service</option><option value="location">Location</option>
                </select>
              </label>
              <div>
                <div style={{ color: "#475569", fontSize: 12, fontWeight: 700, marginBottom: 5 }}>Destination page</div>
                <DestinationSelector
                  selectedDestination={selectedDestination}
                  onSelect={setSelectedDestination}
                  syncInfo={dashboard?.settings}
                  onSyncSitemap={() => syncSitemapNow(false)}
                  syncing={syncingSitemap}
                  onNotify={notify}
                />
              </div>
            </div>
            <button type="submit" style={{ ...primaryButton, marginTop: 14 }} disabled={busy}><Plus size={14} />Add mapping</button>
          </form>
          <section style={{ ...cardStyle, padding: 18 }}>
            <PanelTitle
              title="Keyword destinations"
              description={`${rules.length} mappings · inactive mappings are excluded from suggestions`}
              action={
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button type="button" style={primaryButton} onClick={() => { setImportError(""); setImportModalOpen(true); }} disabled={busy}>
                    <Upload size={14} />Import Excel / CSV
                  </button>
                  <a href={`${API}/rules/template?format=xlsx`} style={{ ...subtleButton, textDecoration: "none" }}>
                    <FileSpreadsheet size={14} />Sample Template
                  </a>
                  <a href={`${API}/rules/export?format=xlsx`} style={{ ...subtleButton, textDecoration: "none" }}>
                    <Download size={14} />Export
                  </a>
                </div>
              }
            />
            {dashboard?.settings?.lastSyncStats && (
              <div style={{ marginBottom: 12, padding: "9px 12px", borderRadius: 8, background: "#f8fafc", border: "1px solid #e2e8f0", display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between", fontSize: 11.5, color: "#475569" }}>
                <span>
                  Sitemap synced: <strong>{new Date(dashboard.settings.lastSitemapSyncAt).toLocaleString()}</strong> · Discovered: <strong>{dashboard.settings.lastSyncStats.totalDiscovered}</strong> · Valid: <strong style={{ color: "#15803d" }}>{dashboard.settings.lastSyncStats.validCount}</strong> · Invalid: <strong style={{ color: "#b91c1c" }}>{dashboard.settings.lastSyncStats.invalidCount}</strong> · Duplicates: <strong>{dashboard.settings.lastSyncStats.duplicateCount}</strong>
                </span>
              </div>
            )}
            <div style={{ display: "grid", gap: 8 }}>
              {rules.map((rule) => {
                const target = getRuleTargetDisplay(rule);
                return (
                <div key={rule.id} style={{ display: "flex", alignItems: "center", gap: 11, padding: 12, border: `1px solid ${target.needsReview ? "#fde68a" : "#e2e8f0"}`, borderRadius: 8 }}>
                  <div style={{ width: 32, height: 32, flex: "0 0 auto", display: "grid", placeItems: "center", borderRadius: 9, background: rule.category === "location" ? "#e0f2fe" : "#ccfbf1", color: rule.category === "location" ? "#0369a1" : "#0f766e" }}>
                    {rule.category === "location" ? <MapPin size={16} /> : rule.category === "service" ? <Stethoscope size={16} /> : <Link2 size={16} />}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <span style={{ color: "#0f172a", fontWeight: 750, fontSize: 13 }}>{rule.keyword}</span>
                      {target.needsReview && <Pill color="amber">Needs review</Pill>}
                    </div>
                    <div style={{ marginTop: 3, color: "#64748b", fontSize: 11.5, wordBreak: "break-all" }}>
                      {target.title} · <a href={target.url} target="_blank" rel="noreferrer" style={{ color: "#0f766e" }}>{target.url}</a>
                    </div>
                    {Array.isArray(rule.anchorVariations) && rule.anchorVariations.length > 0 && <div style={{ color: "#94a3b8", fontSize: 11, marginTop: 3 }}>Variations: {rule.anchorVariations.join(", ")}</div>}
                  </div>
                  <Pill color={rule.active ? "green" : "gray"}>{rule.active ? "active" : "paused"}</Pill>
                  <button type="button" style={subtleButton} disabled={busy} title={rule.active ? "Pause mapping" : "Activate mapping"} onClick={async () => {
                    try { await request(`${API}/rules/${rule.id}`, { method: "PATCH", body: JSON.stringify({ active: !rule.active }) }); await loadRules(); }
                    catch (reason) { notify(reason.message, true); }
                  }}>{rule.active ? "Pause" : "Activate"}</button>
                  <button type="button" style={{ ...subtleButton, color: "#b91c1c", padding: 8 }} disabled={busy} aria-label={`Delete ${rule.keyword} mapping`} onClick={async () => {
                    if (!window.confirm(`Delete the "${rule.keyword}" mapping?`)) return;
                    try { await request(`${API}/rules/${rule.id}`, { method: "DELETE" }); await Promise.all([loadRules(), loadDashboard()]); notify("Mapping deleted."); }
                    catch (reason) { notify(reason.message, true); }
                  }}><Trash2 size={14} /></button>
                </div>
                );
              })}
              {!rules.length && <div style={{ padding: 22, textAlign: "center", color: "#64748b", fontSize: 13 }}>No mappings yet. Add one above or import an Excel / CSV sheet.</div>}
            </div>
          </section>
        </div>
      )}

      {tab === "pages" && (
        <section style={{ ...cardStyle, padding: 18 }}>
          <PanelTitle
            title="SEO pages & batch scanning"
            description="Select specific pages or leave the selection empty to scan the entire SEO page library."
            action={<button type="button" style={primaryButton} onClick={startScan} disabled={busy}><Play size={14} />{selectedPages.length ? `Scan ${selectedPages.length} selected` : "Scan all pages"}</button>}
          />
          <div style={{ display: "flex", gap: 9, flexWrap: "wrap", marginBottom: 13 }}>
            <div style={{ position: "relative", flex: "1 1 260px" }}>
              <Search size={15} style={{ position: "absolute", left: 10, top: 12, color: "#94a3b8" }} />
              <input value={pageSearch} onChange={(event) => { setPageSearch(event.target.value); setPageNumber(1); }} placeholder="Search title, URL, or keyword" style={{ ...inputStyle, paddingLeft: 32 }} />
            </div>
            <select value={pageStatus} onChange={(event) => { setPageStatus(event.target.value); setPageNumber(1); }} style={{ ...inputStyle, width: "auto", minWidth: 130 }}>
              <option value="published">Published</option><option value="draft">Draft</option><option value="all">All statuses</option>
            </select>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 700 }}>
              <thead><tr style={{ color: "#64748b", textAlign: "left", fontSize: 11.5, background: "#f8fafc" }}>
                <th style={{ padding: 10, width: 40 }}><input type="checkbox" checked={allVisiblePagesSelected} onChange={(event) => setSelectedPages(event.target.checked ? [...new Set([...selectedPages, ...pageRows.map((row) => row.id)])] : selectedPages.filter((id) => !pageRows.some((row) => row.id === id)))} aria-label="Select visible pages" /></th>
                <th style={{ padding: 10 }}>SEO page</th><th style={{ padding: 10 }}>Canonical URL</th><th style={{ padding: 10 }}>In / out links</th><th style={{ padding: 10 }}>Status</th>
              </tr></thead>
              <tbody>
                {pageRows.map((row) => (
                  <tr key={row.id} style={{ borderTop: "1px solid #e2e8f0" }}>
                    <td style={{ padding: 10 }}><input type="checkbox" checked={selectedPages.includes(row.id)} onChange={(event) => setSelectedPages((current) => event.target.checked ? [...current, row.id] : current.filter((id) => id !== row.id))} aria-label={`Select ${row.h1Title}`} /></td>
                    <td style={{ padding: 10 }}><div style={{ color: "#0f172a", fontSize: 12.5, fontWeight: 700 }}>{row.h1Title}</div><code style={{ color: "#64748b", fontSize: 11 }}>/{row.slug}</code></td>
                    <td style={{ padding: 10, color: "#64748b", fontSize: 11.5, overflowWrap: "anywhere" }}>{row.canonicalUrl || "—"}</td>
                    <td style={{ padding: 10, color: "#475569", fontSize: 12 }}>
                      {row.internalLinkMetric ? (
                        <span>
                          {row.internalLinkMetric.inboundLinks} / {row.internalLinkMetric.outboundLinks}
                          {row.status === "published" && !row.noindex && row.internalLinkMetric.inboundLinks === 0 && <span style={{ marginLeft: 6, color: "#b45309", fontWeight: 700 }}>Orphan</span>}
                        </span>
                      ) : "Not scanned"}
                    </td>
                    <td style={{ padding: 10, display: "flex", gap: 5 }}><Pill color={row.status === "published" ? "green" : "gray"}>{row.status}</Pill>{row.noindex && <Pill color="amber">noindex</Pill>}</td>
                  </tr>
                ))}
                {!pageRows.length && <tr><td colSpan={5} style={{ padding: 25, textAlign: "center", color: "#64748b", fontSize: 13 }}>No pages match these filters.</td></tr>}
              </tbody>
            </table>
          </div>
          <Pager pagination={pagePagination} onPage={setPageNumber} />
        </section>
      )}

      {tab === "issues" && (
        <section style={{ ...cardStyle, padding: 18 }}>
          <PanelTitle title="Broken and non-canonical links" description="Issues are refreshed when their source page is scanned." />
          <div style={{ display: "grid", gap: 9 }}>
            {issues.map((issue) => (
              <article key={issue.id} style={{ padding: 13, border: "1px solid #fee2e2", background: "#fffafa", borderRadius: 8 }}>
                <div style={{ display: "flex", gap: 9, alignItems: "center", flexWrap: "wrap" }}>
                  <Pill color="red">{issue.reason.replaceAll("_", " ")}</Pill>
                  <Link href={`/${issue.sourcePage.slug}`} target="_blank" style={{ fontSize: 12.5, color: "#0f766e", fontWeight: 700 }}>{issue.sourcePage.h1Title}</Link>
                </div>
                <div style={{ marginTop: 7, color: "#334155", fontSize: 12 }}>Anchor: “{issue.anchorText || "(empty)"}”</div>
                <code style={{ display: "block", marginTop: 5, color: "#b91c1c", fontSize: 11.5, overflowWrap: "anywhere" }}>{issue.href}</code>
              </article>
            ))}
            {!issues.length && <div style={{ padding: 25, textAlign: "center", color: "#64748b", fontSize: 13 }}>No broken SEO-page links are currently recorded.</div>}
          </div>
          <Pager pagination={issuePagination} onPage={setIssuePage} />
        </section>
      )}

      {tab === "history" && (
        <section style={{ ...cardStyle, padding: 18 }}>
          <PanelTitle title="Change history & rollback" description="Rollbacks only proceed when the page content still matches the exact state created by the original operation." />
          <div style={{ display: "grid", gap: 8 }}>
            {audit.map((item) => (
              <div key={item.id} style={{ display: "flex", gap: 12, alignItems: "center", padding: 12, border: "1px solid #e2e8f0", borderRadius: 8, flexWrap: "wrap" }}>
                <div style={{ width: 34, height: 34, borderRadius: 9, background: item.rolledBackAt ? "#f1f5f9" : "#ccfbf1", color: item.rolledBackAt ? "#64748b" : "#0f766e", display: "grid", placeItems: "center" }}><Undo2 size={16} /></div>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ color: "#0f172a", fontSize: 12.5, fontWeight: 750 }}>{item.page?.h1Title || `SEO page #${item.sourcePageId}`}</div>
                  <div style={{ marginTop: 3, color: "#64748b", fontSize: 11.5 }}>{item.suggestionCount} suggestion(s) · {new Date(item.createdAt).toLocaleString()}</div>
                </div>
                <Pill color={item.rolledBackAt ? "gray" : "green"}>{item.rolledBackAt ? "rolled back" : "applied"}</Pill>
                {!item.rolledBackAt && <button type="button" style={subtleButton} disabled={busy} onClick={() => rollback(item.id)}><Undo2 size={14} />Undo change</button>}
              </div>
            ))}
            {!audit.length && <div style={{ padding: 24, textAlign: "center", color: "#64748b", fontSize: 13 }}>Approved links will appear here with a rollback option.</div>}
          </div>
        </section>
      )}

      {tab === "settings" && (
        <form onSubmit={saveSettings} style={{ ...cardStyle, maxWidth: 760, padding: 20 }}>
          <PanelTitle title="Automatic linking safeguards" description="These limits control suggestions and batch processing. Links are never inserted without administrator approval." />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 14 }}>
            <label style={{ color: "#475569", fontSize: 12, fontWeight: 700 }}>Maximum internal links per page
              <input type="number" min="1" max="30" required value={settingsForm.maxLinksPerPage} onChange={(event) => setSettingsForm({ ...settingsForm, maxLinksPerPage: event.target.value })} style={{ ...inputStyle, marginTop: 5 }} />
              <small style={{ display: "block", marginTop: 4, color: "#94a3b8", fontWeight: 400 }}>Counts existing internal anchors before suggesting more.</small>
            </label>
            <label style={{ color: "#475569", fontSize: 12, fontWeight: 700 }}>Minimum relevance
              <input type="number" step="0.01" min="0.30" max="0.98" required value={settingsForm.relevanceThreshold} onChange={(event) => setSettingsForm({ ...settingsForm, relevanceThreshold: event.target.value })} style={{ ...inputStyle, marginTop: 5 }} />
              <small style={{ display: "block", marginTop: 4, color: "#94a3b8", fontWeight: 400 }}>Range 0.30–0.98. Keyword mappings receive a high match score.</small>
            </label>
            <label style={{ color: "#475569", fontSize: 12, fontWeight: 700 }}>Pages per scan batch
              <input type="number" min="1" max="100" required value={settingsForm.batchSize} onChange={(event) => setSettingsForm({ ...settingsForm, batchSize: event.target.value })} style={{ ...inputStyle, marginTop: 5 }} />
              <small style={{ display: "block", marginTop: 4, color: "#94a3b8", fontWeight: 400 }}>Progress is persisted after each batch and can be resumed.</small>
            </label>
          </div>
          <button type="submit" style={{ ...primaryButton, marginTop: 18 }} disabled={busy}><Check size={14} />Save settings</button>
        </form>
      )}

      {preview && (
        <div role="dialog" aria-modal="true" aria-label="Internal link content preview" onClick={() => setPreview(null)} style={{ position: "fixed", inset: 0, zIndex: 1200, padding: 18, background: "rgba(15,23,42,.56)", display: "grid", placeItems: "center" }}>
          <section onClick={(event) => event.stopPropagation()} style={{ ...cardStyle, width: "min(1050px, 100%)", maxHeight: "90vh", overflow: "auto", padding: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 12 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, color: "#0f172a" }}>Before &amp; after content preview</h2>
                <p style={{ margin: "5px 0 0", color: "#64748b", fontSize: 12 }}>
                  {preview.suggestion.sourcePage.h1Title} → {preview.suggestion.destination?.title || preview.suggestion.targetPage?.h1Title || preview.suggestion.destination?.path || "Destination"}
                  {preview.preview?.sectionName ? ` · ${preview.preview.sectionName}` : ""}
                  {preview.preview?.paragraphLabel ? ` (${preview.preview.paragraphLabel})` : ""}
                </p>
                {preview.preview && (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                    <Pill color={preview.preview.matchFound ? "green" : "red"}>
                      {preview.preview.matchFound ? `Match found: "${preview.preview.matchedText}"` : "Keyword not found"}
                    </Pill>
                    <Pill color={preview.preview.destinationValid ? "green" : "red"}>
                      {preview.preview.destinationValid ? "Destination valid" : "Destination invalid"}
                    </Pill>
                    <Pill color={preview.preview.hyperlinkGenerated ? "teal" : "red"}>
                      {preview.preview.hyperlinkGenerated ? "Hyperlink generated" : "No hyperlink"}
                    </Pill>
                  </div>
                )}
              </div>
              <button type="button" onClick={() => setPreview(null)} style={{ ...subtleButton, padding: 7 }} aria-label="Close preview"><X size={16} /></button>
            </div>
            {preview.preview && !preview.preview.valid && preview.preview.blockingReason && (
              <div role="alert" style={{ marginTop: 12, padding: "9px 12px", borderRadius: 8, border: "1px solid #fecaca", background: "#fef2f2", color: "#991b1b", fontSize: 12.5 }}>
                {preview.preview.blockingReason}
              </div>
            )}
            {preview.preview ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 12, marginTop: 16 }}>
                <div style={{ border: "1px solid #e2e8f0", borderRadius: 9, overflow: "hidden" }}>
                  <div style={{ padding: "9px 12px", background: "#f8fafc", color: "#475569", fontSize: 12, fontWeight: 800 }}>Before (Original)</div>
                  <div className="seo-link-preview seo-link-preview--before" style={{ maxHeight: 380, overflow: "auto", padding: 14, color: "#334155", fontSize: 13, lineHeight: 1.7 }} dangerouslySetInnerHTML={{ __html: preview.preview.beforeHtml || "<em>Content unavailable.</em>" }} />
                </div>
                <div style={{ border: "1px solid #e2e8f0", borderRadius: 9, overflow: "hidden" }}>
                  <div style={{ padding: "9px 12px", background: "#f0fdfa", color: "#0f766e", fontSize: 12, fontWeight: 800 }}>After (With inserted link)</div>
                  <div className="seo-link-preview seo-link-preview--after" style={{ maxHeight: 380, overflow: "auto", padding: 14, color: "#334155", fontSize: 13, lineHeight: 1.7 }} dangerouslySetInnerHTML={{ __html: preview.preview.afterHtml || "<em style='color:#94a3b8'>No hyperlink generated.</em>" }} />
                </div>
              </div>
            ) : <p style={{ padding: 14, color: "#b91c1c" }}>This content changed after scanning, or the destination is no longer eligible. Run a fresh scan.</p>}
            {preview.suggestion.status === "pending" && (
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
                <button type="button" style={subtleButton} onClick={() => setPreview(null)}>Close preview</button>
                <button type="button" style={subtleButton} onClick={() => { startEditingSuggestion(preview.suggestion); setPreview(null); }}><Settings2 size={14} />Edit suggestion</button>
                <button
                  type="button"
                  style={{ ...primaryButton, opacity: (busy || !preview.preview?.valid) ? 0.55 : 1, cursor: (busy || !preview.preview?.valid) ? "not-allowed" : "pointer" }}
                  disabled={busy || !preview.preview?.valid}
                  onClick={() => suggestionAction(preview.suggestion.id, "approve")}
                >
                  <Check size={14} />Approve this link
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      {importModalOpen && (
        <div role="dialog" aria-modal="true" aria-label="Import keyword mappings from Excel or CSV" onClick={() => !importBusy && setImportModalOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 1200, padding: 18, background: "rgba(15,23,42,.56)", display: "grid", placeItems: "center" }}>
          <section onClick={(event) => event.stopPropagation()} style={{ ...cardStyle, width: "min(1080px, 100%)", maxHeight: "90vh", overflow: "auto", padding: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 12 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, color: "#0f172a" }}>Bulk Import Keyword Mappings (Excel / CSV)</h2>
                <p style={{ margin: "4px 0 0", color: "#64748b", fontSize: 12 }}>
                  Columns: <code>keyword</code>, <code>anchor_variations</code> (comma-separated), <code>category</code>, <code>destination_url</code>. Destinations resolve against the unified registry.
                </p>
              </div>
              <button type="button" onClick={() => !importBusy && setImportModalOpen(false)} style={{ ...subtleButton, padding: 7 }} aria-label="Close import modal"><X size={16} /></button>
            </div>

            <div style={{ marginTop: 14, padding: 14, border: "1px dashed #94a3b8", borderRadius: 9, background: "#f8fafc", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <label style={{ ...primaryButton, cursor: importBusy ? "not-allowed" : "pointer" }}>
                  {importBusy ? <Loader2 size={14} className="adt-spin" /> : <Upload size={14} />}
                  {importFileName ? `Change file (${importFileName})` : "Choose .xlsx, .xls, or .csv"}
                  <input type="file" accept=".xlsx,.xls,.csv" style={{ display: "none" }} disabled={importBusy} onChange={handleImportFileUpload} />
                </label>
                <a href={`${API}/rules/template?format=csv`} style={{ ...subtleButton, textDecoration: "none" }}>
                  <Download size={13} />CSV template
                </a>
                <a href={`${API}/rules/export?format=csv`} style={{ ...subtleButton, textDecoration: "none" }}>
                  <Download size={13} />Export CSV
                </a>
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#475569" }}>
                <input type="checkbox" disabled={importBusy} checked={importAllowLiveLookup} onChange={(e) => setImportAllowLiveLookup(e.target.checked)} />
                Live-verify uncached internal URLs
              </label>
            </div>

            {importError && (
              <div role="alert" style={{ marginTop: 12, padding: "10px 12px", borderRadius: 8, border: "1px solid #fecaca", background: "#fef2f2", color: "#991b1b", fontSize: 12.5 }}>
                {importError}
              </div>
            )}

            {importPreview && (
              <>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 14 }}>
                  <Pill color="gray">Total: {importPreview.counts.total}</Pill>
                  <Pill color="green">Valid: {importPreview.counts.valid}</Pill>
                  <Pill color="red">Invalid: {importPreview.counts.invalid}</Pill>
                  <Pill color="amber">Duplicate: {importPreview.counts.duplicate}</Pill>
                  <Pill color="amber">Conflict: {importPreview.counts.conflict}</Pill>
                  <div style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
                    {importPreview.counts.conflict > 0 && (
                      <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, color: "#92400e", fontWeight: 600 }}>
                        <input type="checkbox" disabled={importBusy} checked={importAllowConflicts} onChange={(e) => setImportAllowConflicts(e.target.checked)} />
                        Allow conflicted keywords
                      </label>
                    )}
                    <button
                      type="button"
                      style={subtleButton}
                      disabled={importBusy}
                      onClick={() =>
                        setImportPreview((prev) => ({
                          ...prev,
                          rows: prev.rows.map((r) => ({ ...r, approved: r.status === "valid" })),
                        }))
                      }
                    >
                      Approve all valid
                    </button>
                  </div>
                </div>

                <div style={{ overflowX: "auto", marginTop: 12, border: "1px solid #e2e8f0", borderRadius: 8, maxHeight: 360 }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760, fontSize: 12 }}>
                    <thead style={{ position: "sticky", top: 0, background: "#f8fafc", zIndex: 1 }}>
                      <tr style={{ textAlign: "left", color: "#475569" }}>
                        <th style={{ padding: 9 }}>Use</th>
                        <th style={{ padding: 9 }}>Row</th>
                        <th style={{ padding: 9 }}>Keyword</th>
                        <th style={{ padding: 9 }}>Anchor variations</th>
                        <th style={{ padding: 9 }}>Category</th>
                        <th style={{ padding: 9 }}>Destination</th>
                        <th style={{ padding: 9 }}>Validation</th>
                      </tr>
                    </thead>
                    <tbody>
                      {importPreview.rows.map((row) => {
                        const canApprove = row.status === "valid" || (row.status === "conflict" && importAllowConflicts);
                        return (
                          <tr key={`${row.rowNumber}-${row.keyword}`} style={{ borderTop: "1px solid #e2e8f0", background: row.status === "invalid" ? "#fffafa" : "#fff" }}>
                            <td style={{ padding: 9 }}>
                              <input
                                type="checkbox"
                                disabled={!canApprove || importBusy}
                                checked={Boolean(row.approved && canApprove)}
                                onChange={(e) =>
                                  setImportPreview((prev) => ({
                                    ...prev,
                                    rows: prev.rows.map((item) =>
                                      item.rowNumber === row.rowNumber ? { ...item, approved: e.target.checked } : item
                                    ),
                                  }))
                                }
                              />
                            </td>
                            <td style={{ padding: 9, color: "#64748b" }}>{row.rowNumber}</td>
                            <td style={{ padding: 9, fontWeight: 700, color: "#0f172a" }}>{row.keyword || "—"}</td>
                            <td style={{ padding: 9, color: "#475569" }}>{row.anchorVariationsRaw || "—"}</td>
                            <td style={{ padding: 9 }}>{row.category}</td>
                            <td style={{ padding: 9 }}>
                              <div style={{ fontWeight: 600, color: "#0f172a" }}>{row.destinationTitle || "—"}</div>
                              <code style={{ fontSize: 11, color: "#64748b" }}>{row.normalizedUrl || row.destinationUrl || "—"}</code>
                            </td>
                            <td style={{ padding: 9 }}>
                              <Pill color={row.status === "valid" ? "green" : row.status === "invalid" ? "red" : "amber"}>{row.status}</Pill>
                              {row.issues?.map((msg, i) => (
                                <div key={i} style={{ marginTop: 3, color: "#b91c1c", fontSize: 11 }}>{msg}</div>
                              ))}
                              {row.warnings?.map((msg, i) => (
                                <div key={i} style={{ marginTop: 3, color: "#92400e", fontSize: 11 }}>{msg}</div>
                              ))}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
                  <button type="button" style={subtleButton} disabled={importBusy} onClick={() => setImportModalOpen(false)}>Cancel</button>
                  <button
                    type="button"
                    style={primaryButton}
                    disabled={importBusy || !importPreview.rows.some((r) => r.approved && (r.status === "valid" || (r.status === "conflict" && importAllowConflicts)))}
                    onClick={commitBulkImport}
                  >
                    {importBusy ? <Loader2 size={14} className="adt-spin" /> : <CheckCheck size={14} />}
                    {importBusy
                      ? `Importing ${importPreview.rows.filter((r) => r.approved && (r.status === "valid" || (r.status === "conflict" && importAllowConflicts))).length} mappings…`
                      : "Import Approved Mappings"}
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
