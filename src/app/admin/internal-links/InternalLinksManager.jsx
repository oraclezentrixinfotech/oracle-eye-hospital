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
  FolderTree,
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
import TopicClustersTab from "./TopicClustersTab";
import "../admin.css";

const API = "/api/admin/internal-links";
const DEFAULT_ADAPTIVE_TIERS_UI = [
  { maxWords: 299, limit: 3, label: "Below 300 words" },
  { maxWords: 600, limit: 5, label: "300–600 words" },
  { maxWords: 1000, limit: 8, label: "601–1000 words" },
  { maxWords: 1500, limit: 10, label: "1001–1500 words" },
  { maxWords: 2000, limit: 12, label: "1501–2000 words" },
  { maxWords: 3000, limit: 15, label: "2001–3000 words" },
  { maxWords: null, limit: 20, label: "Above 3000 words" },
];

function serializeOverridesToText(overrides = {}) {
  return Object.entries(overrides || {})
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
}

function parseOverridesFromText(text = "") {
  const out = {};
  for (const line of String(text || "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.includes("=")) continue;
    const [rawPath, rawLimit] = trimmed.split("=", 2);
    const key = String(rawPath || "").trim().toLowerCase();
    const num = Number(String(rawLimit || "").trim());
    if (key && Number.isInteger(num) && num >= 0 && num <= 40) {
      out[key.startsWith("/") ? key : `/${key}`] = num;
    }
  }
  return out;
}

const UI_STATE_STORAGE_KEY = "oeh_internal_links_ui_v1";
const TABS = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "opportunities", label: "Opportunities", icon: Sparkles },
  { id: "clusters", label: "Topic clusters", icon: FolderTree },
  { id: "mappings", label: "Keyword mappings", icon: Link2 },
  { id: "pages", label: "Pages & scan", icon: FileText },
  { id: "issues", label: "Broken links", icon: AlertTriangle },
  { id: "history", label: "History", icon: Clock3 },
  { id: "settings", label: "Settings", icon: Settings2 },
];
const VALID_TAB_IDS = new Set(TABS.map((item) => item.id));
const DEFAULT_PAGE_FILTERS = {
  search: "",
  status: "published",
  linkHealth: "all",
  pageType: "all",
  categoryId: "all",
  sort: "priority",
  pageNumber: 1,
};
const DEFAULT_OPPORTUNITY_FILTERS = {
  search: "",
  status: "all_pending",
  page: 1,
};

function getPageScrollContainer() {
  if (typeof document === "undefined") return null;
  return document.querySelector(".ad-content") || document.scrollingElement || document.documentElement;
}

function getPageScrollTop() {
  if (typeof window === "undefined") return 0;
  const container = getPageScrollContainer();
  if (container && container !== document.documentElement && container !== document.body) {
    return container.scrollTop || 0;
  }
  return window.scrollY || document.documentElement?.scrollTop || 0;
}

function setPageScrollTop(top) {
  if (typeof window === "undefined") return;
  const safeTop = Math.max(0, Number(top) || 0);
  const container = getPageScrollContainer();
  if (container && container !== document.documentElement && container !== document.body) {
    container.scrollTop = safeTop;
  } else {
    window.scrollTo({ top: safeTop, behavior: "auto" });
  }
}

function handlePreviewHtmlClick(event) {
  const anchor = event.target?.closest?.("a[href]");
  if (!anchor) return;
  const rawHref = anchor.getAttribute("href");
  if (!rawHref || rawHref.startsWith("#")) return;
  event.preventDefault();
  event.stopPropagation();
  try {
    const resolved = new URL(rawHref, window.location.origin).href;
    window.open(resolved, "_blank", "noopener,noreferrer");
  } catch {
    window.open(rawHref, "_blank", "noopener,noreferrer");
  }
}

function readSessionUiState() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(UI_STATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function writeSessionUiState(payload) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(UI_STATE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore sessionStorage quota/security errors safely
  }
}

function getBrowserNavigationType() {
  if (typeof window === "undefined" || !window.performance?.getEntriesByType) return "navigate";
  try {
    const entry = window.performance.getEntriesByType("navigation")?.[0];
    return entry?.type || "navigate";
  } catch {
    return "navigate";
  }
}

function parseUrlUiState(searchString) {
  const params = new URLSearchParams(searchString || "");
  const trackedKeys = [
    "tab",
    "modal",
    "suggestionId",
    "editId",
    "oppsAll",
    "oppsKeys",
    "detailsKey",
    "detailsTab",
    "pq",
    "pStatus",
    "pHealth",
    "pType",
    "pCat",
    "pSort",
    "pPage",
    "oq",
    "oStatus",
    "oPage",
    "iPage",
  ];
  const hasUrlParams = trackedKeys.some((key) => params.has(key));
  const rawTab = params.get("tab");
  const tab = VALID_TAB_IDS.has(rawTab) ? rawTab : null;
  const modal = params.get("modal") || null;
  const suggestionIdNum = Number.parseInt(params.get("suggestionId") || "", 10);
  const suggestionId = Number.isInteger(suggestionIdNum) && suggestionIdNum > 0 ? suggestionIdNum : null;
  const editIdNum = Number.parseInt(params.get("editId") || "", 10);
  const editId = Number.isInteger(editIdNum) && editIdNum > 0 ? editIdNum : null;
  const oppsAll = params.get("oppsAll") === "1";
  const oppsKeys = (params.get("oppsKeys") || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const detailsKey = params.get("detailsKey") || null;
  const detailsTab = params.get("detailsTab") === "outgoing" ? "outgoing" : "incoming";

  const pages = {};
  if (params.has("pq")) pages.search = params.get("pq") || "";
  if (params.has("pStatus")) pages.status = params.get("pStatus") || DEFAULT_PAGE_FILTERS.status;
  if (params.has("pHealth")) pages.linkHealth = params.get("pHealth") || DEFAULT_PAGE_FILTERS.linkHealth;
  if (params.has("pType")) pages.pageType = params.get("pType") || DEFAULT_PAGE_FILTERS.pageType;
  if (params.has("pCat")) pages.categoryId = params.get("pCat") || DEFAULT_PAGE_FILTERS.categoryId;
  if (params.has("pSort")) pages.sort = params.get("pSort") || DEFAULT_PAGE_FILTERS.sort;
  if (params.has("pPage")) {
    const num = Number.parseInt(params.get("pPage") || "1", 10);
    pages.pageNumber = Number.isInteger(num) && num > 0 ? num : 1;
  }

  const opportunities = {};
  if (params.has("oq")) opportunities.search = params.get("oq") || "";
  if (params.has("oStatus")) opportunities.status = params.get("oStatus") || DEFAULT_OPPORTUNITY_FILTERS.status;
  if (params.has("oPage")) {
    const num = Number.parseInt(params.get("oPage") || "1", 10);
    opportunities.page = Number.isInteger(num) && num > 0 ? num : 1;
  }

  const issuesPageNum = Number.parseInt(params.get("iPage") || "", 10);
  const issuesPage = params.has("iPage") && Number.isInteger(issuesPageNum) && issuesPageNum > 0 ? issuesPageNum : null;

  return {
    hasUrlParams,
    tab,
    modal,
    suggestionId,
    editId,
    oppsAll,
    oppsKeys,
    detailsKey,
    detailsTab,
    pages,
    opportunities,
    issuesPage,
  };
}

function buildUrlSearchFromUiState({
  tab,
  modal,
  suggestionId,
  editId,
  orphanOppsContext,
  linkDetailsModal,
  pageSearch,
  pageStatus,
  pageLinkHealth,
  pageTypeFilter,
  pageCategoryFilter,
  pageSort,
  pageNumber,
  suggestionSearch,
  suggestionStatus,
  suggestionPage,
  issuePage,
}) {
  const params = new URLSearchParams();
  if (tab && (tab !== "overview" || modal)) {
    params.set("tab", tab);
  }
  if (tab === "pages") {
    if (pageSearch) params.set("pq", pageSearch);
    if (pageStatus !== DEFAULT_PAGE_FILTERS.status) params.set("pStatus", pageStatus);
    if (pageLinkHealth !== DEFAULT_PAGE_FILTERS.linkHealth) params.set("pHealth", pageLinkHealth);
    if (pageTypeFilter !== DEFAULT_PAGE_FILTERS.pageType) params.set("pType", pageTypeFilter);
    if (pageCategoryFilter && pageCategoryFilter !== DEFAULT_PAGE_FILTERS.categoryId) params.set("pCat", pageCategoryFilter);
    if (pageSort !== DEFAULT_PAGE_FILTERS.sort) params.set("pSort", pageSort);
    if (pageNumber > 1) params.set("pPage", String(pageNumber));
  } else if (tab === "opportunities") {
    if (suggestionSearch) params.set("oq", suggestionSearch);
    if (suggestionStatus !== DEFAULT_OPPORTUNITY_FILTERS.status) params.set("oStatus", suggestionStatus);
    if (suggestionPage > 1) params.set("oPage", String(suggestionPage));
    if (editId) params.set("editId", String(editId));
  } else if (tab === "issues") {
    if (issuePage > 1) params.set("iPage", String(issuePage));
  }

  if (modal === "preview" && suggestionId) {
    params.set("modal", "preview");
    params.set("suggestionId", String(suggestionId));
    if (orphanOppsContext) {
      if (orphanOppsContext.allOrphans) params.set("oppsAll", "1");
      else if (orphanOppsContext.destinationKeys?.length) {
        params.set("oppsKeys", orphanOppsContext.destinationKeys.slice(0, 15).join(","));
      }
    }
  } else if (modal === "opportunities" && orphanOppsContext) {
    params.set("modal", "opportunities");
    if (orphanOppsContext.allOrphans) params.set("oppsAll", "1");
    else if (orphanOppsContext.destinationKeys?.length) {
      params.set("oppsKeys", orphanOppsContext.destinationKeys.slice(0, 15).join(","));
    }
  } else if (modal === "linkDetails" && linkDetailsModal?.key) {
    params.set("modal", "linkDetails");
    params.set("detailsKey", linkDetailsModal.key);
    params.set("detailsTab", linkDetailsModal.activeTab === "outgoing" ? "outgoing" : "incoming");
  } else if (modal === "import") {
    params.set("modal", "import");
  }

  const query = params.toString();
  return query ? `?${query}` : "";
}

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
    blue: { background: "#dbeafe", color: "#1d4ed8" },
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
            <a href={selectedDestination.canonicalUrl} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", textDecoration: "underline" }}>
              <code>{selectedDestination.canonicalUrl}</code>
            </a>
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
  const [hydrated, setHydrated] = useState(false);
  const [tab, setTab] = useState("overview");
  const [dashboard, setDashboard] = useState(null);
  const [dashboardError, setDashboardError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [activeScan, setActiveScan] = useState(null);
  const autoStartedScans = useRef(new Set());
  const runScanRef = useRef(null);

  const [pageRows, setPageRows] = useState([]);
  const [pagePagination, setPagePagination] = useState(null);
  const [pageSearch, setPageSearch] = useState("");
  const [committedPageSearch, setCommittedPageSearch] = useState("");
  const [pageStatus, setPageStatus] = useState("published");
  const [pageLinkHealth, setPageLinkHealth] = useState("all");
  const [pageTypeFilter, setPageTypeFilter] = useState("all");
  const [pageCategoryFilter, setPageCategoryFilter] = useState("all");
  const pageCategoryFilterRef = useRef(pageCategoryFilter);
  pageCategoryFilterRef.current = pageCategoryFilter;
  const [pageCategories, setPageCategories] = useState([]);
  const [pageSort, setPageSort] = useState("priority");
  const [pageNumber, setPageNumber] = useState(1);
  const [selectedPages, setSelectedPages] = useState([]);
  const [selectedPageMeta, setSelectedPageMeta] = useState({});
  const [pageOrphanStats, setPageOrphanStats] = useState(null);
  const [pageThresholds, setPageThresholds] = useState({ lowIncomingMax: 2, moderateIncomingMax: 5 });
  const [pageScanCoverage, setPageScanCoverage] = useState(null);
  const [linkDetailsModal, setLinkDetailsModal] = useState(null);
  const [orphanOppsProgress, setOrphanOppsProgress] = useState(null);
  const [orphanOppsContext, setOrphanOppsContext] = useState(null);
  const [orphanOppsModal, setOrphanOppsModal] = useState(null);
  const [crawlProgress, setCrawlProgress] = useState(null);
  const [exportBusy, setExportBusy] = useState(false);

  const [suggestions, setSuggestions] = useState([]);
  const [suggestionPagination, setSuggestionPagination] = useState(null);
  const [suggestionSummary, setSuggestionSummary] = useState(null);
  const [suggestionActionableIds, setSuggestionActionableIds] = useState({ validIds: [], invalidIds: [] });
  const [suggestionFilterOptions, setSuggestionFilterOptions] = useState(null);
  const [suggestionStatus, setSuggestionStatus] = useState("all_pending");
  const [suggestionSearch, setSuggestionSearch] = useState("");
  const [committedSuggestionSearch, setCommittedSuggestionSearch] = useState("");
  const [suggestionMinScore, setSuggestionMinScore] = useState("all");
  const [suggestionSourceId, setSuggestionSourceId] = useState("all");
  const [suggestionDestId, setSuggestionDestId] = useState("all");
  const [suggestionTopic, setSuggestionTopic] = useState("all");
  const [suggestionIntent, setSuggestionIntent] = useState("all");
  const [suggestionMatchType, setSuggestionMatchType] = useState("all");
  const [suggestionPage, setSuggestionPage] = useState(1);
  const [revalidateProgress, setRevalidateProgress] = useState(null);
  const [revalidateSummary, setRevalidateSummary] = useState(null);
  const [appliedAuditReport, setAppliedAuditReport] = useState(null);
  const [selectedSuggestions, setSelectedSuggestions] = useState([]);
  const [previewedSuggestions, setPreviewedSuggestions] = useState([]);
  const [preview, setPreview] = useState(null);
  const [editingSuggestion, setEditingSuggestion] = useState(null);
  const [editPreview, setEditPreview] = useState(null);
  const [editPreviewLoading, setEditPreviewLoading] = useState(false);
  const [alternativesModal, setAlternativesModal] = useState(null);
  const [alternativesProgress, setAlternativesProgress] = useState(null);
  const [copiedSnippetId, setCopiedSnippetId] = useState("");
  const [orphanCoverageReport, setOrphanCoverageReport] = useState(null);
  const [orphanCoverageFilter, setOrphanCoverageFilter] = useState("all");
  const [orphanCoverageLoading, setOrphanCoverageLoading] = useState(false);
  const revalidatingRef = useRef(false);
  const findingAlternativesRef = useRef(false);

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
  const [settingsForm, setSettingsForm] = useState({
    maxLinksPerPage: 5,
    relevanceThreshold: 0.8,
    batchSize: 10,
    lowIncomingMax: 2,
    moderateIncomingMax: 5,
    highConfidenceMin: 90,
    reviewMin: 80,
    wPrimaryTopic: 35,
    wParagraphContext: 25,
    wIntentCompatibility: 20,
    wSourceRelationship: 10,
    wTitleSlugRelevance: 10,
    capacityMode: "fixed",
    excludeNonContextualFromLimit: true,
    adaptiveTiers: DEFAULT_ADAPTIVE_TIERS_UI,
    perPageOverridesText: "",
  });
  const [dryRunReport, setDryRunReport] = useState(null);
  const [dryRunLoading, setDryRunLoading] = useState(false);
  const [kwGenModalOpen, setKwGenModalOpen] = useState(false);
  const [kwGenScope, setKwGenScope] = useState("missing_all");
  const [kwGenCategoryIds, setKwGenCategoryIds] = useState([]);
  const [kwGenCategoryLabel, setKwGenCategoryLabel] = useState("");
  const [kwGenLoading, setKwGenLoading] = useState(false);
  const [kwGenCommitBusy, setKwGenCommitBusy] = useState(false);
  const [kwGenPreview, setKwGenPreview] = useState(null);
  const [kwGenFilter, setKwGenFilter] = useState("all");
  const [kwGenSearch, setKwGenSearch] = useState("");
  const [kwGenAllowConflicts, setKwGenAllowConflicts] = useState(false);
  const [kwGenRevalidating, setKwGenRevalidating] = useState(false);
  const [kwGenShowExcluded, setKwGenShowExcluded] = useState(false);
  const [kwGenCategories, setKwGenCategories] = useState([]);

  const orphanOppsScrollRef = useRef(null);
  const previewModalScrollRef = useRef(null);
  const linkDetailsScrollRef = useRef(null);
  const importModalScrollRef = useRef(null);
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const selectedSuggestionsRef = useRef(selectedSuggestions);
  selectedSuggestionsRef.current = selectedSuggestions;
  const orphanOppsModalRef = useRef(orphanOppsModal);
  orphanOppsModalRef.current = orphanOppsModal;
  const previewRef = useRef(preview);
  previewRef.current = preview;
  const linkDetailsModalRef = useRef(linkDetailsModal);
  linkDetailsModalRef.current = linkDetailsModal;
  const tabScrollPositionsRef = useRef({});
  const modalScrollPositionsRef = useRef({ orphanOpps: 0, preview: 0, linkDetails: 0, import: 0 });
  const pendingRestoreRef = useRef({
    tabScroll: null,
    orphanOppsScroll: null,
    previewScroll: null,
    linkDetailsScroll: null,
    importScroll: null,
  });
  const isApplyingPopStateRef = useRef(false);
  const pushNextHistoryRef = useRef(false);
  const loadedTabsRef = useRef(new Set());
  const modalPersistTimerRef = useRef(null);

  const handleModalScroll = useCallback((key, top) => {
    modalScrollPositionsRef.current[key] = top;
    if (typeof window === "undefined") return;
    if (modalPersistTimerRef.current) window.clearTimeout(modalPersistTimerRef.current);
    modalPersistTimerRef.current = window.setTimeout(() => {
      if (buildSessionSnapshotRef.current) {
        writeSessionUiState(buildSessionSnapshotRef.current());
      }
    }, 150);
  }, []);

  const scheduleModalScrollRestore = useCallback((key, ref, fallbackTop = null) => {
    const targetTop = fallbackTop ?? pendingRestoreRef.current[key];
    if (targetTop === null || targetTop === undefined) return;
    pendingRestoreRef.current[key] = null;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (ref.current) {
          ref.current.scrollTop = Math.max(0, Number(targetTop) || 0);
        }
      });
    });
  }, []);

  const scheduleTabScrollRestore = useCallback((explicitTop = null) => {
    const targetTop = explicitTop ?? pendingRestoreRef.current.tabScroll;
    if (targetTop === null || targetTop === undefined) return;
    pendingRestoreRef.current.tabScroll = null;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        setPageScrollTop(targetTop);
      });
    });
  }, []);

  const loadDashboard = useCallback(async () => {
    try {
      const data = await request(`${API}/dashboard`);
      setDashboard(data);
      setDashboardError("");
      setSettingsForm({
        maxLinksPerPage: data.settings.maxLinksPerPage,
        relevanceThreshold: Math.max(0.8, Number(data.settings.relevanceThreshold ?? 0.8)),
        batchSize: data.settings.batchSize,
        lowIncomingMax: data.orphanThresholds?.lowIncomingMax ?? 2,
        moderateIncomingMax: data.orphanThresholds?.moderateIncomingMax ?? 5,
        highConfidenceMin: data.scoringConfig?.highConfidenceMin ?? 90,
        reviewMin: data.scoringConfig?.reviewMin ?? 80,
        wPrimaryTopic: data.scoringConfig?.weights?.primaryTopic ?? 35,
        wParagraphContext: data.scoringConfig?.weights?.paragraphContext ?? 25,
        wIntentCompatibility: data.scoringConfig?.weights?.intentCompatibility ?? 20,
        wSourceRelationship: data.scoringConfig?.weights?.sourceRelationship ?? 10,
        wTitleSlugRelevance: data.scoringConfig?.weights?.titleSlugRelevance ?? 10,
        capacityMode: data.capacityPolicy?.mode === "adaptive" ? "adaptive" : "fixed",
        excludeNonContextualFromLimit: data.capacityPolicy?.excludeNonContextualFromLimit !== false,
        adaptiveTiers: Array.isArray(data.capacityPolicy?.tiers) && data.capacityPolicy.tiers.length
          ? data.capacityPolicy.tiers
          : DEFAULT_ADAPTIVE_TIERS_UI,
        perPageOverridesText: serializeOverridesToText(data.capacityPolicy?.perPageOverrides || {}),
      });
      if (pageCategoryFilterRef.current === "all") {
        if (data.orphanStats) setPageOrphanStats(data.orphanStats);
        if (data.scanCoverage) setPageScanCoverage(data.scanCoverage);
      }
      if (data.orphanThresholds) setPageThresholds(data.orphanThresholds);
      setActiveScan((current) => current ||
        data.scans?.find((scan) => scan.status === "running") ||
        data.scans?.find((scan) => scan.status === "queued") ||
        null
      );
      return data;
    } catch (err) {
      setDashboardError(err?.message || "Failed to load dashboard statistics.");
      throw err;
    }
  }, []);

  const loadPages = useCallback(async () => {
    const params = new URLSearchParams({
      q: committedPageSearch,
      status: pageStatus,
      linkHealth: pageLinkHealth,
      pageType: pageTypeFilter,
      categoryId: pageCategoryFilter,
      sort: pageSort,
      page: String(pageNumber),
      pageSize: "20",
    });
    const data = await request(`${API}/pages?${params}`);
    setPageRows(data.rows);
    setPagePagination(data.pagination);
    if (data.stats) setPageOrphanStats(data.stats);
    if (data.thresholds) setPageThresholds(data.thresholds);
    if (data.scanCoverage) setPageScanCoverage(data.scanCoverage);
    if (Array.isArray(data.categories)) setPageCategories(data.categories);
    loadedTabsRef.current.add("pages");
    if (tabRef.current === "pages") scheduleTabScrollRestore();
  }, [committedPageSearch, pageStatus, pageLinkHealth, pageTypeFilter, pageCategoryFilter, pageSort, pageNumber, scheduleTabScrollRestore]);

  const loadSuggestions = useCallback(async () => {
    const params = new URLSearchParams({
      q: committedSuggestionSearch,
      status: suggestionStatus,
      page: String(suggestionPage),
      pageSize: "20",
    });
    if (suggestionMinScore !== "all") params.set("minScore", suggestionMinScore);
    if (suggestionSourceId !== "all") params.set("sourcePageId", suggestionSourceId);
    if (suggestionDestId !== "all") params.set("destinationId", suggestionDestId);
    if (suggestionTopic !== "all") params.set("topic", suggestionTopic);
    if (suggestionIntent !== "all") params.set("intent", suggestionIntent);
    if (suggestionMatchType !== "all") params.set("matchType", suggestionMatchType);
    if (selectedSuggestionsRef.current.length > 0) {
      params.set("checkIds", selectedSuggestionsRef.current.slice(0, 200).join(","));
    }
    const data = await request(`${API}/suggestions?${params}`);
    setSuggestions(data.rows);
    setSuggestionPagination(data.pagination);
    if (data.summary) setSuggestionSummary(data.summary);
    if (data.actionableIds) setSuggestionActionableIds(data.actionableIds);
    if (data.filterOptions) setSuggestionFilterOptions(data.filterOptions);
    if (Array.isArray(data.validSelectedIds) && ["valid", "high_confidence", "recommended"].includes(suggestionStatus)) {
      const validSet = new Set(data.validSelectedIds);
      setSelectedSuggestions((curr) => {
        const next = curr.filter((id) => validSet.has(id));
        return next.length === curr.length ? curr : next;
      });
    } else if (!["all_pending", "valid", "high_confidence", "recommended", "needs_review", "invalid", "not_validated", "pending"].includes(suggestionStatus)) {
      setSelectedSuggestions([]);
    }
    loadedTabsRef.current.add("opportunities");
    if (tabRef.current === "opportunities") scheduleTabScrollRestore();
  }, [
    committedSuggestionSearch,
    suggestionStatus,
    suggestionMinScore,
    suggestionSourceId,
    suggestionDestId,
    suggestionTopic,
    suggestionIntent,
    suggestionMatchType,
    suggestionPage,
    scheduleTabScrollRestore,
  ]);

  const loadRules = useCallback(async () => {
    const data = await request(`${API}/rules`);
    setRules(data.rules || []);
    loadedTabsRef.current.add("mappings");
    if (tabRef.current === "mappings") scheduleTabScrollRestore();
  }, [scheduleTabScrollRestore]);

  const loadIssues = useCallback(async () => {
    const data = await request(`${API}/issues?page=${issuePage}&pageSize=20`);
    setIssues(data.rows);
    setIssuePagination(data.pagination);
    loadedTabsRef.current.add("issues");
    if (tabRef.current === "issues") scheduleTabScrollRestore();
  }, [issuePage, scheduleTabScrollRestore]);

  const loadAudit = useCallback(async () => {
    setAudit(await request(`${API}/audit`));
    loadedTabsRef.current.add("history");
    if (tabRef.current === "history") scheduleTabScrollRestore();
  }, [scheduleTabScrollRestore]);

  const notify = useCallback((text, isError = false) => {
    setMessage(isError ? "" : text);
    setError(isError ? text : "");
    window.setTimeout(() => {
      setMessage((value) => value === text ? "" : value);
      setError((value) => value === text ? "" : value);
    }, 5000);
  }, []);

  const restoreOrphanOppsModal = useCallback(async (context, { pushHistory = false, scrollTop = null } = {}) => {
    if (!context || (!context.allOrphans && !context.destinationKeys?.length)) return;
    if (pushHistory) pushNextHistoryRef.current = true;
    const title = context.title || (context.allOrphans ? "Opportunities for All Orphan Pages" : "Incoming Link Opportunities");
    setOrphanOppsContext({
      title,
      allOrphans: Boolean(context.allOrphans),
      destinationKeys: Array.isArray(context.destinationKeys) ? context.destinationKeys : [],
    });
    setOrphanOppsModal({
      loading: true,
      restored: true,
      title,
      totalCreated: 0,
      destinationSummaries: [],
      suggestions: [],
      blogMatches: [],
    });
    if (scrollTop !== null && scrollTop !== undefined) {
      pendingRestoreRef.current.orphanOppsScroll = scrollTop;
    }
    try {
      const params = new URLSearchParams();
      if (context.allOrphans) {
        params.set("allOrphans", "1");
      } else {
        params.set("destinationKeys", context.destinationKeys.join(","));
      }
      const data = await request(`${API}/orphans/opportunities?${params}`);
      setOrphanOppsModal({
        loading: false,
        restored: true,
        title,
        totalCreated: 0,
        destinationSummaries: data.destinationSummaries || [],
        suggestions: data.suggestions || [],
        blogMatches: data.blogMatches || [],
      });
      scheduleModalScrollRestore("orphanOppsScroll", orphanOppsScrollRef, scrollTop);
    } catch (reason) {
      setOrphanOppsModal(null);
      setOrphanOppsContext(null);
      notify(reason.message || "Failed to restore incoming link opportunities.", true);
    }
  }, [notify, scheduleModalScrollRestore]);

  const openPreview = useCallback(async (id, { pushHistory = true, restoreScrollTop = null } = {}) => {
    if (pushHistory) pushNextHistoryRef.current = true;
    if (restoreScrollTop !== null && restoreScrollTop !== undefined) {
      pendingRestoreRef.current.previewScroll = restoreScrollTop;
    } else {
      modalScrollPositionsRef.current.preview = 0;
    }
    try {
      const data = await request(`${API}/suggestions/${id}`);
      const isActionable = ["pending", "needs_review"].includes(data?.suggestion?.status);
      setPreview(data);
      setPreviewedSuggestions((current) =>
        isActionable && data.preview?.valid
          ? (current.includes(id) ? current : [...current, id])
          : current.filter((itemId) => itemId !== id)
      );
      if (!isActionable) {
        setSelectedSuggestions((current) => current.filter((itemId) => itemId !== id));
        setOrphanOppsModal((prev) =>
          prev
            ? { ...prev, suggestions: (prev.suggestions || []).filter((item) => item.id !== id) }
            : null
        );
      }
      scheduleModalScrollRestore("previewScroll", previewModalScrollRef, restoreScrollTop);
    } catch (reason) {
      notify(reason.message, true);
    }
  }, [notify, scheduleModalScrollRestore]);

  const openPageLinkDetails = useCallback(async (row, initialTab = "incoming", { pushHistory = true, restoreScrollTop = null } = {}) => {
    if (!row?.key) return;
    if (pushHistory) pushNextHistoryRef.current = true;
    const safeTab = initialTab === "outgoing" ? "outgoing" : "incoming";
    if (restoreScrollTop !== null && restoreScrollTop !== undefined) {
      pendingRestoreRef.current.linkDetailsScroll = restoreScrollTop;
    } else {
      modalScrollPositionsRef.current.linkDetails = 0;
    }
    setLinkDetailsModal({
      loading: true,
      data: null,
      key: row.key,
      activeTab: safeTab,
      title: row.title || row.path || row.key,
      path: row.path || "",
    });
    try {
      const data = await request(`${API}/pages/${encodeURIComponent(row.key)}/links`);
      setLinkDetailsModal({
        loading: false,
        data,
        key: row.key,
        activeTab: safeTab,
        title: data?.page?.title || row.title || row.path || row.key,
        path: data?.page?.path || row.path || "",
      });
      scheduleModalScrollRestore("linkDetailsScroll", linkDetailsScrollRef, restoreScrollTop);
    } catch (reason) {
      setLinkDetailsModal(null);
      notify(reason.message, true);
    }
  }, [notify, scheduleModalScrollRestore]);

  const selectTab = useCallback((nextTab, { push = true } = {}) => {
    if (!VALID_TAB_IDS.has(nextTab)) return;
    const currentTab = tabRef.current;
    if (currentTab === nextTab) return;
    tabScrollPositionsRef.current[currentTab] = getPageScrollTop();
    pendingRestoreRef.current.tabScroll = tabScrollPositionsRef.current[nextTab] ?? 0;
    if (push) pushNextHistoryRef.current = true;
    setTab(nextTab);
  }, []);

  const closePreviewModal = useCallback((push = true) => {
    if (push) pushNextHistoryRef.current = true;
    setPreview(null);
    if (orphanOppsModalRef.current) {
      scheduleModalScrollRestore("orphanOppsScroll", orphanOppsScrollRef, modalScrollPositionsRef.current.orphanOpps);
    }
  }, [scheduleModalScrollRestore]);

  const closeOrphanOppsModal = useCallback((push = true) => {
    if (busy) return;
    if (push) pushNextHistoryRef.current = true;
    setOrphanOppsModal(null);
    setOrphanOppsContext(null);
    modalScrollPositionsRef.current.orphanOpps = 0;
  }, [busy]);

  const closeLinkDetailsModal = useCallback((push = true) => {
    if (push) pushNextHistoryRef.current = true;
    setLinkDetailsModal(null);
    modalScrollPositionsRef.current.linkDetails = 0;
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      setCommittedPageSearch((prev) => (prev === pageSearch ? prev : pageSearch));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [hydrated, pageSearch]);

  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      setCommittedSuggestionSearch((prev) => (prev === suggestionSearch ? prev : suggestionSearch));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [hydrated, suggestionSearch]);

  useEffect(() => {
    loadDashboard().catch((reason) => setError(reason.message));
  }, [loadDashboard]);

  // One-time client hydration from URL search params + sessionStorage (SSR-safe)
  useEffect(() => {
    const urlState = parseUrlUiState(window.location.search);
    const saved = readSessionUiState();
    const navType = getBrowserNavigationType();
    const shouldRestore = urlState.hasUrlParams || navType === "reload" || navType === "back_forward";

    if (shouldRestore) {
      const savedScroll = saved?.scroll || {};
      if (savedScroll.windowScrollByTab && typeof savedScroll.windowScrollByTab === "object") {
        tabScrollPositionsRef.current = { ...savedScroll.windowScrollByTab };
      }
      modalScrollPositionsRef.current = {
        orphanOpps: Number(savedScroll.orphanOppsScrollTop || 0),
        preview: Number(savedScroll.previewModalScrollTop || 0),
        linkDetails: Number(savedScroll.linkDetailsScrollTop || 0),
        import: Number(savedScroll.importModalScrollTop || 0),
      };

      const nextTab = urlState.tab || (urlState.hasUrlParams ? "overview" : (VALID_TAB_IDS.has(saved?.tab) ? saved.tab : "overview"));
      setTab(nextTab);

      const pf = { ...DEFAULT_PAGE_FILTERS, ...(saved?.pagesFilters || {}), ...urlState.pages };
      setPageSearch(pf.search);
      setCommittedPageSearch(pf.search);
      setPageStatus(pf.status);
      setPageLinkHealth(pf.linkHealth);
      setPageTypeFilter(pf.pageType);
      setPageCategoryFilter(pf.categoryId || DEFAULT_PAGE_FILTERS.categoryId);
      setPageSort(pf.sort);
      setPageNumber(pf.pageNumber);
      if (Array.isArray(saved?.selectedPages)) setSelectedPages(saved.selectedPages);
      if (saved?.selectedPageMeta && typeof saved.selectedPageMeta === "object") setSelectedPageMeta(saved.selectedPageMeta);

      const of = { ...DEFAULT_OPPORTUNITY_FILTERS, ...(saved?.opportunitiesFilters || {}), ...urlState.opportunities };
      setSuggestionSearch(of.search);
      setCommittedSuggestionSearch(of.search);
      setSuggestionStatus(of.status);
      setSuggestionPage(of.page);
      if (Array.isArray(saved?.selectedSuggestions)) setSelectedSuggestions(saved.selectedSuggestions);
      if (Array.isArray(saved?.previewedSuggestions)) setPreviewedSuggestions(saved.previewedSuggestions);

      const nextIssuePage = urlState.issuesPage ?? saved?.issuesPage ?? 1;
      setIssuePage(nextIssuePage);

      if (saved?.ruleForm && typeof saved.ruleForm === "object") {
        setRuleForm({
          keyword: String(saved.ruleForm.keyword || ""),
          anchorVariations: String(saved.ruleForm.anchorVariations || ""),
          category: String(saved.ruleForm.category || "service"),
        });
      }
      if (saved?.selectedDestination && typeof saved.selectedDestination === "object") {
        setSelectedDestination(saved.selectedDestination);
      }

      if (nextTab === "opportunities") {
        const draftEdit = saved?.editingSuggestion;
        const targetEditId = urlState.editId || draftEdit?.id || null;
        if (targetEditId) {
          request(`${API}/suggestions/${targetEditId}`)
            .then((data) => {
              if (["pending", "needs_review", "invalid", "stale"].includes(data?.suggestion?.status)) {
                if (draftEdit && draftEdit.id === targetEditId) {
                  setEditingSuggestion(draftEdit);
                } else {
                  const destObj = data.suggestion.destination || (data.suggestion.targetPage ? {
                    id: data.suggestion.destinationId || null,
                    title: data.suggestion.targetPage.h1Title,
                    canonicalUrl: data.suggestion.targetPage.canonicalUrl,
                    path: `/${data.suggestion.targetPage.slug}`,
                    category: "seo_page",
                    sourceType: "db_seo_page",
                    isEligible: data.suggestion.targetPage.status === "published" && !data.suggestion.targetPage.noindex,
                  } : null);
                  setEditingSuggestion({
                    id: data.suggestion.id,
                    matchedPhrase: data.suggestion.matchedPhrase,
                    anchorText: data.suggestion.anchorText,
                    destinationId: data.suggestion.destinationId || null,
                    destinationUrl: destObj?.canonicalUrl || "",
                    selectedDestination: destObj,
                  });
                }
              } else {
                setEditingSuggestion(null);
              }
            })
            .catch(() => setEditingSuggestion(null));
        }
      }

      const targetTabScroll =
        savedScroll.windowScrollByTab?.[nextTab] ??
        (saved?.tab === nextTab ? savedScroll.windowScrollY : null);
      if (targetTabScroll !== null && targetTabScroll !== undefined) {
        pendingRestoreRef.current.tabScroll = Number(targetTabScroll) || 0;
        if (nextTab === "overview" || nextTab === "settings") {
          scheduleTabScrollRestore(pendingRestoreRef.current.tabScroll);
        }
      }

      const modalToRestore = urlState.modal || (!urlState.hasUrlParams ? saved?.activeModal : null);
      const savedOpps = saved?.modals?.orphanOpps;
      const shouldRestoreOpps =
        (modalToRestore === "opportunities" || modalToRestore === "preview") &&
        (urlState.oppsAll || urlState.oppsKeys.length > 0 || savedOpps?.open);

      if (shouldRestoreOpps) {
        const oppsCtx = {
          allOrphans: urlState.hasUrlParams ? urlState.oppsAll : Boolean(savedOpps?.allOrphans),
          destinationKeys: urlState.oppsKeys.length ? urlState.oppsKeys : (savedOpps?.destinationKeys || []),
          title: savedOpps?.title || undefined,
        };
        restoreOrphanOppsModal(oppsCtx, {
          pushHistory: false,
          scrollTop: Number(savedScroll.orphanOppsScrollTop || 0),
        });
      }

      if (modalToRestore === "preview") {
        const targetPreviewId = urlState.suggestionId || saved?.modals?.preview?.suggestionId;
        if (targetPreviewId) {
          openPreview(targetPreviewId, {
            pushHistory: false,
            restoreScrollTop: Number(savedScroll.previewModalScrollTop || 0),
          });
        }
      } else if (modalToRestore === "linkDetails") {
        const savedDetails = saved?.modals?.linkDetails;
        const targetKey = urlState.detailsKey || savedDetails?.key;
        const targetDetailsTab = urlState.detailsKey ? urlState.detailsTab : (savedDetails?.activeTab || "incoming");
        if (targetKey) {
          openPageLinkDetails(
            { key: targetKey, title: savedDetails?.title || targetKey, path: savedDetails?.path || "" },
            targetDetailsTab,
            { pushHistory: false, restoreScrollTop: Number(savedScroll.linkDetailsScrollTop || 0) }
          );
        }
      } else if (modalToRestore === "import") {
        if (saved?.modals?.import) {
          setImportAllowLiveLookup(saved.modals.import.allowLiveLookup ?? true);
          setImportAllowConflicts(saved.modals.import.allowConflicts ?? false);
        }
        setImportModalOpen(true);
        scheduleModalScrollRestore("importScroll", importModalScrollRef, Number(savedScroll.importModalScrollTop || 0));
      }

      isApplyingPopStateRef.current = true;
    }

    setHydrated(true);
  }, [openPageLinkDetails, openPreview, restoreOrphanOppsModal, scheduleModalScrollRestore, scheduleTabScrollRestore]);

  useEffect(() => {
    if (!hydrated) return;
    if (tab === "pages") loadPages().catch((reason) => setError(reason.message));
  }, [hydrated, tab, loadPages]);
  useEffect(() => {
    if (!hydrated) return;
    if (tab === "opportunities") loadSuggestions().catch((reason) => setError(reason.message));
  }, [hydrated, tab, loadSuggestions]);
  useEffect(() => {
    if (!hydrated) return;
    if (tab === "mappings") loadRules().catch((reason) => setError(reason.message));
  }, [hydrated, tab, loadRules]);
  useEffect(() => {
    if (!hydrated) return;
    if (tab === "issues") loadIssues().catch((reason) => setError(reason.message));
  }, [hydrated, tab, loadIssues]);
  useEffect(() => {
    if (!hydrated) return;
    if (tab === "history") loadAudit().catch((reason) => setError(reason.message));
  }, [hydrated, tab, loadAudit]);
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

  // Build snapshot & flush to sessionStorage cleanly
  const buildSessionSnapshot = useCallback(() => {
    const currentTop = getPageScrollTop();
    tabScrollPositionsRef.current[tab] = currentTop;
    const activeModal = preview
      ? "preview"
      : importModalOpen
      ? "import"
      : linkDetailsModal
      ? "linkDetails"
      : orphanOppsModal
      ? "opportunities"
      : null;

    return {
      version: 1,
      savedAt: Date.now(),
      tab,
      activeModal,
      pagesFilters: {
        search: pageSearch,
        status: pageStatus,
        linkHealth: pageLinkHealth,
        pageType: pageTypeFilter,
        categoryId: pageCategoryFilter,
        sort: pageSort,
        pageNumber,
      },
      selectedPages,
      selectedPageMeta,
      opportunitiesFilters: {
        search: suggestionSearch,
        status: suggestionStatus,
        page: suggestionPage,
      },
      selectedSuggestions,
      previewedSuggestions,
      editingSuggestion: editingSuggestion || null,
      issuesPage: issuePage,
      ruleForm,
      selectedDestination: selectedDestination || null,
      modals: {
        orphanOpps: orphanOppsModal && orphanOppsContext
          ? {
              open: true,
              title: orphanOppsContext.title || orphanOppsModal.title,
              allOrphans: Boolean(orphanOppsContext.allOrphans),
              destinationKeys: orphanOppsContext.destinationKeys || [],
            }
          : { open: false },
        preview: preview?.suggestion?.id
          ? { open: true, suggestionId: preview.suggestion.id }
          : { open: false, suggestionId: null },
        linkDetails: linkDetailsModal?.key
          ? {
              open: true,
              key: linkDetailsModal.key,
              title: linkDetailsModal.title,
              path: linkDetailsModal.path,
              activeTab: linkDetailsModal.activeTab,
            }
          : { open: false },
        import: {
          open: importModalOpen,
          allowLiveLookup: importAllowLiveLookup,
          allowConflicts: importAllowConflicts,
        },
      },
      scroll: {
        windowScrollY: currentTop,
        windowScrollByTab: { ...tabScrollPositionsRef.current },
        orphanOppsScrollTop: orphanOppsScrollRef.current?.scrollTop ?? modalScrollPositionsRef.current.orphanOpps ?? 0,
        previewModalScrollTop: previewModalScrollRef.current?.scrollTop ?? modalScrollPositionsRef.current.preview ?? 0,
        linkDetailsScrollTop: linkDetailsScrollRef.current?.scrollTop ?? modalScrollPositionsRef.current.linkDetails ?? 0,
        importModalScrollTop: importModalScrollRef.current?.scrollTop ?? modalScrollPositionsRef.current.import ?? 0,
      },
    };
  }, [
    tab,
    preview,
    importModalOpen,
    linkDetailsModal,
    orphanOppsModal,
    orphanOppsContext,
    pageSearch,
    pageStatus,
    pageLinkHealth,
    pageTypeFilter,
    pageCategoryFilter,
    pageSort,
    pageNumber,
    selectedPages,
    selectedPageMeta,
    suggestionSearch,
    suggestionStatus,
    suggestionPage,
    selectedSuggestions,
    previewedSuggestions,
    editingSuggestion,
    issuePage,
    ruleForm,
    selectedDestination,
    importAllowLiveLookup,
    importAllowConflicts,
  ]);

  const buildSessionSnapshotRef = useRef(buildSessionSnapshot);
  buildSessionSnapshotRef.current = buildSessionSnapshot;

  // Sync URL query params + sessionStorage on state changes (no Next.js RSC reloads)
  useEffect(() => {
    if (!hydrated) return;
    writeSessionUiState(buildSessionSnapshot());

    const activeModal = preview
      ? "preview"
      : importModalOpen
      ? "import"
      : linkDetailsModal
      ? "linkDetails"
      : orphanOppsModal
      ? "opportunities"
      : null;

    const nextSearch = buildUrlSearchFromUiState({
      tab,
      modal: activeModal,
      suggestionId: preview?.suggestion?.id || null,
      editId: editingSuggestion?.id || null,
      orphanOppsContext,
      linkDetailsModal,
      pageSearch: committedPageSearch,
      pageStatus,
      pageLinkHealth,
      pageTypeFilter,
      pageCategoryFilter,
      pageSort,
      pageNumber,
      suggestionSearch: committedSuggestionSearch,
      suggestionStatus,
      suggestionPage,
      issuePage,
    });

    const targetUrl = `${window.location.pathname}${nextSearch}`;
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (isApplyingPopStateRef.current) {
      isApplyingPopStateRef.current = false;
      pushNextHistoryRef.current = false;
      return;
    }
    if (targetUrl !== currentUrl) {
      if (pushNextHistoryRef.current) {
        window.history.pushState({ oehInternalLinks: true }, "", targetUrl);
      } else {
        window.history.replaceState({ oehInternalLinks: true }, "", targetUrl);
      }
    }
    pushNextHistoryRef.current = false;
  }, [
    hydrated,
    buildSessionSnapshot,
    tab,
    preview,
    importModalOpen,
    linkDetailsModal,
    orphanOppsModal,
    orphanOppsContext,
    editingSuggestion?.id,
    committedPageSearch,
    pageStatus,
    pageLinkHealth,
    pageTypeFilter,
    pageCategoryFilter,
    pageSort,
    pageNumber,
    committedSuggestionSearch,
    suggestionStatus,
    suggestionPage,
    issuePage,
  ]);

  // Listen to browser Back / Forward (popstate) + scroll events + unload flush
  useEffect(() => {
    if (!hydrated) return;
    const container = getPageScrollContainer();
    let persistTimer = null;

    const schedulePersist = () => {
      tabScrollPositionsRef.current[tabRef.current] = getPageScrollTop();
      if (orphanOppsScrollRef.current) modalScrollPositionsRef.current.orphanOpps = orphanOppsScrollRef.current.scrollTop;
      if (previewModalScrollRef.current) modalScrollPositionsRef.current.preview = previewModalScrollRef.current.scrollTop;
      if (linkDetailsScrollRef.current) modalScrollPositionsRef.current.linkDetails = linkDetailsScrollRef.current.scrollTop;
      if (importModalScrollRef.current) modalScrollPositionsRef.current.import = importModalScrollRef.current.scrollTop;
      if (persistTimer) window.clearTimeout(persistTimer);
      persistTimer = window.setTimeout(() => {
        writeSessionUiState(buildSessionSnapshotRef.current());
      }, 160);
    };

    const flushPersist = () => {
      if (persistTimer) window.clearTimeout(persistTimer);
      tabScrollPositionsRef.current[tabRef.current] = getPageScrollTop();
      writeSessionUiState(buildSessionSnapshotRef.current());
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushPersist();
    };

    const handlePopState = () => {
      isApplyingPopStateRef.current = true;
      const urlState = parseUrlUiState(window.location.search);
      const saved = readSessionUiState();
      const targetTab = urlState.tab || "overview";

      tabScrollPositionsRef.current[tabRef.current] = getPageScrollTop();
      pendingRestoreRef.current.tabScroll =
        tabScrollPositionsRef.current[targetTab] ??
        saved?.scroll?.windowScrollByTab?.[targetTab] ??
        0;
      setTab(targetTab);

      if (targetTab === "pages") {
        const pf = { ...DEFAULT_PAGE_FILTERS, ...urlState.pages };
        setPageSearch(pf.search);
        setCommittedPageSearch(pf.search);
        setPageStatus(pf.status);
        setPageLinkHealth(pf.linkHealth);
        setPageTypeFilter(pf.pageType);
        setPageCategoryFilter(pf.categoryId || DEFAULT_PAGE_FILTERS.categoryId);
        setPageSort(pf.sort);
        setPageNumber(pf.pageNumber);
      } else if (targetTab === "opportunities") {
        const of = { ...DEFAULT_OPPORTUNITY_FILTERS, ...urlState.opportunities };
        setSuggestionSearch(of.search);
        setCommittedSuggestionSearch(of.search);
        setSuggestionStatus(of.status);
        setSuggestionPage(of.page);
        if (!urlState.editId) setEditingSuggestion(null);
      } else if (targetTab === "issues") {
        setIssuePage(urlState.issuesPage ?? 1);
      }

      const modal = urlState.modal;
      if (modal !== "preview") setPreview(null);
      if (modal !== "import") setImportModalOpen(false);
      if (modal !== "linkDetails") setLinkDetailsModal(null);
      if (modal !== "opportunities" && modal !== "preview") {
        setOrphanOppsModal(null);
        setOrphanOppsContext(null);
      }

      if ((modal === "opportunities" || modal === "preview") && (urlState.oppsAll || urlState.oppsKeys.length > 0)) {
        const currCtx = orphanOppsModalRef.current && saved?.modals?.orphanOpps;
        const alreadyLoadedSame =
          Boolean(orphanOppsModalRef.current && !orphanOppsModalRef.current.loading) &&
          Boolean(currCtx?.allOrphans) === urlState.oppsAll &&
          JSON.stringify(currCtx?.destinationKeys || []) === JSON.stringify(urlState.oppsKeys);
        if (!alreadyLoadedSame) {
          restoreOrphanOppsModal(
            {
              allOrphans: urlState.oppsAll,
              destinationKeys: urlState.oppsKeys,
              title: saved?.modals?.orphanOpps?.title,
            },
            { pushHistory: false, scrollTop: modalScrollPositionsRef.current.orphanOpps }
          );
        } else {
          scheduleModalScrollRestore("orphanOppsScroll", orphanOppsScrollRef, modalScrollPositionsRef.current.orphanOpps);
        }
      }

      if (modal === "preview" && urlState.suggestionId) {
        if (previewRef.current?.suggestion?.id !== urlState.suggestionId) {
          openPreview(urlState.suggestionId, {
            pushHistory: false,
            restoreScrollTop: modalScrollPositionsRef.current.preview,
          });
        }
      } else if (modal === "linkDetails" && urlState.detailsKey) {
        if (
          linkDetailsModalRef.current?.key !== urlState.detailsKey ||
          linkDetailsModalRef.current?.activeTab !== urlState.detailsTab
        ) {
          openPageLinkDetails(
            { key: urlState.detailsKey, title: urlState.detailsKey, path: "" },
            urlState.detailsTab,
            { pushHistory: false, restoreScrollTop: modalScrollPositionsRef.current.linkDetails }
          );
        }
      } else if (modal === "import") {
        setImportModalOpen(true);
      }

      if (loadedTabsRef.current.has(targetTab) || targetTab === "overview" || targetTab === "settings") {
        scheduleTabScrollRestore(pendingRestoreRef.current.tabScroll);
      }
    };

    container?.addEventListener("scroll", schedulePersist, { passive: true });
    window.addEventListener("scroll", schedulePersist, { passive: true });
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("pagehide", flushPersist);
    window.addEventListener("beforeunload", flushPersist);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      if (persistTimer) window.clearTimeout(persistTimer);
      container?.removeEventListener("scroll", schedulePersist);
      window.removeEventListener("scroll", schedulePersist);
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("pagehide", flushPersist);
      window.removeEventListener("beforeunload", flushPersist);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [hydrated, openPageLinkDetails, openPreview, restoreOrphanOppsModal, scheduleModalScrollRestore, scheduleTabScrollRestore]);

  async function reloadAffectedData() {
    const tasks = [loadDashboard()];
    if (tabRef.current === "opportunities") tasks.push(loadSuggestions());
    if (tabRef.current === "issues") tasks.push(loadIssues());
    if (tabRef.current === "history") tasks.push(loadAudit());
    await Promise.all(tasks);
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
      await Promise.all([
        reloadAffectedData(),
        tabRef.current === "pages" ? loadPages() : Promise.resolve(),
      ]);
    } catch (reason) {
      notify(reason.message || "Scan batch failed.", true);
      await loadDashboard().catch(() => {});
    } finally {
      setBusy(false);
      if (current.status !== "running") setActiveScan(null);
    }
  }
  runScanRef.current = runScan;

  const selectedSeoPageIds = useMemo(() => {
    const ids = [];
    for (const key of selectedPages) {
      const meta = selectedPageMeta[key] || pageRows.find((r) => r.key === key);
      if (meta?.seoPageId) ids.push(meta.seoPageId);
    }
    return [...new Set(ids)];
  }, [selectedPages, selectedPageMeta, pageRows]);

  async function startScan() {
    if (busy) return;
    if (selectedPages.length > 0 && selectedSeoPageIds.length === 0) {
      notify("None of the selected pages are editable DB SEO pages. Leave selection empty to scan all SEO pages or use Find Opportunities.", true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body = selectedSeoPageIds.length ? { pageIds: selectedSeoPageIds } : {};
      const scan = await request(`${API}/scans`, { method: "POST", body: JSON.stringify(body) });
      setActiveScan(scan);
      setSelectedPages([]);
      setSelectedPageMeta({});
      setMessage("Scan started.");
      await runScan(scan);
    } catch (reason) {
      setBusy(false);
      notify(reason.message, true);
    }
  }

  async function startCategoryScan() {
    if (busy) return;
    if (!pageCategoryFilter || pageCategoryFilter === "all") {
      notify("Select a specific medical category first before running a category scan.", true);
      return;
    }
    setBusy(true);
    setError("");
    const catLabel =
      pageCategories.find((c) => c.id === pageCategoryFilter)?.name ||
      (pageCategoryFilter === "uncategorized" ? "Uncategorized" : pageCategoryFilter);
    try {
      const scan = await request(`${API}/scans`, {
        method: "POST",
        body: JSON.stringify({ categoryId: pageCategoryFilter }),
      });
      setSelectedPages([]);
      setSelectedPageMeta({});
      if (scan?.mode === "category_directory_refresh") {
        if (scan.stats) setPageOrphanStats(scan.stats);
        if (scan.scanCoverage) setPageScanCoverage(scan.scanCoverage);
        await Promise.all([loadPages(), loadDashboard()]);
        setBusy(false);
        notify(
          `Category scan complete for ${scan.categoryName || catLabel}: ${scan.totalCategoryPages ?? 0} page(s) refreshed (0 editable DB SEO pages in this environment).`
        );
        return;
      }
      setActiveScan(scan);
      setMessage(`Scanning ${scan.categoryName || catLabel} pages (${scan.totalPages || 0} editable SEO)…`);
      await runScan(scan);
    } catch (reason) {
      setBusy(false);
      notify(reason.message || "Failed to start category scan.", true);
    }
  }

  async function runOrphanOpportunityDiscovery({ destinationKeys = [], allOrphans = false, title = "Incoming Link Opportunities" } = {}) {
    if (busy) return;
    setBusy(true);
    setError("");
    let offset = 0;
    let done = false;
    let totalCreated = 0;
    const allSummaries = [];
    const allSuggestions = [];
    const allBlogMatches = [];
    const seenSugIds = new Set();
    const seenBlogKeys = new Set();

    try {
      while (!done) {
        const batch = await request(`${API}/orphans/opportunities`, {
          method: "POST",
          body: JSON.stringify({
            destinationKeys,
            allOrphans,
            offset,
            batchSize: allOrphans || destinationKeys.length > 5 ? 5 : Math.max(1, destinationKeys.length),
            includeBlogs: true,
          }),
        });
        totalCreated += Number(batch.createdSuggestionsCount || 0);
        for (const s of batch.destinationSummaries || []) allSummaries.push(s);
        for (const sug of batch.suggestions || []) {
          if (!seenSugIds.has(sug.id)) {
            seenSugIds.add(sug.id);
            allSuggestions.push(sug);
          }
        }
        for (const bm of batch.blogMatches || []) {
          const bk = `${bm.postId}:${bm.destinationUrl}`;
          if (!seenBlogKeys.has(bk)) {
            seenBlogKeys.add(bk);
            allBlogMatches.push(bm);
          }
        }
        setOrphanOppsProgress({
          processed: batch.nextOffset,
          total: batch.totalTargets,
          created: totalCreated,
        });
        offset = batch.nextOffset;
        done = Boolean(batch.done);
      }

      pushNextHistoryRef.current = true;
      modalScrollPositionsRef.current.orphanOpps = 0;
      setOrphanOppsContext({
        title,
        allOrphans: Boolean(allOrphans),
        destinationKeys: Array.isArray(destinationKeys) ? destinationKeys : [],
      });
      setOrphanOppsModal({
        loading: false,
        title,
        totalCreated,
        destinationSummaries: allSummaries,
        suggestions: allSuggestions,
        blogMatches: allBlogMatches,
      });
      notify(
        totalCreated > 0
          ? `Discovered ${totalCreated} new incoming link opportunity suggestion(s).`
          : `Analyzed ${allSummaries.length} page(s): ${allSuggestions.length} pending suggestion(s), ${allBlogMatches.length} blog match(es).`
      );
      await Promise.all([
        loadDashboard(),
        loadPages(),
        ...(tabRef.current === "opportunities" ? [loadSuggestions()] : []),
      ]);
    } catch (reason) {
      notify(reason.message || "Failed to generate incoming link opportunities.", true);
    } finally {
      setOrphanOppsProgress(null);
      setBusy(false);
    }
  }

  async function runPublicHtmlCrawl(forceRecrawl = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    let offset = 0;
    let done = false;
    let lastBatch = null;

    try {
      while (!done) {
        const batch = await request(`${API}/crawl`, {
          method: "POST",
          body: JSON.stringify({
            offset,
            batchSize: 15,
            forceRecrawl,
          }),
        });
        lastBatch = batch;
        setCrawlProgress({
          processed: batch.nextOffset,
          total: batch.totalTargets,
          succeeded: batch.successfulPages ?? 0,
          failed: batch.failedPages ?? 0,
          skipped: batch.skippedPages ?? 0,
          coveragePercent: batch.scanCoverage?.coveragePercent ?? 0,
        });
        offset = batch.nextOffset;
        done = Boolean(batch.done);
      }

      const cov = lastBatch?.scanCoverage?.coveragePercent ?? 0;
      notify(
        `Public HTML crawl complete (${cov}% sitewide coverage): ${lastBatch?.successfulPages ?? 0} succeeded, ${lastBatch?.failedPages ?? 0} failed, ${lastBatch?.skippedPages ?? 0} skipped.`
      );
      await Promise.all([loadDashboard(), loadPages()]);
    } catch (reason) {
      notify(reason.message || "Public HTML crawl failed.", true);
    } finally {
      setCrawlProgress(null);
      setBusy(false);
    }
  }

  async function exportOrphanPages() {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      const params = new URLSearchParams({
        q: pageSearch,
        status: pageStatus,
        linkHealth: pageLinkHealth === "all" ? "orphan" : pageLinkHealth,
        pageType: pageTypeFilter,
        categoryId: pageCategoryFilter,
        sort: pageSort,
        format: "xlsx",
      });
      const response = await fetch(`${API}/pages/export?${params}`);
      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(errBody.error || `Export failed (${response.status}).`);
      }
      const count = response.headers.get("X-Export-Count");
      const exportedAt = response.headers.get("X-Export-Timestamp");
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `oracle-orphan-pages-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      const tsText = exportedAt ? new Date(exportedAt).toLocaleString() : new Date().toLocaleString();
      notify(`Exported ${count ?? "all matching"} record(s) to Excel at ${tsText}.`);
    } catch (reason) {
      notify(reason.message || "Failed to export Excel report.", true);
    } finally {
      setExportBusy(false);
    }
  }

  async function suggestionAction(id, action, { openNext = false } = {}) {
    if (action === "approve" && !openNext && !previewedSuggestions.includes(id)) {
      await openPreview(id);
      notify("Review the before-and-after preview before applying this link.");
      return;
    }
    const queue = orphanOppsModalRef.current?.suggestions?.length
      ? orphanOppsModalRef.current.suggestions
      : suggestions;
    const currentIdx = queue.findIndex((item) => item.id === id);
    const nextCandidate = currentIdx >= 0
      ? (queue[currentIdx + 1] || queue[currentIdx - 1] || null)
      : (queue[0] || null);
    const nextId = nextCandidate && nextCandidate.id !== id ? nextCandidate.id : null;

    const savedOppsScroll = orphanOppsScrollRef.current ? orphanOppsScrollRef.current.scrollTop : null;
    const savedPageScroll = getPageScrollTop();
    pendingRestoreRef.current.tabScroll = savedPageScroll;
    if (savedOppsScroll !== null) pendingRestoreRef.current.orphanOppsScroll = savedOppsScroll;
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
      if (previewRef.current?.suggestion?.id === id && (!openNext || !nextId)) {
        pushNextHistoryRef.current = true;
        setPreview(null);
      }
      setSelectedSuggestions((current) => current.filter((itemId) => itemId !== id));
      setPreviewedSuggestions((current) => current.filter((itemId) => itemId !== id));
      if (orphanOppsModalRef.current) {
        setOrphanOppsModal((prev) =>
          prev
            ? {
                ...prev,
                suggestions: (prev.suggestions || []).filter((item) => item.id !== id),
              }
            : null
        );
        if (savedOppsScroll !== null) {
          scheduleModalScrollRestore("orphanOppsScroll", orphanOppsScrollRef, savedOppsScroll);
        }
      }
      await Promise.all([
        reloadAffectedData(),
        ...(tabRef.current === "pages" || linkDetailsModalRef.current ? [loadPages().catch(() => {})] : []),
      ]);
      if (openNext && nextId) {
        await openPreview(nextId, { pushHistory: false });
      }
    } catch (reason) {
      notify(reason.message, true);
    } finally {
      setBusy(false);
      scheduleTabScrollRestore(savedPageScroll);
      if (savedOppsScroll !== null && orphanOppsModalRef.current) {
        scheduleModalScrollRestore("orphanOppsScroll", orphanOppsScrollRef, savedOppsScroll);
      }
    }
  }

  async function revalidateOpportunities() {
    if (busy || revalidatingRef.current) return;
    revalidatingRef.current = true;
    setBusy(true);
    setError("");
    setRevalidateSummary(null);
    let afterId = 0;
    let done = false;
    let totalInQueue = 0;
    let totalProcessed = 0;
    let validCount = 0;
    let highConfidenceCount = 0;
    let recommendedCount = 0;
    let manualReviewCount = 0;
    let invalidCount = 0;
    let failedCount = 0;
    let staleCount = 0;
    const samples = [];

    try {
      while (!done) {
        const batch = await request(`${API}/suggestions/revalidate`, {
          method: "POST",
          body: JSON.stringify({ afterId, batchSize: 40 }),
        });
        if (afterId === 0) totalInQueue = Number(batch.totalInQueue || batch.batchProcessed || 0);
        totalProcessed += Number(batch.batchProcessed || 0);
        validCount += Number(batch.validCount || 0);
        highConfidenceCount += Number(batch.highConfidenceCount || 0);
        recommendedCount += Number(batch.recommendedCount || 0);
        manualReviewCount += Number(batch.manualReviewCount || 0);
        invalidCount += Number(batch.invalidCount || 0);
        failedCount += Number(batch.failedCount || 0);
        staleCount += Number(batch.staleCount || 0);
        for (const s of batch.samples || []) {
          if (samples.length < 25) samples.push(s);
        }
        const remaining = Number(batch.remaining || 0);
        const pct = totalInQueue > 0 ? Math.min(100, Math.round((totalProcessed / totalInQueue) * 100)) : 100;
        setRevalidateProgress({
          totalInQueue,
          totalProcessed,
          validCount,
          manualReviewCount,
          invalidCount,
          failedCount,
          staleCount,
          remaining,
          progressPercent: pct,
        });
        afterId = Number(batch.nextAfterId || 0);
        done = Boolean(batch.done) || Number(batch.batchProcessed || 0) === 0;
      }

      const finalSummary = {
        totalInQueue,
        totalEvaluated: totalProcessed,
        validCount,
        validHighConfidence: highConfidenceCount,
        recommendedCount,
        needsReview: manualReviewCount,
        invalidated: invalidCount,
        failedCount,
        stale: staleCount,
        remaining: 0,
        samples,
      };
      setRevalidateSummary(finalSummary);
      notify(
        `Revalidated ${totalProcessed} pending suggestion(s): ${validCount} valid (${highConfidenceCount} high-confidence, ${recommendedCount} recommended), ${manualReviewCount} manual review, ${invalidCount} invalid${failedCount ? `, ${failedCount} failed` : ""}.`
      );
      await reloadAffectedData();
    } catch (reason) {
      notify(reason.message || "Failed to revalidate pending opportunities.", true);
    } finally {
      revalidatingRef.current = false;
      setRevalidateProgress(null);
      setBusy(false);
    }
  }

  async function selectValidOpportunities() {
    const validIds = suggestionActionableIds?.validIds?.length
      ? suggestionActionableIds.validIds.slice(0, 100)
      : suggestions.filter((row) => row.authoritative?.canApprove).map((row) => row.id);
    if (!validIds.length) {
      notify("No valid opportunities match the current filters.", true);
      return;
    }
    setSelectedSuggestions(validIds);
    notify(`Selected ${validIds.length} valid opportunity suggestion(s) eligible for approval.`);
  }

  async function bulkRejectInvalidOpportunities() {
    if (busy) return;
    const invalidIds = suggestionActionableIds?.invalidIds?.length
      ? suggestionActionableIds.invalidIds
      : suggestions.filter((row) => row.authoritative?.classification === "invalid").map((row) => row.id);
    if (!invalidIds.length) {
      notify("No invalid opportunities match the current filters.", true);
      return;
    }
    if (!window.confirm(`Reject ${invalidIds.length} invalid or blocked suggestion(s)? Rejected records remain preserved for audit purposes and are not deleted.`)) {
      return;
    }
    await bulkSuggestionAction("reject", { explicitIds: invalidIds, skipConfirm: true });
  }

  async function exportInvalidOpportunities() {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      const params = new URLSearchParams({
        status: "invalid",
        format: "xlsx",
        q: committedSuggestionSearch,
      });
      if (suggestionMinScore !== "all") params.set("minScore", suggestionMinScore);
      if (suggestionSourceId !== "all") params.set("sourcePageId", suggestionSourceId);
      if (suggestionDestId !== "all") params.set("destinationId", suggestionDestId);
      if (suggestionTopic !== "all") params.set("topic", suggestionTopic);
      if (suggestionIntent !== "all") params.set("intent", suggestionIntent);
      if (suggestionMatchType !== "all") params.set("matchType", suggestionMatchType);

      const response = await fetch(`${API}/suggestions/export?${params}`);
      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(errBody.error || `Export failed (${response.status}).`);
      }
      const count = response.headers.get("X-Export-Count");
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `oracle-invalid-opportunities-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      notify(`Exported ${count ?? "all"} invalid/blocked suggestion(s) to Excel.`);
    } catch (reason) {
      notify(reason.message || "Failed to export invalid opportunities.", true);
    } finally {
      setExportBusy(false);
    }
  }

  async function runAlternativeSourceFinder({ suggestionId = null, destinationId = null, title = "Alternative Linking Sources" } = {}) {
    if (busy || findingAlternativesRef.current) return;
    findingAlternativesRef.current = true;
    setBusy(true);
    setError("");
    setAlternativesModal({ loading: true, title, totalBlockedCount: 0, totalUniqueDestinations: 0, summary: null, results: [] });

    const isSingle = Boolean(suggestionId || destinationId);
    let offset = 0;
    let done = false;
    let totalBlockedCount = 0;
    let totalUniqueDestinations = 0;
    let processedCount = 0;
    const allResults = [];
    const aggSummary = {
      destinationsWithAlternatives: 0,
      destinationsNoSuitableSource: 0,
      editableAlternativesCount: 0,
      readOnlyAlternativesCount: 0,
    };

    try {
      while (!done) {
        const batch = await request(`${API}/alternatives`, {
          method: "POST",
          body: JSON.stringify(
            suggestionId
              ? { suggestionId }
              : destinationId
              ? { destinationId }
              : { offset, batchSize: 5 }
          ),
        });
        totalBlockedCount = Number(batch.totalBlockedCount || 0);
        totalUniqueDestinations = Number(batch.totalUniqueDestinations || 0);
        processedCount += Number(batch.processedCount || 0);
        aggSummary.destinationsWithAlternatives += Number(batch.summary?.destinationsWithAlternatives || 0);
        aggSummary.destinationsNoSuitableSource += Number(batch.summary?.destinationsNoSuitableSource || 0);
        aggSummary.editableAlternativesCount += Number(batch.summary?.editableAlternativesCount || 0);
        aggSummary.readOnlyAlternativesCount += Number(batch.summary?.readOnlyAlternativesCount || 0);
        for (const r of batch.results || []) allResults.push(r);

        if (!isSingle && totalUniqueDestinations > 0) {
          setAlternativesProgress({
            processed: Math.min(processedCount, totalUniqueDestinations),
            total: totalUniqueDestinations,
            withAlts: aggSummary.destinationsWithAlternatives,
            contentOpps: aggSummary.destinationsNoSuitableSource,
          });
        }
        offset = Number(batch.nextOffset || 0);
        done = isSingle || Boolean(batch.done) || Number(batch.processedCount || 0) === 0;
      }

      setAlternativesModal({
        loading: false,
        title,
        totalBlockedCount,
        totalUniqueDestinations,
        summary: aggSummary,
        results: allResults,
      });
      notify(
        `Scanned sources for ${allResults.length} destination(s): ${aggSummary.destinationsWithAlternatives} with alternatives (${aggSummary.editableAlternativesCount} editable SEO, ${aggSummary.readOnlyAlternativesCount} blog/static), ${aggSummary.destinationsNoSuitableSource} needing new content.`
      );
    } catch (reason) {
      setAlternativesModal(null);
      notify(reason.message || "Failed to find alternative linking sources.", true);
    } finally {
      findingAlternativesRef.current = false;
      setAlternativesProgress(null);
      setBusy(false);
    }
  }

  async function queueEditableAlternative(alt) {
    if (busy || !alt?.editable || !alt?.seoPageId) return;
    setBusy(true);
    try {
      const res = await request(`${API}/alternatives`, {
        method: "POST",
        body: JSON.stringify({
          action: "queue",
          sourcePageId: alt.seoPageId,
          destinationId: alt.destinationId,
          targetPageId: alt.targetPageId,
          matchedPhrase: alt.matchedPhrase,
          anchorText: alt.anchorText,
          location: alt.location,
        }),
      });
      const queuedId = res?.suggestion?.id;
      setAlternativesModal((prev) =>
        prev
          ? {
              ...prev,
              results: (prev.results || []).map((group) => ({
                ...group,
                alternatives: (group.alternatives || []).map((a) =>
                  a.id === alt.id ? { ...a, queuedSuggestionId: queuedId || true } : a
                ),
              })),
            }
          : null
      );
      notify(`Queued editable alternative on "${alt.sourceTitle}" (${res?.authoritative?.badgeLabel || "Pending"}) — ready for preview & approval.`);
      await reloadAffectedData();
    } catch (reason) {
      notify(reason.message || "Failed to queue alternative suggestion.", true);
    } finally {
      setBusy(false);
    }
  }

  function copyAlternativeSnippet(id, text) {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedSnippetId(id);
    window.setTimeout(() => setCopiedSnippetId((curr) => (curr === id ? "" : curr)), 2200);
  }

  async function loadOrphanCoverageReport() {
    if (orphanCoverageLoading) return;
    setOrphanCoverageLoading(true);
    try {
      const report = await request(`${API}/orphans/coverage-report`);
      setOrphanCoverageReport(report);
    } catch (reason) {
      notify(reason.message || "Failed to load orphan destination coverage report.", true);
    } finally {
      setOrphanCoverageLoading(false);
    }
  }

  async function runAppliedLinksAudit() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const report = await request(`${API}/audit/review?limit=200`);
      setAppliedAuditReport(report);
      notify(`Audited ${report.totalAudited} applied link(s): ${report.flaggedCount} flagged for manual review.`);
    } catch (reason) {
      notify(reason.message || "Failed to audit applied links.", true);
    } finally {
      setBusy(false);
    }
  }

  async function bulkSuggestionAction(action, opts = {}) {
    const rawIds = Array.isArray(opts.explicitIds) ? opts.explicitIds : selectedSuggestions;
    if (!rawIds.length || busy) return;
    if (action === "reject" && !opts.skipConfirm) {
      if (!window.confirm(`Reject ${rawIds.length} selected suggestion(s)? Rejected records remain preserved for audit purposes and are not deleted.`)) {
        return;
      }
    }
    let idsToProcess = [...new Set(rawIds)];
    if (action === "approve") {
      const invalidByLoaded = new Set(
        suggestions.filter((r) => r.authoritative && !r.authoritative.canApprove).map((r) => r.id)
      );
      const filteredIds = idsToProcess.filter((id) => !invalidByLoaded.has(id));
      if (!filteredIds.length) {
        notify("None of the selected suggestions passed approval validation.", true);
        return;
      }
      idsToProcess = filteredIds;
    }
    const batchSize = action === "approve" ? 20 : 50;
    const savedPageScroll = getPageScrollTop();
    const savedOppsScroll = orphanOppsScrollRef.current ? orphanOppsScrollRef.current.scrollTop : null;
    pendingRestoreRef.current.tabScroll = savedPageScroll;
    if (savedOppsScroll !== null) pendingRestoreRef.current.orphanOppsScroll = savedOppsScroll;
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
      if (orphanOppsModalRef.current) {
        setOrphanOppsModal((prev) =>
          prev
            ? {
                ...prev,
                suggestions: (prev.suggestions || []).filter((item) => !processedIds.has(item.id)),
              }
            : null
        );
      }
      await Promise.all([
        reloadAffectedData(),
        ...(tabRef.current === "pages" || orphanOppsModalRef.current ? [loadPages().catch(() => {})] : []),
      ]);
      scheduleTabScrollRestore(savedPageScroll);
      if (savedOppsScroll !== null && orphanOppsModalRef.current) {
        scheduleModalScrollRestore("orphanOppsScroll", orphanOppsScrollRef, savedOppsScroll);
      }
    } catch (reason) {
      if (processedIds.size > 0) {
        setSelectedSuggestions((current) => current.filter((id) => !processedIds.has(id)));
        setPreviewedSuggestions((current) => current.filter((id) => !processedIds.has(id)));
        await reloadAffectedData().catch(() => {});
      }
      notify(reason.message, true);
    } finally {
      setBusy(false);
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
    const savedPageScroll = getPageScrollTop();
    pendingRestoreRef.current.tabScroll = savedPageScroll;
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
      if (tabRef.current === "opportunities") {
        await loadSuggestions();
        scheduleTabScrollRestore(savedPageScroll);
      }
    } catch (reason) {
      notify(reason.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function saveAndApproveSuggestion() {
    if (!editingSuggestion || busy || editPreviewLoading || !editPreview?.valid) return;
    const savedPageScroll = getPageScrollTop();
    pendingRestoreRef.current.tabScroll = savedPageScroll;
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
      const approvedId = editingSuggestion.id;
      setEditingSuggestion(null);
      setEditPreview(null);
      setPreview(null);
      setSelectedSuggestions((current) => current.filter((id) => id !== approvedId));
      setPreviewedSuggestions((current) => current.filter((id) => id !== approvedId));
      notify("Changes saved, hyperlink applied to page, and recorded in history.");
      await reloadAffectedData();
      scheduleTabScrollRestore(savedPageScroll);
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
          lowIncomingMax: Number(settingsForm.lowIncomingMax),
          moderateIncomingMax: Number(settingsForm.moderateIncomingMax),
          scoringConfig: {
            highConfidenceMin: Number(settingsForm.highConfidenceMin),
            reviewMin: Number(settingsForm.reviewMin),
            weights: {
              primaryTopic: Number(settingsForm.wPrimaryTopic),
              paragraphContext: Number(settingsForm.wParagraphContext),
              intentCompatibility: Number(settingsForm.wIntentCompatibility),
              sourceRelationship: Number(settingsForm.wSourceRelationship),
              titleSlugRelevance: Number(settingsForm.wTitleSlugRelevance),
            },
          },
          capacityPolicy: {
            mode: settingsForm.capacityMode === "adaptive" ? "adaptive" : "fixed",
            fixedMaxLinks: Number(settingsForm.maxLinksPerPage),
            excludeNonContextualFromLimit: Boolean(settingsForm.excludeNonContextualFromLimit),
            tiers: settingsForm.adaptiveTiers,
            perPageOverrides: parseOverridesFromText(settingsForm.perPageOverridesText),
          },
        }),
      });
      setSettingsForm({
        maxLinksPerPage: saved.maxLinksPerPage,
        relevanceThreshold: saved.relevanceThreshold,
        batchSize: saved.batchSize,
        lowIncomingMax: saved.lowIncomingMax ?? 2,
        moderateIncomingMax: saved.moderateIncomingMax ?? 5,
        highConfidenceMin: saved.scoringConfig?.highConfidenceMin ?? 90,
        reviewMin: saved.scoringConfig?.reviewMin ?? 80,
        wPrimaryTopic: saved.scoringConfig?.weights?.primaryTopic ?? 35,
        wParagraphContext: saved.scoringConfig?.weights?.paragraphContext ?? 25,
        wIntentCompatibility: saved.scoringConfig?.weights?.intentCompatibility ?? 20,
        wSourceRelationship: saved.scoringConfig?.weights?.sourceRelationship ?? 10,
        wTitleSlugRelevance: saved.scoringConfig?.weights?.titleSlugRelevance ?? 10,
        capacityMode: saved.capacityPolicy?.mode === "adaptive" ? "adaptive" : "fixed",
        excludeNonContextualFromLimit: saved.capacityPolicy?.excludeNonContextualFromLimit !== false,
        adaptiveTiers: saved.capacityPolicy?.tiers || DEFAULT_ADAPTIVE_TIERS_UI,
        perPageOverridesText: serializeOverridesToText(saved.capacityPolicy?.perPageOverrides || {}),
      });
      notify("Linking settings & capacity policy saved.");
      await loadDashboard();
      if (tab === "pages") await loadPages();
    } catch (reason) {
      notify(reason.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function runDryRunCapacityReport() {
    setDryRunLoading(true);
    try {
      const report = await request(`${API}/settings`, {
        method: "POST",
        body: JSON.stringify({
          capacityPolicy: {
            mode: settingsForm.capacityMode === "adaptive" ? "adaptive" : "fixed",
            fixedMaxLinks: Number(settingsForm.maxLinksPerPage),
            excludeNonContextualFromLimit: Boolean(settingsForm.excludeNonContextualFromLimit),
            tiers: settingsForm.adaptiveTiers,
            perPageOverrides: parseOverridesFromText(settingsForm.perPageOverridesText),
          },
        }),
      });
      setDryRunReport(report);
      notify(`Dry-run complete: ${report.adaptiveMode.pagesWithSpareCapacity}/${report.totalEditableSeoPages} pages gain spare capacity under Adaptive tiers (+${report.adaptiveMode.netAdditionalSpareSlots} slots).`);
    } catch (err) {
      notify(err.message, true);
    } finally {
      setDryRunLoading(false);
    }
  }

  async function runKeywordGeneratorPreview(overrideScope = null, overrideCatIds = null) {
    setKwGenLoading(true);
    try {
      const useScope = overrideScope || kwGenScope;
      const useCats = overrideCatIds !== null ? overrideCatIds : kwGenCategoryIds;
      const res = await request(`${API}/rules/generate`, {
        method: "POST",
        body: JSON.stringify({
          mode: "preview",
          scope: useScope,
          categoryIds: useCats,
          limit: 400,
        }),
      });
      setKwGenPreview(res);
    } catch (err) {
      notify(err.message, true);
    } finally {
      setKwGenLoading(false);
    }
  }

  async function openKeywordGeneratorModal({ scope = "missing_all", categoryIds = [], categoryName = "" } = {}) {
    setKwGenScope(scope);
    setKwGenCategoryIds(categoryIds);
    setKwGenCategoryLabel(categoryName || "");
    setKwGenPreview(null);
    setKwGenFilter("all");
    setKwGenSearch("");
    setKwGenAllowConflicts(false);
    setKwGenShowExcluded(false);
    setKwGenModalOpen(true);

    if (!kwGenCategories.length) {
      request(`${API}/topic-clusters?page=1&pageSize=1`)
        .then((res) => { if (Array.isArray(res?.categories)) setKwGenCategories(res.categories); })
        .catch(() => {});
    }
    await runKeywordGeneratorPreview(scope, categoryIds);
  }

  async function revalidateKeywordQueue(nextCandidates) {
    if (!Array.isArray(nextCandidates) || kwGenRevalidating) return;
    setKwGenRevalidating(true);
    try {
      const res = await request(`${API}/rules/generate`, {
        method: "POST",
        body: JSON.stringify({
          mode: "revalidate",
          rows: nextCandidates,
          scope: kwGenScope,
          categoryIds: kwGenCategoryIds,
          limit: 400,
        }),
      });
      setKwGenPreview((curr) =>
        curr ? { ...curr, ...res, candidates: res.candidates, counts: res.counts } : res
      );
    } catch (err) {
      notify(err.message, true);
    } finally {
      setKwGenRevalidating(false);
    }
  }

  function updateCandidateRowLocal(rowNumber, patch, { revalidateAfter = false } = {}) {
    const baseList = kwGenPreview?.candidates || [];
    const nextList = baseList.map((item) =>
      item.rowNumber === rowNumber ? { ...item, ...patch } : item
    );
    setKwGenPreview((curr) => (curr ? { ...curr, candidates: nextList } : curr));
    if (revalidateAfter && nextList.length) {
      revalidateKeywordQueue(nextList);
    }
  }

  async function commitGeneratedRules() {
    if (!kwGenPreview?.candidates?.length || kwGenCommitBusy) return;
    const toCommit = kwGenPreview.candidates.filter(
      (c) =>
        c.approved &&
        (c.activationEligible ||
          (kwGenAllowConflicts && c.validationStatus === "potential_semantic_conflict" && !c.isBlocked))
    );
    if (!toCommit.length) {
      notify("Select at least one activation-eligible candidate first. Resolve any conflicts or remove conflicting anchor variations.", true);
      return;
    }
    setKwGenCommitBusy(true);
    try {
      const res = await request(`${API}/rules/generate`, {
        method: "POST",
        body: JSON.stringify({
          mode: "commit",
          rows: kwGenPreview.candidates.map((c) => ({
            ...c,
            approved: Boolean(
              c.approved &&
                (c.activationEligible ||
                  (kwGenAllowConflicts && c.validationStatus === "potential_semantic_conflict" && !c.isBlocked))
            ),
          })),
          allowSemanticReview: kwGenAllowConflicts,
        }),
      });
      notify(`Activated ${res.insertedCount} keyword rule(s). Skipped: ${res.skippedCount}, Rejected/Invalid: ${res.failedCount}.`);
      setKwGenModalOpen(false);
      await Promise.all([loadRules(), loadDashboard()]);
    } catch (err) {
      notify(err.message, true);
    } finally {
      setKwGenCommitBusy(false);
    }
  }

  async function exportGeneratedRules(format = "xlsx") {
    if (!kwGenPreview?.candidates?.length) return;
    try {
      const resp = await fetch(`${API}/rules/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "export", rows: kwGenPreview.candidates, format }),
      });
      if (!resp.ok) throw new Error("Failed to export generated rules.");
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `oracle-eye-generated-keyword-rules.${format === "csv" ? "csv" : "xlsx"}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify(err.message, true);
    }
  }

  async function rollback(auditId) {
    if (!window.confirm("Undo this linking change? This safely removes the links added by this operation without overwriting newer edits elsewhere on the page.")) return;
    setBusy(true);
    try {
      await request(`${API}/audit/${auditId}/rollback`, { method: "POST" });
      notify("Linking change rolled back.");
      setAppliedAuditReport((prev) => {
        if (!prev?.rows) return prev;
        const nextRows = prev.rows.filter((r) => r.auditId !== auditId);
        return {
          ...prev,
          totalAudited: Math.max(0, (prev.totalAudited ?? nextRows.length) - (prev.rows.length - nextRows.length)),
          flaggedCount: nextRows.filter((r) => r.flagged).length,
          rows: nextRows,
        };
      });
      await Promise.all([
        loadAudit(),
        reloadAffectedData(),
        ...(tabRef.current === "pages" ? [loadPages()] : []),
      ]);
    } catch (reason) {
      notify(reason.message, true);
    } finally {
      setBusy(false);
    }
  }

  const allVisiblePagesSelected = pageRows.length > 0 && pageRows.every((row) => selectedPages.includes(row.key));
  const allVisibleSuggestionsSelected = suggestions.length > 0 && suggestions.every((row) => selectedSuggestions.includes(row.id));
  const progress = activeScan?.totalPages
    ? Math.min(100, Math.round((activeScan.processedPages / activeScan.totalPages) * 100))
    : 0;

  const statCards = useMemo(() => {
    const hasData = Boolean(dashboard?.stats);
    const stats = dashboard?.stats || {};
    return [
      {
        label: "Verified destinations",
        value: hasData ? (stats.eligibleDestinations ?? stats.publishedPages) : "—",
        detail: hasData
          ? `${stats.publishedPages ?? 0} editable DB SEO pages · ${stats.indexablePages ?? 0} indexable`
          : dashboardError
          ? "Statistics unavailable"
          : "Loading registry stats…",
        icon: Globe,
        tone: "teal",
      },
      { label: "Internal links", value: hasData ? stats.internalLinks : "—", detail: hasData ? "Canonical links found in scans" : "Statistics unavailable", icon: Link2, tone: "blue" },
      { label: "Orphan pages", value: hasData && stats.scannedPages ? stats.orphanPages : "—", detail: hasData && stats.scannedPages ? `${stats.scannedPages} pages analyzed` : hasData ? "Run a scan to calculate" : "Statistics unavailable", icon: MapPin, tone: "amber" },
      { label: "Broken links", value: hasData ? stats.brokenLinks : "—", detail: hasData ? "Open SEO destination issues" : "Statistics unavailable", icon: AlertTriangle, tone: "red" },
      { label: "Opportunities", value: hasData ? stats.opportunities : "—", detail: hasData ? "Pending linking suggestions" : "Statistics unavailable", icon: Sparkles, tone: "violet" },
    ];
  }, [dashboard, dashboardError]);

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
          <button key={id} type="button" onClick={() => selectTab(id)} style={{ display: "inline-flex", alignItems: "center", gap: 7, whiteSpace: "nowrap", border: 0, borderRadius: 8, padding: "9px 12px", background: tab === id ? "#0d9488" : "transparent", color: tab === id ? "#fff" : "#475569", fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
            <Icon size={15} />{label}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <>
          {dashboardError && !dashboard && (
            <div style={{ ...cardStyle, padding: 16, marginBottom: 16, borderColor: "#fecaca", background: "#fef2f2", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <div>
                <div style={{ fontWeight: 750, color: "#991b1b", fontSize: 13.5 }}>Could not load dashboard statistics</div>
                <div style={{ fontSize: 12, color: "#b91c1c", marginTop: 2 }}>{dashboardError}</div>
              </div>
              <button type="button" style={subtleButton} onClick={() => loadDashboard().catch((reason) => setError(reason.message))}>
                <RefreshCw size={13} /> Retry loading
              </button>
            </div>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12, marginBottom: 18 }}>
            {statCards.map((item) => <StatCard key={item.label} {...item} />)}
          </div>
          {dashboard?.orphanStats && (
            <section style={{ ...cardStyle, padding: 16, marginBottom: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: "#0f172a" }}>Orphan Page &amp; Link Health Overview</h2>
                  <p style={{ margin: "2px 0 0", fontSize: 12, color: "#64748b" }}>
                    Sitewide metrics across {dashboard.scanCoverage?.seoPagesScanned ?? 0}/{dashboard.scanCoverage?.seoPagesTotal ?? 0} DB SEO pages, {dashboard.scanCoverage?.blogsScanned ?? 0} blogs, {dashboard.scanCoverage?.staticPagesScanned ?? 0} static templates &amp; global Nav/Footer.
                  </p>
                </div>
                <button
                  type="button"
                  style={subtleButton}
                  onClick={() => {
                    setPageLinkHealth("orphan");
                    setPageNumber(1);
                    selectTab("pages");
                  }}
                >
                  Manage Orphan Pages <ArrowRight size={13} />
                </button>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(135px,1fr))", gap: 10 }}>
                {[
                  ["Published pages", dashboard.orphanStats.totalPublishedPages, "#0f172a"],
                  ["Orphan pages (0)", `${dashboard.orphanStats.totalOrphanPages} (${dashboard.orphanStats.orphanPercentage}%)`, "#b91c1c"],
                  [`Low links (1–${dashboard.orphanThresholds?.lowIncomingMax ?? 2})`, dashboard.orphanStats.lowIncomingPages, "#b45309"],
                  [`Well-linked (${(dashboard.orphanThresholds?.moderateIncomingMax ?? 5) + 1}+)`, dashboard.orphanStats.wellLinkedPages, "#15803d"],
                  ["Incoming links", dashboard.orphanStats.totalIncomingLinks, "#1d4ed8"],
                  ["Outgoing links", dashboard.orphanStats.totalOutgoingLinks, "#0f766e"],
                  ["Resolved orphans", dashboard.orphanStats.resolvedOrphanPages, "#0d9488"],
                ].map(([label, val, color]) => (
                  <div key={label} style={{ padding: "10px 12px", borderRadius: 8, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
                    <div style={{ fontSize: 11, color: "#64748b", fontWeight: 650 }}>{label}</div>
                    <div style={{ marginTop: 4, fontSize: 18, fontWeight: 850, color }}>{val ?? 0}</div>
                  </div>
                ))}
              </div>
            </section>
          )}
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
                <button type="button" style={primaryButton} disabled={busy} onClick={() => selectTab("pages")}>
                  <FileText size={15} />Select pages &amp; scan
                </button>
                <button type="button" style={subtleButton} disabled={busy} onClick={() => selectTab("opportunities")}>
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
            description="Topic-classified, paragraph-validated suggestions with explainable 100-point relevance scoring. Generic or mismatched links are automatically excluded."
            action={
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <button type="button" style={subtleButton} disabled={busy} onClick={revalidateOpportunities}>
                  {busy ? <Loader2 size={13} className="adt-spin" /> : <RefreshCw size={13} />}
                  Revalidate Pending Opportunities
                </button>
                <span style={{ color: "#64748b", fontSize: 12 }}>{suggestionPagination?.total ?? 0} items</span>
              </div>
            }
          />

          {revalidateProgress && (
            <div style={{ marginBottom: 14, padding: 12, borderRadius: 9, border: "1px solid #99f6e4", background: "#f0fdfa", fontSize: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", fontWeight: 700, color: "#0f766e" }}>
                <span>Revalidating pending records in controlled batches… {revalidateProgress.progressPercent}%</span>
                <span>{revalidateProgress.totalProcessed} / {revalidateProgress.totalInQueue} processed · {revalidateProgress.remaining} remaining</span>
              </div>
              <div style={{ height: 6, marginTop: 6, borderRadius: 9, background: "#ccfbf1", overflow: "hidden" }}>
                <div style={{ width: `${revalidateProgress.progressPercent}%`, height: "100%", background: "#0d9488", transition: "width .2s" }} />
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                <Pill color="green">Valid: {revalidateProgress.validCount}</Pill>
                <Pill color="amber">Manual review: {revalidateProgress.manualReviewCount}</Pill>
                <Pill color="red">Invalid: {revalidateProgress.invalidCount}</Pill>
                <Pill color="red">Failed: {revalidateProgress.failedCount}</Pill>
                <Pill color="gray">Stale: {revalidateProgress.staleCount}</Pill>
              </div>
            </div>
          )}

          {revalidateSummary && (
            <div style={{ marginBottom: 14, padding: 12, borderRadius: 9, border: "1px solid #99f6e4", background: "#f0fdfa", fontSize: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <strong style={{ color: "#0f766e" }}>
                  Revalidation Complete — 100% ({revalidateSummary.totalEvaluated} total processed, {revalidateSummary.remaining} remaining)
                </strong>
                <button type="button" style={{ border: 0, background: "transparent", color: "#475569", cursor: "pointer", fontSize: 12 }} onClick={() => setRevalidateSummary(null)}>Dismiss</button>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                <Pill color="green">Valid: {revalidateSummary.validCount} ({revalidateSummary.validHighConfidence} high, {revalidateSummary.recommendedCount} rec)</Pill>
                <Pill color="amber">Manual review: {revalidateSummary.needsReview}</Pill>
                <Pill color="red">Invalid: {revalidateSummary.invalidated}</Pill>
                <Pill color="red">Failed: {revalidateSummary.failedCount ?? 0}</Pill>
                <Pill color="gray">Stale: {revalidateSummary.stale}</Pill>
              </div>
              {revalidateSummary.samples?.length > 0 && (
                <div style={{ marginTop: 8, display: "grid", gap: 4, maxHeight: 150, overflow: "auto", color: "#334155" }}>
                  {revalidateSummary.samples.slice(0, 8).map((s) => (
                    <div key={s.id} style={{ fontSize: 11.5 }}>
                      <Pill color={s.newStatus === "invalid" || s.newStatus === "failed" ? "red" : "amber"}>{s.newStatus.replace("_", " ")} ({s.score}/100)</Pill>{" "}
                      “{s.anchorText}” → <strong>{s.destinationTitle}</strong>: {s.reason}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {suggestionSummary && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(135px,1fr))", gap: 8 }}>
                {[
                  { label: "Total pending", val: suggestionSummary.totalPending, color: "#0f172a", st: "all_pending" },
                  { label: "High confidence", val: suggestionSummary.highConfidenceCount, color: "#15803d", st: "high_confidence" },
                  { label: "Recommended", val: suggestionSummary.recommendedCount, color: "#0f766e", st: "recommended" },
                  { label: "Manual review required", val: suggestionSummary.manualReviewCount, color: "#b45309", st: "needs_review" },
                  { label: "Invalid or blocked", val: suggestionSummary.invalidCount, color: "#b91c1c", st: "invalid" },
                  { label: "Not validated", val: suggestionSummary.notValidatedCount, color: "#475569", st: "not_validated" },
                ].map((kpi) => (
                  <button
                    key={kpi.label}
                    type="button"
                    onClick={() => {
                      setSuggestionStatus(kpi.st);
                      setSuggestionPage(1);
                      setSelectedSuggestions([]);
                    }}
                    style={{
                      textAlign: "left",
                      padding: "8px 10px",
                      borderRadius: 8,
                      border: `1px solid ${suggestionStatus === kpi.st ? "#0d9488" : "#e2e8f0"}`,
                      background: suggestionStatus === kpi.st ? "#f0fdfa" : "#f8fafc",
                      cursor: "pointer",
                    }}
                  >
                    <div style={{ fontSize: 11, color: "#64748b", fontWeight: 650 }}>{kpi.label}</div>
                    <div style={{ marginTop: 2, fontSize: 17, fontWeight: 850, color: kpi.color }}>{kpi.val ?? 0}</div>
                  </button>
                ))}
              </div>
              <div style={{ marginTop: 6, fontSize: 11.5, color: "#64748b", display: "flex", gap: 14, flexWrap: "wrap" }}>
                <span>Reconciled: <strong>{(suggestionSummary.highConfidenceCount ?? 0) + (suggestionSummary.recommendedCount ?? 0) + (suggestionSummary.manualReviewCount ?? 0) + (suggestionSummary.invalidCount ?? 0) + (suggestionSummary.notValidatedCount ?? 0)}</strong> / {suggestionSummary.totalPending ?? 0} open</span>
                <span>Unique source pages: <strong>{suggestionSummary.uniqueSourcesCount ?? 0}</strong></span>
                <span>Unique destinations: <strong>{suggestionSummary.uniqueDestinationsCount ?? 0}</strong></span>
                <span>Applied history: <strong>{suggestionSummary.appliedCount ?? 0}</strong> · Rejected archive: <strong>{suggestionSummary.rejectedCount ?? 0}</strong></span>
              </div>
            </div>
          )}

          <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
            <div style={{ position: "relative", flex: "1 1 210px" }}>
              <Search size={15} style={{ position: "absolute", left: 10, top: 12, color: "#94a3b8" }} />
              <input value={suggestionSearch} onChange={(event) => { setSuggestionSearch(event.target.value); setSuggestionPage(1); }} placeholder="Search phrase, source, or destination" style={{ ...inputStyle, paddingLeft: 32 }} />
            </div>
            <select value={suggestionStatus} onChange={(event) => { setSuggestionStatus(event.target.value); setSuggestionPage(1); setSelectedSuggestions([]); }} style={{ ...inputStyle, width: "auto", minWidth: 165 }}>
              {[
                ["all_pending", "All pending opportunities"],
                ["valid", "Valid opportunities"],
                ["high_confidence", "High confidence"],
                ["recommended", "Recommended"],
                ["needs_review", "Manual review"],
                ["invalid", "Invalid opportunities"],
                ["not_validated", "Not validated"],
                ["applied", "Applied"],
                ["rejected", "Rejected (audit archive)"],
                ["stale", "Stale"],
                ["rolled_back", "Rolled back"],
                ["all", "All records"],
              ].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <select value={suggestionMinScore} onChange={(event) => { setSuggestionMinScore(event.target.value); setSuggestionPage(1); }} style={{ ...inputStyle, width: "auto", minWidth: 135 }}>
              <option value="all">Min score: All</option>
              <option value="90">90+ Valid</option>
              <option value="85">85+ Strong</option>
              <option value="80">80+ Qualified</option>
            </select>
            <select value={suggestionTopic} onChange={(event) => { setSuggestionTopic(event.target.value); setSuggestionPage(1); }} style={{ ...inputStyle, width: "auto", minWidth: 155 }}>
              <option value="all">All medical topics</option>
              {(suggestionFilterOptions?.topics || []).map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
            <select value={suggestionIntent} onChange={(event) => { setSuggestionIntent(event.target.value); setSuggestionPage(1); }} style={{ ...inputStyle, width: "auto", minWidth: 155 }}>
              <option value="all">All search intents</option>
              {(suggestionFilterOptions?.intents || []).map((i) => (
                <option key={i.id} value={i.id}>{i.label}</option>
              ))}
            </select>
            <select value={suggestionMatchType} onChange={(event) => { setSuggestionMatchType(event.target.value); setSuggestionPage(1); }} style={{ ...inputStyle, width: "auto", minWidth: 155 }}>
              <option value="all">All match types</option>
              {(suggestionFilterOptions?.matchTypes || []).map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
            {suggestionFilterOptions?.sources?.length > 0 && (
              <select value={suggestionSourceId} onChange={(event) => { setSuggestionSourceId(event.target.value); setSuggestionPage(1); }} style={{ ...inputStyle, width: "auto", maxWidth: 210 }}>
                <option value="all">All source pages</option>
                {suggestionFilterOptions.sources.map((s) => (
                  <option key={s.id} value={String(s.id)}>{s.h1Title}</option>
                ))}
              </select>
            )}
            {suggestionFilterOptions?.destinations?.length > 0 && (
              <select value={suggestionDestId} onChange={(event) => { setSuggestionDestId(event.target.value); setSuggestionPage(1); }} style={{ ...inputStyle, width: "auto", maxWidth: 220 }}>
                <option value="all">All destinations</option>
                {suggestionFilterOptions.destinations.map((d) => (
                  <option key={d.id} value={String(d.id)}>{d.title}</option>
                ))}
              </select>
            )}
          </div>
          {["all_pending", "valid", "high_confidence", "recommended", "needs_review", "invalid", "not_validated", "pending"].includes(suggestionStatus) && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 12, padding: "9px 11px", borderRadius: 8, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
              {suggestions.length > 0 && (
                <label style={{ display: "flex", alignItems: "center", gap: 7, color: "#475569", fontSize: 12, fontWeight: 650 }}>
                  <input type="checkbox" checked={allVisibleSuggestionsSelected} onChange={(event) => setSelectedSuggestions(event.target.checked ? [...new Set([...selectedSuggestions, ...suggestions.map((row) => row.id)])] : selectedSuggestions.filter((id) => !suggestions.some((row) => row.id === id)))} />
                  Select visible
                </label>
              )}
              <button type="button" style={subtleButton} disabled={busy || !(suggestionActionableIds?.validIds?.length)} onClick={selectValidOpportunities}>
                <Check size={13} />Select valid opportunities ({suggestionActionableIds?.validIds?.length ?? 0})
              </button>
              <button type="button" style={{ ...subtleButton, color: "#b91c1c", borderColor: "#fecaca" }} disabled={busy || !(suggestionActionableIds?.invalidIds?.length)} onClick={bulkRejectInvalidOpportunities}>
                <X size={13} />Bulk reject invalid ({suggestionActionableIds?.invalidIds?.length ?? 0})
              </button>
              <button type="button" style={subtleButton} disabled={exportBusy || !(suggestionActionableIds?.invalidIds?.length)} onClick={exportInvalidOpportunities}>
                <Download size={13} />{exportBusy ? "Exporting…" : "Export invalid opportunities"}
              </button>
              <button
                type="button"
                style={{ ...subtleButton, color: "#0f766e", borderColor: "#99f6e4", background: "#f0fdfa" }}
                disabled={busy || !(suggestionActionableIds?.invalidIds?.length)}
                onClick={() => runAlternativeSourceFinder({ title: "Alternative Sources for All Blocked Opportunities" })}
              >
                <Sparkles size={13} />Find Alternatives for All Blocked ({suggestionActionableIds?.invalidIds?.length ?? 0})
              </button>
              {selectedSuggestions.length > 0 && <>
                <span style={{ color: "#64748b", fontSize: 12 }}>{selectedSuggestions.length} selected</span>
                <button type="button" style={{ border: 0, background: "transparent", color: "#0f766e", fontSize: 12, fontWeight: 650, cursor: "pointer", padding: "2px 4px" }} disabled={busy} onClick={() => setSelectedSuggestions([])}>Clear</button>
                <button type="button" style={primaryButton} disabled={busy || !selectedSuggestions.some((id) => !suggestions.some((r) => r.id === id && r.authoritative && !r.authoritative.canApprove))} onClick={() => bulkSuggestionAction("approve")}>{busy ? <Loader2 size={14} className="adt-spin" /> : <CheckCheck size={14} />}{busy ? "Approving…" : "Approve selected"}</button>
                <button type="button" style={subtleButton} disabled={busy} onClick={() => bulkSuggestionAction("reject")}><X size={14} />Reject selected</button>
                <button type="button" style={subtleButton} disabled={busy} onClick={() => bulkSuggestionAction("remove")}><Trash2 size={14} />Remove</button>
              </>}
            </div>
          )}
          <div style={{ display: "grid", gap: 10 }}>
            {suggestions.map((item) => {
              const target = getSuggestionTargetDisplay(item);
              const auth = item.authoritative || null;
              const analysis = item.analysis || null;
              const scoreNum = auth?.score ?? analysis?.score ?? Math.round((item.relevance || 0) * 100);
              const inboundCount = item.destinationInboundLinks ?? item.targetPage?.internalLinkMetric?.inboundLinks ?? 0;
              const isActionableOpen = ["pending", "needs_review", "invalid", "stale"].includes(item.status);
              const canApproveItem = isActionableOpen && Boolean(auth ? auth.canApprove : (!analysis?.hardRejected && scoreNum >= 80));
              const badgeLabel =
                !isActionableOpen
                  ? item.status.replaceAll("_", " ")
                  : auth?.badgeLabel || (item.status === "needs_review" ? "Manual review" : item.status === "invalid" ? "Invalid" : "Pending");
              const badgeColor =
                !isActionableOpen
                  ? (item.status === "applied" ? "teal" : "gray")
                  : auth?.badgeColor || "gray";
              return (
              <article key={item.id} style={{ padding: 14, border: `1px solid ${badgeColor === "red" ? "#fecaca" : badgeColor === "amber" ? "#fde68a" : "#e2e8f0"}`, borderRadius: 9, background: "#fff" }}>
                <div style={{ display: "flex", gap: 11, alignItems: "flex-start" }}>
                  {isActionableOpen && <input type="checkbox" checked={selectedSuggestions.includes(item.id)} onChange={(event) => setSelectedSuggestions((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} aria-label={`Select suggestion ${item.id}`} style={{ marginTop: 4 }} />}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                      <Pill color={badgeColor}>{badgeLabel}</Pill>
                      <Pill color={scoreNum >= 90 ? "green" : scoreNum >= 80 ? "amber" : "red"}>{scoreNum}/100 relevance</Pill>
                      {(auth?.matchType || analysis?.matchType) && <Pill color="blue">{(auth?.matchType || analysis?.matchType).replaceAll("_", " ")}</Pill>}
                      {(auth?.destinationTopic || analysis?.destinationTopic) && <Pill color="gray">Topic: {(auth?.destinationTopic || analysis?.destinationTopic).replaceAll("_", " ")}</Pill>}
                      {(auth?.destinationIntent || analysis?.destinationIntent) && <Pill color="gray">Intent: {(auth?.destinationIntent || analysis?.destinationIntent).replaceAll("_", " ")}</Pill>}
                      <Pill color={inboundCount === 0 ? "amber" : "teal"}>{inboundCount} in</Pill>
                    </div>
                    <div style={{ marginTop: 8, color: "#0f172a", fontSize: 14, fontWeight: 750 }}>
                      <a href={`/${item.sourcePage.slug}`} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", textDecoration: "none" }}>{item.sourcePage.h1Title}</a>
                      <ArrowRight size={14} style={{ display: "inline", margin: "0 6px", color: "#94a3b8" }} />
                      <a href={target.href} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", textDecoration: "none" }}>{target.title}</a>
                    </div>
                    <div style={{ marginTop: 5, color: "#64748b", fontSize: 12 }}>
                      Link <strong style={{ color: "#334155" }}>{item.matchedPhrase}</strong> as “{item.anchorText}” ·{" "}
                      {(auth?.destinationPrimaryKeyword || analysis?.destinationPrimaryKeyword) && (
                        <>Primary KW: <strong style={{ color: "#334155" }}>{auth?.destinationPrimaryKeyword || analysis?.destinationPrimaryKeyword}</strong> · </>
                      )}
                      {target.url ? (
                        <a href={target.url} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", textDecoration: "underline" }}>
                          <code>{target.url}</code>
                        </a>
                      ) : (
                        <code>{target.href}</code>
                      )}
                    </div>
                    {(auth?.blockingReason || auth?.explanation || analysis?.explanation) && (
                      <div style={{ marginTop: 6, padding: "6px 9px", borderRadius: 6, background: !canApproveItem && isActionableOpen ? "#fef2f2" : "#f8fafc", color: !canApproveItem && isActionableOpen ? "#991b1b" : "#475569", fontSize: 11.5 }}>
                        <strong>{!canApproveItem && isActionableOpen ? "Flag / Blocking reason:" : "Why selected:"}</strong> {(!canApproveItem ? auth?.blockingReason : null) || auth?.rejectionReason || auth?.explanation || analysis?.rejectionReason || analysis?.explanation}
                      </div>
                    )}
                    <div style={{ display: "flex", gap: 7, flexWrap: "wrap", marginTop: 11 }}>
                      <button type="button" style={subtleButton} onClick={() => openPreview(item.id)}><FileText size={13} />Preview</button>
                      {isActionableOpen && <>
                        <button type="button" style={{ ...primaryButton, opacity: (busy || !canApproveItem) ? 0.5 : 1, cursor: (busy || !canApproveItem) ? "not-allowed" : "pointer" }} disabled={busy || !canApproveItem} onClick={() => suggestionAction(item.id, "approve")}><Check size={14} />Approve</button>
                        {!canApproveItem && (
                          <button
                            type="button"
                            style={{ ...subtleButton, color: "#0f766e", borderColor: "#99f6e4", background: "#f0fdfa" }}
                            disabled={busy}
                            onClick={() =>
                              runAlternativeSourceFinder({
                                suggestionId: item.id,
                                title: `Alternative Sources → ${target.title}`,
                              })
                            }
                          >
                            <Sparkles size={13} />Find Alternative Sources
                          </button>
                        )}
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
                                {editPreview.authoritative && (
                                  <Pill color={editPreview.authoritative.badgeColor}>
                                    {editPreview.authoritative.badgeLabel} ({editPreview.authoritative.score}/100)
                                  </Pill>
                                )}
                                <Pill color={editPreview.matchFound ? "green" : editPreview.alreadyAnchoredText ? "amber" : "red"}>
                                  {editPreview.matchFound ? `Match: "${editPreview.matchedText}"` : editPreview.alreadyAnchoredText ? "Already linked in paragraph" : "Keyword not found"}
                                </Pill>
                                <Pill color={editPreview.destinationValid ? "green" : "red"}>
                                  {editPreview.destinationValid ? "Destination valid" : "Destination invalid"}
                                </Pill>
                                <Pill color={editPreview.valid && editPreview.authoritative?.canApprove ? "teal" : "red"}>
                                  {editPreview.valid && editPreview.authoritative?.canApprove ? "Hyperlink ready" : "Approval blocked"}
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
                            <div onClick={handlePreviewHtmlClick} className="seo-link-preview seo-link-preview--before" style={{ maxHeight: 220, overflow: "auto", padding: 12, color: "#334155", fontSize: 12.5, lineHeight: 1.65 }} dangerouslySetInnerHTML={{ __html: editPreview?.beforeHtml || "<em>Loading paragraph…</em>" }} />
                          </div>
                          <div style={{ border: "1px solid #cbd5e1", borderRadius: 8, background: "#fff", overflow: "hidden" }}>
                            <div style={{ padding: "7px 10px", background: editPreview?.valid ? "#f0fdfa" : "#fff1f2", color: editPreview?.valid ? "#0f766e" : "#9f1239", fontSize: 11.5, fontWeight: 800 }}>
                              Updated paragraph (After — live hyperlink preview)
                            </div>
                            <div onClick={handlePreviewHtmlClick} className="seo-link-preview seo-link-preview--after" style={{ maxHeight: 220, overflow: "auto", padding: 12, color: "#334155", fontSize: 12.5, lineHeight: 1.65 }} dangerouslySetInnerHTML={{ __html: editPreview?.afterHtml || "<em style='color:#94a3b8'>No hyperlink generated yet. Check text to find and destination URL.</em>" }} />
                          </div>
                        </div>

                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                          <button type="button" style={subtleButton} disabled={busy} onClick={() => { setEditingSuggestion(null); setEditPreview(null); }}>Cancel</button>
                          <button type="button" style={subtleButton} disabled={busy || editPreviewLoading} onClick={saveSuggestionEdit}>
                            <Check size={13} />Save Changes
                          </button>
                          <button
                            type="button"
                            style={{ ...primaryButton, opacity: (busy || editPreviewLoading || !editPreview?.valid || !editPreview?.authoritative?.canApprove) ? 0.55 : 1, cursor: (busy || editPreviewLoading || !editPreview?.valid || !editPreview?.authoritative?.canApprove) ? "not-allowed" : "pointer" }}
                            disabled={busy || editPreviewLoading || !editPreview?.valid || !editPreview?.authoritative?.canApprove}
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
                  <button
                    type="button"
                    style={{ ...subtleButton, color: "#92400e", borderColor: "#fde68a", background: "#fffbeb" }}
                    onClick={() => openKeywordGeneratorModal({ scope: "missing_all" })}
                    disabled={busy}
                  >
                    <Sparkles size={14} />Auto Generate Missing Rules
                  </button>
                  <button type="button" style={primaryButton} onClick={() => { pushNextHistoryRef.current = true; setImportError(""); setImportModalOpen(true); }} disabled={busy}>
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
                      {target.title} · <a href={target.url} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e" }}>{target.url}</a>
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
            title="Pages, Orphan Management &amp; Batch Scanning"
            description="Inspect incoming/outgoing links across SEO pages, blogs, services, doctors &amp; navigation, detect orphans accurately, and generate contextual opportunities."
            action={
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  style={subtleButton}
                  disabled={exportBusy || busy}
                  onClick={exportOrphanPages}
                >
                  {exportBusy ? <Loader2 size={14} className="adt-spin" /> : <Download size={14} />}
                  {exportBusy ? "Exporting…" : "Export Orphan Pages"}
                </button>
                <button
                  type="button"
                  style={subtleButton}
                  disabled={busy}
                  onClick={() => runPublicHtmlCrawl(false)}
                  title="Safely crawl rendered HTML of unscanned public sitemap URLs to measure sitewide incoming and outgoing links"
                >
                  {crawlProgress ? <Loader2 size={14} className="adt-spin" /> : <Globe size={14} />}
                  {crawlProgress ? "Crawling HTML…" : "Crawl Production HTML"}
                </button>
                <button
                  type="button"
                  style={subtleButton}
                  disabled={busy || orphanCoverageLoading}
                  onClick={loadOrphanCoverageReport}
                >
                  {orphanCoverageLoading ? <Loader2 size={14} className="adt-spin" /> : <Activity size={14} />}
                  Orphan Coverage Report
                </button>
                <button
                  type="button"
                  style={subtleButton}
                  disabled={busy}
                  onClick={() =>
                    runOrphanOpportunityDiscovery({
                      allOrphans: true,
                      title: "Opportunities for All Eligible Orphan Pages",
                    })
                  }
                >
                  <Sparkles size={14} />Find Opportunities for All Orphan Pages
                </button>
                {selectedPages.length > 0 && (
                  <button
                    type="button"
                    style={subtleButton}
                    disabled={busy}
                    onClick={() =>
                      runOrphanOpportunityDiscovery({
                        destinationKeys: selectedPages,
                        title: `Incoming Opportunities for ${selectedPages.length} Selected Page(s)`,
                      })
                    }
                  >
                    <Sparkles size={14} />Find Opportunities ({selectedPages.length})
                  </button>
                )}
                <button
                  type="button"
                  style={{
                    ...(pageCategoryFilter !== "all" ? primaryButton : subtleButton),
                    background: pageCategoryFilter !== "all" ? "#0369a1" : "#f8fafc",
                  }}
                  onClick={startCategoryScan}
                  disabled={busy || pageCategoryFilter === "all"}
                  title={
                    pageCategoryFilter === "all"
                      ? "Select a medical category below to scan only pages in that category"
                      : "Scan only pages belonging to the selected medical category"
                  }
                >
                  <Play size={14} />
                  {pageCategoryFilter === "all"
                    ? "Scan Selected Category"
                    : `Scan Selected Category (${pageCategories.find((c) => c.id === pageCategoryFilter)?.name || pageCategoryFilter})`}
                </button>
                <button type="button" style={primaryButton} onClick={startScan} disabled={busy}>
                  <Play size={14} />
                  {selectedPages.length
                    ? `Scan ${selectedSeoPageIds.length} selected SEO`
                    : "Scan all SEO pages"}
                </button>
              </div>
            }
          />

          {crawlProgress && (
            <div style={{ marginBottom: 14, padding: 12, borderRadius: 9, border: "1px solid #99f6e4", background: "#f0fdfa", display: "flex", alignItems: "center", gap: 10 }}>
              <Loader2 size={16} className="adt-spin" style={{ color: "#0f766e" }} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: "#0f172a" }}>
                  Crawling public HTML: {crawlProgress.processed} / {crawlProgress.total} URLs · Succeeded: <strong style={{ color: "#15803d" }}>{crawlProgress.succeeded}</strong> · Failed: <strong style={{ color: "#b91c1c" }}>{crawlProgress.failed}</strong> · Skipped: <strong>{crawlProgress.skipped}</strong> · Coverage: <strong>{crawlProgress.coveragePercent}%</strong>
                </div>
                <div style={{ height: 5, marginTop: 6, borderRadius: 9, background: "#ccfbf1", overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${crawlProgress.total ? Math.min(100, Math.round((crawlProgress.processed / crawlProgress.total) * 100)) : 0}%`,
                      height: "100%",
                      background: "#0d9488",
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {orphanOppsProgress && (
            <div style={{ marginBottom: 14, padding: 12, borderRadius: 9, border: "1px solid #99f6e4", background: "#f0fdfa", display: "flex", alignItems: "center", gap: 10 }}>
              <Loader2 size={16} className="adt-spin" style={{ color: "#0f766e" }} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: "#0f172a" }}>
                  Finding incoming link opportunities: {orphanOppsProgress.processed} / {orphanOppsProgress.total} orphan page(s) processed (+{orphanOppsProgress.created} new suggestions)…
                </div>
                <div style={{ height: 5, marginTop: 6, borderRadius: 9, background: "#ccfbf1", overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${orphanOppsProgress.total ? Math.min(100, Math.round((orphanOppsProgress.processed / orphanOppsProgress.total) * 100)) : 0}%`,
                      height: "100%",
                      background: "#0d9488",
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {pageOrphanStats && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))", gap: 9, marginBottom: 14 }}>
              {[
                { label: "Total published", val: pageOrphanStats.totalPublishedPages, health: "all", color: "#0f172a" },
                { label: `Orphan pages (${pageOrphanStats.orphanPercentage}%)`, val: pageOrphanStats.totalOrphanPages, health: "orphan", color: "#b91c1c" },
                { label: `Low incoming (1–${pageThresholds.lowIncomingMax})`, val: pageOrphanStats.lowIncomingPages, health: "low", color: "#b45309" },
                { label: `Moderate (${pageThresholds.lowIncomingMax + 1}–${pageThresholds.moderateIncomingMax})`, val: pageOrphanStats.moderatelyLinkedPages, health: "moderate", color: "#1d4ed8" },
                { label: `Well-linked (${pageThresholds.moderateIncomingMax + 1}+)`, val: pageOrphanStats.wellLinkedPages, health: "well", color: "#15803d" },
                { label: "Zero outgoing (scanned)", val: pageOrphanStats.zeroOutgoingPages, health: "zero_outbound", color: "#64748b" },
                { label: "Total in / out", val: `${pageOrphanStats.totalIncomingLinks} / ${pageOrphanStats.totalOutgoingLinks}`, health: null, color: "#0f766e" },
                { label: "Resolved orphans", val: pageOrphanStats.resolvedOrphanPages, health: null, color: "#0d9488" },
              ].map((stat) => (
                <button
                  key={stat.label}
                  type="button"
                  onClick={() => {
                    if (!stat.health) return;
                    setPageLinkHealth(stat.health);
                    setPageNumber(1);
                  }}
                  style={{
                    textAlign: "left",
                    padding: "9px 11px",
                    borderRadius: 8,
                    border: `1px solid ${pageLinkHealth === stat.health ? "#0d9488" : "#e2e8f0"}`,
                    background: pageLinkHealth === stat.health ? "#f0fdfa" : "#f8fafc",
                    cursor: stat.health ? "pointer" : "default",
                  }}
                >
                  <div style={{ fontSize: 11, color: "#64748b", fontWeight: 650 }}>{stat.label}</div>
                  <div style={{ marginTop: 3, fontSize: 17, fontWeight: 850, color: stat.color }}>{stat.val ?? 0}</div>
                </button>
              ))}
            </div>
          )}

          {pageScanCoverage && (
            <div
              style={{
                marginBottom: 14,
                padding: "10px 13px",
                borderRadius: 8,
                border: `1px solid ${pageScanCoverage.fullCoverage ? "#99f6e4" : "#fde68a"}`,
                background: pageScanCoverage.fullCoverage ? "#f0fdfa" : "#fffbeb",
                color: "#334155",
                fontSize: 12,
                lineHeight: 1.5,
              }}
            >
              <div style={{ fontWeight: 750, color: pageScanCoverage.fullCoverage ? "#0f766e" : "#92400e", marginBottom: 3 }}>
                Coverage: <strong>{pageScanCoverage.coveragePercent ?? 0}%</strong> ({pageScanCoverage.totalScannedPublished ?? 0}/{pageScanCoverage.totalEligiblePublished ?? 0} published sources) · DB SEO ({pageScanCoverage.seoPagesScanned}/{pageScanCoverage.seoPagesTotal}) · Blogs ({pageScanCoverage.blogsScanned}) · Static Templates ({pageScanCoverage.staticPagesScanned}) · Crawled Public HTML ({pageScanCoverage.crawledPublicPages ?? 0} ok{pageScanCoverage.crawlFailedPages ? `, ${pageScanCoverage.crawlFailedPages} failed` : ""}{pageScanCoverage.crawlSkippedPages ? `, ${pageScanCoverage.crawlSkippedPages} skipped` : ""}) · Nav/Footer ({pageScanCoverage.navLinksCount}/{pageScanCoverage.footerLinksCount})
              </div>
              {pageScanCoverage.limitations?.length > 0 && (
                <div style={{ color: "#92400e", fontSize: 11.5 }}>
                  Note: {pageScanCoverage.limitations.join(" ")} Unscanned pages show “Not scanned” for outgoing links (not zero).
                </div>
              )}
            </div>
          )}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 13 }}>
            <div style={{ position: "relative", flex: "1 1 220px" }}>
              <Search size={15} style={{ position: "absolute", left: 10, top: 12, color: "#94a3b8" }} />
              <input value={pageSearch} onChange={(event) => { setPageSearch(event.target.value); setPageNumber(1); }} placeholder="Search title, URL, slug, or keyword" style={{ ...inputStyle, paddingLeft: 32 }} />
            </div>
            <select value={pageLinkHealth} onChange={(event) => { setPageLinkHealth(event.target.value); setPageNumber(1); }} style={{ ...inputStyle, width: "auto", minWidth: 165 }}>
              <option value="all">All link levels</option>
              <option value="orphan">Orphan pages (0 in)</option>
              <option value="low">Low incoming (1–{pageThresholds.lowIncomingMax})</option>
              <option value="moderate">Moderately linked ({pageThresholds.lowIncomingMax + 1}–{pageThresholds.moderateIncomingMax})</option>
              <option value="well">Well-linked ({pageThresholds.moderateIncomingMax + 1}+)</option>
              <option value="zero_outbound">Zero outgoing links</option>
            </select>
            <select
              aria-label="Filter by medical category"
              value={pageCategoryFilter}
              onChange={(event) => {
                setPageCategoryFilter(event.target.value);
                setPageNumber(1);
                setSelectedPages([]);
                setSelectedPageMeta({});
              }}
              style={{ ...inputStyle, width: "auto", minWidth: 175 }}
            >
              <option value="all">All Categories</option>
              {(pageCategories.length
                ? pageCategories
                : [
                    { id: "cataract", name: "Cataract" },
                    { id: "retina", name: "Retina" },
                    { id: "lasik", name: "LASIK" },
                  ]
              ).map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}{typeof cat.publishedCount === "number" ? ` (${cat.publishedCount})` : ""}
                </option>
              ))}
              <option value="uncategorized">Uncategorized</option>
            </select>
            <select value={pageTypeFilter} onChange={(event) => { setPageTypeFilter(event.target.value); setPageNumber(1); }} style={{ ...inputStyle, width: "auto", minWidth: 145 }}>
              <option value="all">All page types</option>
              <option value="seo_page">SEO pages</option>
              <option value="blog">Blog posts</option>
              <option value="service">Service pages</option>
              <option value="doctor">Doctor profiles</option>
              <option value="location">Location pages</option>
              <option value="homepage">Homepage</option>
              <option value="info">About &amp; Info</option>
              <option value="other">Other</option>
            </select>
            <select value={pageStatus} onChange={(event) => { setPageStatus(event.target.value); setPageNumber(1); }} style={{ ...inputStyle, width: "auto", minWidth: 125 }}>
              <option value="published">Published</option>
              <option value="draft">Draft</option>
              <option value="all">All statuses</option>
            </select>
            <select value={pageSort} onChange={(event) => { setPageSort(event.target.value); setPageNumber(1); }} style={{ ...inputStyle, width: "auto", minWidth: 145 }}>
              <option value="priority">Sort: Priority</option>
              <option value="inbound_asc">Least incoming first</option>
              <option value="inbound_desc">Most incoming first</option>
              <option value="outbound_asc">Least outgoing first</option>
              <option value="updated_desc">Recently updated</option>
            </select>
          </div>

          {selectedPages.length > 0 && (
            <div style={{ marginBottom: 10, display: "flex", alignItems: "center", gap: 10, fontSize: 12, color: "#475569" }}>
              <span><strong>{selectedPages.length}</strong> page(s) selected ({selectedSeoPageIds.length} editable DB SEO)</span>
              <button type="button" style={{ border: 0, background: "transparent", color: "#0f766e", fontWeight: 700, cursor: "pointer" }} onClick={() => { setSelectedPages([]); setSelectedPageMeta({}); }}>
                Clear selection
              </button>
            </div>
          )}

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 920 }}>
              <thead>
                <tr style={{ color: "#64748b", textAlign: "left", fontSize: 11.5, background: "#f8fafc" }}>
                  <th style={{ padding: 10, width: 38 }}>
                    <input
                      type="checkbox"
                      checked={allVisiblePagesSelected}
                      onChange={(event) => {
                        if (event.target.checked) {
                          setSelectedPages((curr) => [...new Set([...curr, ...pageRows.map((row) => row.key)])]);
                          setSelectedPageMeta((curr) => {
                            const next = { ...curr };
                            for (const r of pageRows) next[r.key] = { key: r.key, seoPageId: r.seoPageId, destinationId: r.destinationId, title: r.title };
                            return next;
                          });
                        } else {
                          const visibleKeys = new Set(pageRows.map((r) => r.key));
                          setSelectedPages((curr) => curr.filter((k) => !visibleKeys.has(k)));
                        }
                      }}
                      aria-label="Select visible pages"
                    />
                  </th>
                  <th style={{ padding: 10 }}>Page &amp; Type</th>
                  <th style={{ padding: 10 }}>Orphan &amp; Status</th>
                  <th style={{ padding: 10 }}>In / Out Links</th>
                  <th style={{ padding: 10 }}>Opportunities &amp; Priority</th>
                  <th style={{ padding: 10, textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row) => (
                  <tr key={row.key} style={{ borderTop: "1px solid #e2e8f0" }}>
                    <td style={{ padding: 10 }}>
                      <input
                        type="checkbox"
                        checked={selectedPages.includes(row.key)}
                        onChange={(event) => {
                          if (event.target.checked) {
                            setSelectedPages((current) => [...current, row.key]);
                            setSelectedPageMeta((curr) => ({ ...curr, [row.key]: { key: row.key, seoPageId: row.seoPageId, destinationId: row.destinationId, title: row.title } }));
                          } else {
                            setSelectedPages((current) => current.filter((k) => k !== row.key));
                          }
                        }}
                        aria-label={`Select ${row.title}`}
                      />
                    </td>
                    <td style={{ padding: 10 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <a href={row.path || "/"} target="_blank" rel="noopener noreferrer" style={{ color: "#0f172a", fontSize: 12.5, fontWeight: 700, textDecoration: "none" }}>
                          {row.title}
                        </a>
                        <Pill color="gray">{row.pageType.replace("_", " ")}</Pill>
                        {row.primaryCategoryName && <Pill color="blue">{row.primaryCategoryName}</Pill>}
                        {row.editableSource && <Pill color="teal">editable</Pill>}
                      </div>
                      <code style={{ display: "block", marginTop: 2, color: "#64748b", fontSize: 11 }}>{row.path}</code>
                      {row.conflictWarning && (
                        <div style={{ marginTop: 4, color: "#b45309", fontSize: 11, fontWeight: 600 }}>
                          ⚠ {row.conflictWarning}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: 10 }}>
                      <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                        <Pill color={row.orphanStatus?.tone || "gray"}>{row.orphanStatus?.label || "Unknown"}</Pill>
                        <Pill color={row.isPublished ? "green" : "gray"}>{row.status}</Pill>
                        {!row.isIndexable && <Pill color="amber">noindex</Pill>}
                        {row.isResolvedOrphan && <Pill color="teal">Resolved</Pill>}
                      </div>
                    </td>
                    <td style={{ padding: 10 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          onClick={() => openPageLinkDetails(row, "incoming")}
                          title="View incoming link details"
                          style={{
                            border: "1px solid #cbd5e1",
                            borderRadius: 6,
                            padding: "4px 8px",
                            background: row.inboundLinks === 0 ? "#fef2f2" : "#f8fafc",
                            color: row.inboundLinks === 0 ? "#b91c1c" : "#0f766e",
                            fontSize: 11.5,
                            fontWeight: 750,
                            cursor: "pointer",
                          }}
                        >
                          {row.inboundLinks} in
                        </button>
                        <button
                          type="button"
                          onClick={() => openPageLinkDetails(row, "outgoing")}
                          title={row.sourceWasScanned ? "View outgoing link details" : "Page outgoing HTML has not been scanned yet"}
                          style={{
                            border: "1px solid #cbd5e1",
                            borderRadius: 6,
                            padding: "4px 8px",
                            background: row.sourceWasScanned ? "#f8fafc" : "#fffbeb",
                            color: row.sourceWasScanned ? "#334155" : "#92400e",
                            fontSize: 11.5,
                            fontWeight: 750,
                            cursor: "pointer",
                          }}
                        >
                          {row.sourceWasScanned ? `${row.outboundLinks ?? 0} out` : "Not scanned"}
                        </button>
                      </div>
                      {row.navFooterLinks > 0 && (
                        <div style={{ marginTop: 3, fontSize: 10.5, color: "#64748b" }}>
                          +{row.navFooterLinks} {row.hasNavLink ? "Nav" : ""}{row.hasNavLink && row.hasFooterLink ? " & " : ""}{row.hasFooterLink ? "Footer" : ""}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: 10 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <Pill color={row.priority === "Critical" ? "red" : row.priority === "High" ? "amber" : row.priority === "Medium" ? "blue" : "gray"}>
                          {row.priority}
                        </Pill>
                        <span style={{ fontSize: 11.5, color: "#334155", fontWeight: 650 }}>
                          {row.availableOpportunities} queued
                        </span>
                      </div>
                      {row.suggestedSourcePages?.length > 0 && (
                        <div style={{ marginTop: 3, fontSize: 11, color: "#64748b", maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          From: {row.suggestedSourcePages.map((s) => s.sourceTitle).join(", ")}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: 10, textAlign: "right" }}>
                      <button
                        type="button"
                        style={{ ...subtleButton, color: "#0f766e", borderColor: "#99f6e4", background: "#f0fdfa" }}
                        disabled={busy || !row.isPublished || !row.isIndexable}
                        onClick={() =>
                          runOrphanOpportunityDiscovery({
                            destinationKeys: [row.key],
                            title: `Incoming Opportunities → ${row.title}`,
                          })
                        }
                      >
                        <Sparkles size={13} />Find Incoming Link Opportunities
                      </button>
                    </td>
                  </tr>
                ))}
                {!pageRows.length && <tr><td colSpan={6} style={{ padding: 25, textAlign: "center", color: "#64748b", fontSize: 13 }}>No pages match these filters.</td></tr>}
              </tbody>
            </table>
          </div>
          <Pager pagination={pagePagination} onPage={setPageNumber} />

          {orphanCoverageReport && (
            <div style={{ marginTop: 18, padding: 15, borderRadius: 10, border: "1px solid #cbd5e1", background: "#f8fafc" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: "#0f172a" }}>Orphan Destination Coverage Report</h3>
                  <p style={{ margin: "2px 0 0", fontSize: 12, color: "#64748b" }}>
                    Mutually exclusive destination readiness across all {orphanCoverageReport.summary?.totalEligiblePublished ?? 0} published eligible pages.
                  </p>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button type="button" style={subtleButton} disabled={orphanCoverageLoading} onClick={loadOrphanCoverageReport}><RefreshCw size={12} />Refresh Report</button>
                  <button type="button" style={subtleButton} onClick={() => setOrphanCoverageReport(null)}>Close</button>
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 8, marginBottom: 12 }}>
                {[
                  { key: "with_valid_opportunities", label: "With valid opportunities", val: orphanCoverageReport.summary?.withValidOpportunities, color: "#15803d" },
                  { key: "requiring_alternative_sources", label: "Requiring alternative sources", val: orphanCoverageReport.summary?.requiringAlternativeSources, color: "#b45309" },
                  { key: "requiring_new_content", label: "Requiring new content", val: orphanCoverageReport.summary?.requiringNewContent, color: "#b91c1c" },
                  { key: "already_resolved", label: "Already resolved", val: orphanCoverageReport.summary?.alreadyResolved, color: "#0f766e" },
                ].map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setOrphanCoverageFilter((curr) => (curr === c.key ? "all" : c.key))}
                    style={{
                      textAlign: "left",
                      padding: "9px 11px",
                      borderRadius: 8,
                      border: `1px solid ${orphanCoverageFilter === c.key ? "#0d9488" : "#e2e8f0"}`,
                      background: orphanCoverageFilter === c.key ? "#f0fdfa" : "#fff",
                      cursor: "pointer",
                    }}
                  >
                    <div style={{ fontSize: 11, color: "#64748b", fontWeight: 650 }}>{c.label}</div>
                    <div style={{ marginTop: 3, fontSize: 18, fontWeight: 850, color: c.color }}>{c.val ?? 0}</div>
                  </button>
                ))}
              </div>
              <div style={{ maxHeight: 340, overflow: "auto", border: "1px solid #e2e8f0", borderRadius: 8, background: "#fff" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, minWidth: 720 }}>
                  <thead>
                    <tr style={{ background: "#f1f5f9", color: "#475569", textAlign: "left" }}>
                      <th style={{ padding: 8 }}>Destination</th>
                      <th style={{ padding: 8 }}>Coverage Status</th>
                      <th style={{ padding: 8 }}>Inbound</th>
                      <th style={{ padding: 8 }}>Valid / Blocked Opps</th>
                      <th style={{ padding: 8, textAlign: "right" }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(orphanCoverageReport.items || [])
                      .filter((it) => orphanCoverageFilter === "all" || it.coverageStatus === orphanCoverageFilter)
                      .slice(0, 120)
                      .map((it) => (
                        <tr key={it.key} style={{ borderTop: "1px solid #e2e8f0" }}>
                          <td style={{ padding: 8 }}>
                            <a href={it.path || "/"} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 700, color: "#0f172a", textDecoration: "none" }}>{it.title}</a>
                            <div style={{ fontSize: 11, color: "#64748b" }}><code>{it.path}</code></div>
                          </td>
                          <td style={{ padding: 8 }}>
                            <Pill color={it.coverageStatus === "already_resolved" ? "teal" : it.coverageStatus === "with_valid_opportunities" ? "green" : it.coverageStatus === "requiring_alternative_sources" ? "amber" : "red"}>
                              {it.coverageStatus.replaceAll("_", " ")}
                            </Pill>
                          </td>
                          <td style={{ padding: 8 }}>{it.inboundLinks}</td>
                          <td style={{ padding: 8 }}>{it.validOpportunitiesCount} valid · {it.blockedOpportunitiesCount} blocked</td>
                          <td style={{ padding: 8, textAlign: "right" }}>
                            {(it.coverageStatus === "requiring_alternative_sources" || it.coverageStatus === "requiring_new_content") && (it.firstBlockedSuggestionId || it.destinationId) && (
                              <button
                                type="button"
                                style={{ ...subtleButton, padding: "4px 9px", fontSize: 11, color: "#0f766e", borderColor: "#99f6e4", background: "#f0fdfa" }}
                                disabled={busy}
                                onClick={() =>
                                  runAlternativeSourceFinder({
                                    suggestionId: it.firstBlockedSuggestionId || null,
                                    destinationId: it.firstBlockedSuggestionId ? null : it.destinationId,
                                    title: `Alternative Sources → ${it.title}`,
                                  })
                                }
                              >
                                <Sparkles size={12} />Find Alternative Sources
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {tab === "clusters" && (
        <TopicClustersTab
          onNotify={notify}
          onFindPageOpportunities={runOrphanOpportunityDiscovery}
          onOpenLinkDetails={openPageLinkDetails}
          onOpenKeywordGenerator={openKeywordGeneratorModal}
          onOpportunitiesGenerated={() => Promise.all([loadDashboard(), loadSuggestions()])}
          onViewCreatedOpportunities={({ categoryId } = {}) => {
            const CLUSTER_TO_TOPIC_MAP = {
              cataract: "cataract",
              retina: "retina",
              glaucoma: "glaucoma",
              cornea: "cornea",
              lasik: "lasik_refractive",
              dry_eye: "dry_eye",
              contact_lens: "contact_lenses",
              pediatric_eye_care: "pediatric_eye",
              squint: "squint_orthoptics",
              diagnostics: "diagnostic_tests",
              doctors: "doctor_profile",
              locations: "hospital_location",
            };
            const mappedTopic = categoryId && CLUSTER_TO_TOPIC_MAP[categoryId] ? CLUSTER_TO_TOPIC_MAP[categoryId] : "all";
            setSuggestionStatus("all_pending");
            setSuggestionTopic(mappedTopic);
            setSuggestionPage(1);
            selectTab("opportunities");
          }}
          globalBusy={busy}
        />
      )}

      {tab === "issues" && (
        <section style={{ ...cardStyle, padding: 18 }}>
          <PanelTitle title="Broken and non-canonical links" description="Issues are refreshed when their source page is scanned." />
          <div style={{ display: "grid", gap: 9 }}>
            {issues.map((issue) => (
              <article key={issue.id} style={{ padding: 13, border: "1px solid #fee2e2", background: "#fffafa", borderRadius: 8 }}>
                <div style={{ display: "flex", gap: 9, alignItems: "center", flexWrap: "wrap" }}>
                  <Pill color="red">{issue.reason.replaceAll("_", " ")}</Pill>
                  <a href={`/${issue.sourcePage.slug}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12.5, color: "#0f766e", fontWeight: 700 }}>{issue.sourcePage.h1Title}</a>
                </div>
                <div style={{ marginTop: 7, color: "#334155", fontSize: 12 }}>Anchor: “{issue.anchorText || "(empty)"}”</div>
                <a href={issue.href} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", marginTop: 5, color: "#b91c1c", fontSize: 11.5, overflowWrap: "anywhere" }}>
                  <code>{issue.href}</code>
                </a>
              </article>
            ))}
            {!issues.length && <div style={{ padding: 25, textAlign: "center", color: "#64748b", fontSize: 13 }}>No broken SEO-page links are currently recorded.</div>}
          </div>
          <Pager pagination={issuePagination} onPage={setIssuePage} />
        </section>
      )}

      {tab === "history" && (
        <section style={{ ...cardStyle, padding: 18 }}>
          <PanelTitle
            title="Change history &amp; rollback"
            description="Rollbacks only proceed when the page content still matches the exact state created by the original operation."
            action={
              <button type="button" style={subtleButton} disabled={busy} onClick={runAppliedLinksAudit}>
                {busy ? <Loader2 size={13} className="adt-spin" /> : <AlertTriangle size={13} />}
                Audit Applied Links (Read-Only)
              </button>
            }
          />
          {appliedAuditReport && (
            <div style={{ marginBottom: 16, padding: 13, borderRadius: 9, border: `1px solid ${appliedAuditReport.flaggedCount ? "#fde68a" : "#99f6e4"}`, background: appliedAuditReport.flaggedCount ? "#fffbeb" : "#f0fdfa" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <strong style={{ fontSize: 13, color: "#0f172a" }}>
                  Read-Only Applied Links Audit: {appliedAuditReport.totalAudited} link(s) checked · {appliedAuditReport.flaggedCount} flagged for manual review
                </strong>
                <button type="button" style={{ border: 0, background: "transparent", color: "#475569", cursor: "pointer", fontSize: 12 }} onClick={() => setAppliedAuditReport(null)}>Close</button>
              </div>
              {appliedAuditReport.categoryBreakdown && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                  <Pill color={appliedAuditReport.categoryBreakdown.anchorMismatch ? "red" : "gray"}>Anchor mismatch: {appliedAuditReport.categoryBreakdown.anchorMismatch}</Pill>
                  <Pill color={appliedAuditReport.categoryBreakdown.specializedDestination ? "amber" : "gray"}>Specialized dest: {appliedAuditReport.categoryBreakdown.specializedDestination}</Pill>
                  <Pill color={appliedAuditReport.categoryBreakdown.duplicateLinks ? "amber" : "gray"}>Duplicate links: {appliedAuditReport.categoryBreakdown.duplicateLinks}</Pill>
                  <Pill color={appliedAuditReport.categoryBreakdown.brokenUrls ? "red" : "gray"}>Broken URLs: {appliedAuditReport.categoryBreakdown.brokenUrls}</Pill>
                  <Pill color={appliedAuditReport.categoryBreakdown.excessiveLinking ? "amber" : "gray"}>Excessive linking: {appliedAuditReport.categoryBreakdown.excessiveLinking}</Pill>
                  <Pill color={appliedAuditReport.categoryBreakdown.irrelevantCrossTopic ? "amber" : "gray"}>Cross-topic: {appliedAuditReport.categoryBreakdown.irrelevantCrossTopic}</Pill>
                </div>
              )}
              {appliedAuditReport.rows?.filter((r) => r.flagged).length > 0 ? (
                <div style={{ marginTop: 8, display: "grid", gap: 6, maxHeight: 260, overflow: "auto" }}>
                  {appliedAuditReport.rows.filter((r) => r.flagged).map((r) => (
                    <div key={r.id} style={{ padding: 9, background: "#fff", borderRadius: 7, border: "1px solid #fde68a", fontSize: 12 }}>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                        <Pill color="red">Flagged ({r.currentScore}/100)</Pill>
                        {(r.issueTags || []).map((tag) => (
                          <Pill key={tag} color="amber">{tag.replaceAll("_", " ")}</Pill>
                        ))}
                        <a href={`/${r.sourceSlug}`} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", fontWeight: 700 }}>{r.sourceTitle}</a>
                        <span>→</span>
                        <a href={r.destinationPath || "#"} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", fontWeight: 700 }}>{r.destinationTitle}</a>
                        <Pill color="gray">{r.sourceTopic} → {r.destinationTopic}</Pill>
                      </div>
                      <div style={{ marginTop: 4, color: "#92400e", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span>Anchor “{r.anchorText}”: {r.reason}</span>
                        {r.auditId ? (
                          <button type="button" style={{ ...subtleButton, padding: "4px 8px", fontSize: 11 }} disabled={busy} onClick={() => rollback(r.auditId)}>
                            <Undo2 size={12} />Undo change (History #{r.auditId})
                          </button>
                        ) : (
                          <span style={{ fontSize: 11, color: "#64748b" }}>Manual review in page editor</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ marginTop: 6, fontSize: 12, color: "#0f766e" }}>All audited applied links passed topic, duplicate, link-limit, and URL checks.</div>
              )}
            </div>
          )}
          <div style={{ display: "grid", gap: 8 }}>
            {audit.map((item) => (
              <div key={item.id} style={{ display: "flex", gap: 12, alignItems: "center", padding: 12, border: "1px solid #e2e8f0", borderRadius: 8, flexWrap: "wrap" }}>
                <div style={{ width: 34, height: 34, borderRadius: 9, background: item.rolledBackAt ? "#f1f5f9" : "#ccfbf1", color: item.rolledBackAt ? "#64748b" : "#0f766e", display: "grid", placeItems: "center" }}><Undo2 size={16} /></div>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ color: "#0f172a", fontSize: 12.5, fontWeight: 750 }}>
                    {item.page?.slug ? (
                      <a href={`/${item.page.slug}`} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", textDecoration: "none" }}>
                        {item.page?.h1Title || `SEO page #${item.sourcePageId}`}
                      </a>
                    ) : (
                      item.page?.h1Title || `SEO page #${item.sourcePageId}`
                    )}
                  </div>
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
              <input type="number" step="0.01" min="0.65" max="0.98" required value={settingsForm.relevanceThreshold} onChange={(event) => setSettingsForm({ ...settingsForm, relevanceThreshold: event.target.value })} style={{ ...inputStyle, marginTop: 5 }} />
              <small style={{ display: "block", marginTop: 4, color: "#94a3b8", fontWeight: 400 }}>Default 0.80 (80/100). Below 80/100 is rejected.</small>
            </label>
            <label style={{ color: "#475569", fontSize: 12, fontWeight: 700 }}>Pages per scan batch
              <input type="number" min="1" max="100" required value={settingsForm.batchSize} onChange={(event) => setSettingsForm({ ...settingsForm, batchSize: event.target.value })} style={{ ...inputStyle, marginTop: 5 }} />
              <small style={{ display: "block", marginTop: 4, color: "#94a3b8", fontWeight: 400 }}>Progress is persisted after each batch and can be resumed.</small>
            </label>
            <label style={{ color: "#475569", fontSize: 12, fontWeight: 700 }}>Low incoming links upper limit
              <input type="number" min="1" max="10" required value={settingsForm.lowIncomingMax} onChange={(event) => setSettingsForm({ ...settingsForm, lowIncomingMax: event.target.value })} style={{ ...inputStyle, marginTop: 5 }} />
              <small style={{ display: "block", marginTop: 4, color: "#94a3b8", fontWeight: 400 }}>Default 2 (pages with 1–{settingsForm.lowIncomingMax} incoming links are Low).</small>
            </label>
            <label style={{ color: "#475569", fontSize: 12, fontWeight: 700 }}>Moderately linked upper limit
              <input type="number" min={Number(settingsForm.lowIncomingMax || 2) + 1} max="30" required value={settingsForm.moderateIncomingMax} onChange={(event) => setSettingsForm({ ...settingsForm, moderateIncomingMax: event.target.value })} style={{ ...inputStyle, marginTop: 5 }} />
              <small style={{ display: "block", marginTop: 4, color: "#94a3b8", fontWeight: 400 }}>Default 5 (above {settingsForm.moderateIncomingMax} incoming links is Well-linked).</small>
            </label>
            <label style={{ color: "#475569", fontSize: 12, fontWeight: 700 }}>High confidence threshold (0–100)
              <input type="number" min="75" max="98" required value={settingsForm.highConfidenceMin} onChange={(event) => setSettingsForm({ ...settingsForm, highConfidenceMin: event.target.value })} style={{ ...inputStyle, marginTop: 5 }} />
              <small style={{ display: "block", marginTop: 4, color: "#94a3b8", fontWeight: 400 }}>Default 90. Suggestions below this go to Manual Review.</small>
            </label>
            <label style={{ color: "#475569", fontSize: 12, fontWeight: 700 }}>Manual review floor (0–100)
              <input type="number" min="65" max={Number(settingsForm.highConfidenceMin || 90)} required value={settingsForm.reviewMin} onChange={(event) => setSettingsForm({ ...settingsForm, reviewMin: event.target.value })} style={{ ...inputStyle, marginTop: 5 }} />
              <small style={{ display: "block", marginTop: 4, color: "#94a3b8", fontWeight: 400 }}>Default 80. Suggestions below {settingsForm.reviewMin} are rejected.</small>
            </label>
          </div>
          <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid #e2e8f0" }}>
            <div style={{ fontSize: 12.5, fontWeight: 800, color: "#0f172a", marginBottom: 10 }}>Relevance Scoring Weights (sum target: 100 pts)</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))", gap: 10 }}>
              {[
                ["wPrimaryTopic", "Primary Topic", 10, 50],
                ["wParagraphContext", "Paragraph Context", 10, 40],
                ["wIntentCompatibility", "Search Intent", 5, 35],
                ["wSourceRelationship", "Source Relation", 0, 25],
                ["wTitleSlugRelevance", "Title & Slug", 0, 25],
              ].map(([key, label, min, max]) => (
                <label key={key} style={{ color: "#475569", fontSize: 11.5, fontWeight: 700 }}>
                  {label}
                  <input type="number" min={min} max={max} required value={settingsForm[key]} onChange={(event) => setSettingsForm({ ...settingsForm, [key]: event.target.value })} style={{ ...inputStyle, marginTop: 4, minHeight: 36 }} />
                </label>
              ))}
            </div>
          </div>
          <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid #e2e8f0" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 10 }}>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: "#0f172a" }}>Content-Length Adaptive Internal Linking Policy</div>
                <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 2 }}>
                  Keep Fixed Limit active by default, review the Dry-Run Capacity Report first, then explicitly enable Adaptive tiers if ready. Existing links are never removed when a page exceeds its limit.
                </div>
              </div>
              <button type="button" style={subtleButton} onClick={runDryRunCapacityReport} disabled={dryRunLoading || busy}>
                {dryRunLoading ? <Loader2 size={14} className="adt-spin" /> : <Activity size={14} />}
                {dryRunLoading ? "Running Dry-Run…" : "Preview Dry-Run Capacity Report"}
              </button>
            </div>

            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 12, padding: 11, borderRadius: 8, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 700, color: "#0f172a", cursor: "pointer" }}>
                <input
                  type="radio"
                  name="capacityMode"
                  checked={settingsForm.capacityMode !== "adaptive"}
                  onChange={() => setSettingsForm({ ...settingsForm, capacityMode: "fixed" })}
                />
                Fixed Limit Mode ({settingsForm.maxLinksPerPage} links/page)
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 700, color: "#0f766e", cursor: "pointer" }}>
                <input
                  type="radio"
                  name="capacityMode"
                  checked={settingsForm.capacityMode === "adaptive"}
                  onChange={() => setSettingsForm({ ...settingsForm, capacityMode: "adaptive" })}
                />
                Adaptive Word-Count Mode (Explicit opt-in)
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 650, color: "#334155", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={Boolean(settingsForm.excludeNonContextualFromLimit)}
                  onChange={(e) => setSettingsForm({ ...settingsForm, excludeNonContextualFromLimit: e.target.checked })}
                />
                Exclude nav, footer, CTA buttons &amp; non-contextual links from capacity
              </label>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))", gap: 8, marginBottom: 12 }}>
              {(settingsForm.adaptiveTiers || DEFAULT_ADAPTIVE_TIERS_UI).map((tier, idx) => (
                <label key={tier.label} style={{ color: "#475569", fontSize: 11, fontWeight: 700 }}>
                  {tier.label}
                  <input
                    type="number"
                    min="1"
                    max="40"
                    value={tier.limit}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setSettingsForm((curr) => ({
                        ...curr,
                        adaptiveTiers: (curr.adaptiveTiers || DEFAULT_ADAPTIVE_TIERS_UI).map((t, i) =>
                          i === idx ? { ...t, limit: Number.isFinite(val) ? val : t.limit } : t
                        ),
                      }));
                    }}
                    style={{ ...inputStyle, marginTop: 4, minHeight: 34 }}
                  />
                </label>
              ))}
            </div>

            <label style={{ display: "block", color: "#475569", fontSize: 12, fontWeight: 700 }}>
              Per-Page Manual Capacity Overrides <span style={{ fontWeight: 400 }}>(one per line: <code>/slug=limit</code>, e.g. <code>/best-retina-specialist-in-moradabad=15</code>)</span>
              <textarea
                rows={3}
                value={settingsForm.perPageOverridesText}
                onChange={(e) => setSettingsForm({ ...settingsForm, perPageOverridesText: e.target.value })}
                placeholder="/best-retina-specialist-in-moradabad=15"
                style={{ ...inputStyle, marginTop: 4, fontFamily: "monospace", fontSize: 11.5 }}
              />
            </label>

            {dryRunReport && (
              <div style={{ marginTop: 14, padding: 12, borderRadius: 9, border: "1px solid #99f6e4", background: "#f0fdfa", display: "grid", gap: 10 }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: "#0f766e" }}>
                  Dry-Run Capacity Report ({dryRunReport.totalEditableSeoPages} editable SEO pages · Avg {dryRunReport.averageWordCount} words · {dryRunReport.totalNonContextualExcluded} non-contextual link(s) excluded)
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 11.5 }}>
                  <Pill color="amber">Fixed Mode: {dryRunReport.fixedMode.pagesWithSpareCapacity}/{dryRunReport.totalEditableSeoPages} pages spare ({dryRunReport.fixedMode.totalSpareSlots} slots)</Pill>
                  <Pill color="green">Adaptive Mode: {dryRunReport.adaptiveMode.pagesWithSpareCapacity}/{dryRunReport.totalEditableSeoPages} pages spare ({dryRunReport.adaptiveMode.totalSpareSlots} slots, +{dryRunReport.adaptiveMode.netAdditionalSpareSlots} new slots)</Pill>
                  <Pill color="gray">Over adaptive limit (untouched): {dryRunReport.adaptiveMode.pagesOverLimitUnchanged}</Pill>
                </div>
                <div style={{ overflowX: "auto", maxHeight: 220, border: "1px solid #cbd5e1", borderRadius: 7, background: "#fff" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
                    <thead>
                      <tr style={{ background: "#f8fafc", color: "#475569", textAlign: "left" }}>
                        <th style={{ padding: 7 }}>SEO Page</th>
                        <th style={{ padding: 7 }}>Words</th>
                        <th style={{ padding: 7 }}>Ctx Links</th>
                        <th style={{ padding: 7 }}>Fixed Limit (Spare)</th>
                        <th style={{ padding: 7 }}>Adaptive Limit (Spare)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(dryRunReport.pages || []).slice(0, 25).map((pg) => (
                        <tr key={pg.id} style={{ borderTop: "1px solid #e2e8f0" }}>
                          <td style={{ padding: 7 }}><code>{pg.path}</code></td>
                          <td style={{ padding: 7 }}>{pg.wordCount}</td>
                          <td style={{ padding: 7 }}>{pg.contextualLinks}{pg.nonContextualLinks ? ` (+${pg.nonContextualLinks} non-ctx)` : ""}</td>
                          <td style={{ padding: 7 }}>{pg.fixedLimit} ({pg.fixedSpare})</td>
                          <td style={{ padding: 7, fontWeight: 700, color: pg.adaptiveSpare > 0 ? "#15803d" : "#64748b" }}>{pg.adaptiveLimit} ({pg.adaptiveSpare}){pg.hasOverride ? " · Override" : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
          <button type="submit" style={{ ...primaryButton, marginTop: 18 }} disabled={busy}><Check size={14} />Save settings</button>
        </form>
      )}

      {linkDetailsModal && (
        <div role="dialog" aria-modal="true" aria-label="Page incoming and outgoing link details" onClick={() => closeLinkDetailsModal()} style={{ position: "fixed", inset: 0, zIndex: 1200, padding: 18, background: "rgba(15,23,42,.56)", display: "grid", placeItems: "center" }}>
          <section
            ref={linkDetailsScrollRef}
            onScroll={(event) => handleModalScroll("linkDetails", event.currentTarget.scrollTop)}
            onClick={(event) => event.stopPropagation()}
            style={{ ...cardStyle, width: "min(1020px, 100%)", maxHeight: "90vh", overflow: "auto", padding: 20 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 12 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, color: "#0f172a" }}>
                  {linkDetailsModal.path ? (
                    <a href={linkDetailsModal.path} target="_blank" rel="noopener noreferrer" style={{ color: "#0f172a", textDecoration: "none" }}>
                      {linkDetailsModal.title}
                    </a>
                  ) : linkDetailsModal.title}
                </h2>
                {linkDetailsModal.path && (
                  <a href={linkDetailsModal.path} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: "#0f766e" }}>
                    <code>{linkDetailsModal.path}</code>
                  </a>
                )}
                {linkDetailsModal.data?.page?.conflictWarning && (
                  <div style={{ marginTop: 6, color: "#b45309", fontSize: 12, fontWeight: 650 }}>
                    ⚠ Conflict detected: {linkDetailsModal.data.page.conflictWarning}
                  </div>
                )}
              </div>
              <button type="button" onClick={() => closeLinkDetailsModal()} style={{ ...subtleButton, padding: 7 }} aria-label="Close link details"><X size={16} /></button>
            </div>

            {linkDetailsModal.loading ? (
              <div style={{ padding: 36, textAlign: "center", color: "#64748b", fontSize: 13 }}>
                <Loader2 size={18} className="adt-spin" style={{ display: "inline", marginRight: 8 }} />Loading link details…
              </div>
            ) : (
              <>
                <div style={{ display: "flex", gap: 8, marginTop: 14, marginBottom: 14 }}>
                  <button
                    type="button"
                    style={linkDetailsModal.activeTab === "incoming" ? primaryButton : subtleButton}
                    onClick={() => {
                      pushNextHistoryRef.current = true;
                      setLinkDetailsModal((prev) => ({ ...prev, activeTab: "incoming" }));
                    }}
                  >
                    Incoming Links ({linkDetailsModal.data?.incomingLinks?.length ?? 0})
                  </button>
                  <button
                    type="button"
                    style={linkDetailsModal.activeTab === "outgoing" ? primaryButton : subtleButton}
                    onClick={() => {
                      pushNextHistoryRef.current = true;
                      setLinkDetailsModal((prev) => ({ ...prev, activeTab: "outgoing" }));
                    }}
                  >
                    Outgoing Links ({linkDetailsModal.data?.outgoingLinks?.length ?? 0})
                  </button>
                </div>

                {linkDetailsModal.activeTab === "incoming" && (
                  <div style={{ overflowX: "auto", border: "1px solid #e2e8f0", borderRadius: 8 }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, minWidth: 680 }}>
                      <thead>
                        <tr style={{ background: "#f8fafc", color: "#475569", textAlign: "left" }}>
                          <th style={{ padding: 9 }}>Source page title</th>
                          <th style={{ padding: 9 }}>Source URL</th>
                          <th style={{ padding: 9 }}>Anchor text</th>
                          <th style={{ padding: 9 }}>Content section</th>
                          <th style={{ padding: 9 }}>Link status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(linkDetailsModal.data?.incomingLinks || []).map((item, idx) => (
                          <tr key={idx} style={{ borderTop: "1px solid #e2e8f0" }}>
                            <td style={{ padding: 9, fontWeight: 700, color: "#0f172a" }}>
                              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                                <span>{item.sourceTitle}</span>
                                <Pill color={item.linkContext === "contextual" ? "teal" : "amber"}>
                                  {item.linkContext === "contextual" ? "Contextual" : item.linkContext}
                                </Pill>
                              </div>
                            </td>
                            <td style={{ padding: 9, color: "#64748b", wordBreak: "break-all" }}>
                              <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e" }}>{item.sourceUrl}</a>
                            </td>
                            <td style={{ padding: 9, color: "#0f172a" }}>“{item.anchorText}”</td>
                            <td style={{ padding: 9, color: "#475569" }}>{item.contentSection}</td>
                            <td style={{ padding: 9 }}>
                              <Pill color={item.isDuplicateEdge ? "amber" : "green"}>{item.linkStatus}</Pill>
                            </td>
                          </tr>
                        ))}
                        {!(linkDetailsModal.data?.incomingLinks || []).length && (
                          <tr><td colSpan={5} style={{ padding: 22, textAlign: "center", color: "#64748b" }}>No incoming links found across scanned sources.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {linkDetailsModal.activeTab === "outgoing" && (
                  <div style={{ overflowX: "auto", border: "1px solid #e2e8f0", borderRadius: 8 }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, minWidth: 680 }}>
                      <thead>
                        <tr style={{ background: "#f8fafc", color: "#475569", textAlign: "left" }}>
                          <th style={{ padding: 9 }}>Destination page title</th>
                          <th style={{ padding: 9 }}>Destination URL</th>
                          <th style={{ padding: 9 }}>Anchor text</th>
                          <th style={{ padding: 9 }}>Content section</th>
                          <th style={{ padding: 9 }}>Destination HTTP status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(linkDetailsModal.data?.outgoingLinks || []).map((item, idx) => (
                          <tr key={idx} style={{ borderTop: "1px solid #e2e8f0" }}>
                            <td style={{ padding: 9, fontWeight: 700, color: "#0f172a" }}>{item.destinationTitle}</td>
                            <td style={{ padding: 9, color: "#64748b", wordBreak: "break-all" }}>
                              <a href={item.destinationUrl} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e" }}>{item.destinationUrl}</a>
                            </td>
                            <td style={{ padding: 9, color: "#0f172a" }}>“{item.anchorText}”</td>
                            <td style={{ padding: 9, color: "#475569" }}>{item.contentSection}</td>
                            <td style={{ padding: 9 }}>
                              <Pill color={item.httpStatus && item.httpStatus >= 400 ? "red" : item.validationStatus === "verified" ? "green" : "amber"}>
                                {item.httpStatus ? `HTTP ${item.httpStatus}` : item.linkStatus}
                              </Pill>
                            </td>
                          </tr>
                        ))}
                        {!(linkDetailsModal.data?.outgoingLinks || []).length && (
                          <tr><td colSpan={5} style={{ padding: 22, textAlign: "center", color: "#64748b" }}>No outgoing links recorded for this page.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {orphanOppsModal && (
        <div role="dialog" aria-modal="true" aria-label="Incoming link opportunities" onClick={() => !busy && closeOrphanOppsModal()} style={{ position: "fixed", inset: 0, zIndex: 1150, padding: 18, background: "rgba(15,23,42,.56)", display: "grid", placeItems: "center" }}>
          <section
            ref={orphanOppsScrollRef}
            onScroll={(event) => handleModalScroll("orphanOpps", event.currentTarget.scrollTop)}
            onClick={(event) => event.stopPropagation()}
            style={{ ...cardStyle, width: "min(1060px, 100%)", maxHeight: "90vh", overflow: "auto", padding: 20 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 12 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, color: "#0f172a" }}>{orphanOppsModal.title}</h2>
                <p style={{ margin: "4px 0 0", color: "#64748b", fontSize: 12 }}>
                  Newly created: <strong>{orphanOppsModal.totalCreated ?? 0}</strong> · Pending editable SEO opportunities: <strong>{orphanOppsModal.suggestions.length}</strong> · Blog paragraph matches: <strong>{orphanOppsModal.blogMatches.length}</strong>
                </p>
              </div>
              <button type="button" onClick={() => !busy && closeOrphanOppsModal()} style={{ ...subtleButton, padding: 7 }} aria-label="Close incoming opportunities"><X size={16} /></button>
            </div>

            {orphanOppsModal.loading ? (
              <div style={{ padding: 36, textAlign: "center", color: "#64748b", fontSize: 13 }}>
                <Loader2 size={18} className="adt-spin" style={{ display: "inline", marginRight: 8 }} />Restoring saved opportunities…
              </div>
            ) : (
              <>
                {orphanOppsModal.destinationSummaries?.some((s) => s.conflictWarning || s.skippedReason) && (
                  <div style={{ marginTop: 12, padding: 11, borderRadius: 8, background: "#fffbeb", border: "1px solid #fde68a", fontSize: 12, color: "#92400e", display: "grid", gap: 4 }}>
                    {orphanOppsModal.destinationSummaries
                      .filter((s) => s.conflictWarning || s.skippedReason)
                      .slice(0, 8)
                      .map((s) => (
                        <div key={s.key}>
                          <strong>{s.title}</strong> ({s.path}): {s.conflictWarning || s.skippedReason}
                        </div>
                      ))}
                  </div>
                )}

                {orphanOppsModal.suggestions.length > 0 && (
                  <div style={{ marginTop: 16 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
                      <h3 style={{ margin: 0, fontSize: 14, color: "#0f172a" }}>Actionable SEO Page Suggestions (Preview &amp; Approve)</h3>
                      <button
                        type="button"
                        style={primaryButton}
                        disabled={busy}
                        onClick={async () => {
                          const ids = orphanOppsModal.suggestions.map((s) => s.id);
                          if (!ids.length) return;
                          const savedModalScroll = orphanOppsScrollRef.current ? orphanOppsScrollRef.current.scrollTop : 0;
                          const savedPageScroll = getPageScrollTop();
                          pendingRestoreRef.current.orphanOppsScroll = savedModalScroll;
                          pendingRestoreRef.current.tabScroll = savedPageScroll;
                          setBusy(true);
                          const appliedIds = new Set();
                          let skippedCount = 0;
                          try {
                            for (let i = 0; i < ids.length; i += 20) {
                              const res = await request(`${API}/suggestions/bulk`, {
                                method: "POST",
                                body: JSON.stringify({ action: "approve", ids: ids.slice(i, i + 20) }),
                              });
                              for (const item of res?.results || []) {
                                if (item.status === "applied") appliedIds.add(item.id);
                                else skippedCount += 1;
                              }
                            }
                            setOrphanOppsModal((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    suggestions: (prev.suggestions || []).filter((s) => !appliedIds.has(s.id)),
                                  }
                                : null
                            );
                            setSelectedSuggestions((current) => current.filter((id) => !appliedIds.has(id)));
                            setPreviewedSuggestions((current) => current.filter((id) => !appliedIds.has(id)));
                            notify(
                              skippedCount > 0
                                ? `Approved ${appliedIds.size} suggestion(s); ${skippedCount} skipped.`
                                : `Approved ${appliedIds.size} incoming suggestion(s).`
                            );
                            await Promise.all([
                              reloadAffectedData(),
                              ...(tabRef.current === "pages" ? [loadPages().catch(() => {})] : []),
                            ]);
                            scheduleTabScrollRestore(savedPageScroll);
                            scheduleModalScrollRestore("orphanOppsScroll", orphanOppsScrollRef, savedModalScroll);
                          } catch (reason) {
                            notify(reason.message, true);
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        <CheckCheck size={14} />Approve All ({orphanOppsModal.suggestions.length})
                      </button>
                    </div>
                    <div style={{ display: "grid", gap: 9 }}>
                      {orphanOppsModal.suggestions.map((sug) => {
                        const sugTarget = getSuggestionTargetDisplay(sug);
                        const sugAnalysis = sug.analysis || null;
                        const sugScore = sugAnalysis?.score ?? Math.round((sug.relevance || 0) * 100);
                        return (
                        <div key={sug.id} style={{ padding: 12, border: "1px solid #e2e8f0", borderRadius: 8, display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                              <Pill color={sugScore >= 90 ? "green" : "amber"}>{sugScore}/100 relevance</Pill>
                              {sugAnalysis?.destinationTopic && <Pill color="gray">{sugAnalysis.destinationTopic.replaceAll("_", " ")}</Pill>}
                              {sugAnalysis?.matchType && <Pill color="blue">{sugAnalysis.matchType.replaceAll("_", " ")}</Pill>}
                              <span style={{ fontSize: 12.5, fontWeight: 700, color: "#0f172a" }}>
                                {sug.sourcePage?.slug ? (
                                  <a href={`/${sug.sourcePage.slug}`} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", textDecoration: "none" }}>
                                    {sug.sourcePage.h1Title}
                                  </a>
                                ) : sug.sourcePage?.h1Title}
                                {" → "}
                                <a href={sugTarget.href} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", textDecoration: "none" }}>
                                  {sugTarget.title}
                                </a>
                              </span>
                            </div>
                            <div style={{ marginTop: 4, fontSize: 12, color: "#64748b" }}>
                              Anchor: “<strong>{sug.anchorText}</strong>” · Matched phrase: <code>{sug.matchedPhrase}</code>
                              {sugTarget.url && (
                                <> · <a href={sugTarget.url} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", textDecoration: "underline" }}>Visit Page</a></>
                              )}
                            </div>
                            {sugAnalysis?.explanation && (
                              <div style={{ marginTop: 4, fontSize: 11.5, color: "#475569" }}>{sugAnalysis.explanation}</div>
                            )}
                          </div>
                          <div style={{ display: "flex", gap: 6 }}>
                            <button type="button" style={subtleButton} onClick={() => openPreview(sug.id)}><FileText size={13} />Preview</button>
                            <button type="button" style={primaryButton} disabled={busy} onClick={() => suggestionAction(sug.id, "approve")}><Check size={13} />Approve</button>
                            <button type="button" style={subtleButton} disabled={busy} onClick={() => suggestionAction(sug.id, "reject")}><X size={13} />Reject</button>
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {orphanOppsModal.blogMatches.length > 0 && (
                  <div style={{ marginTop: 18 }}>
                    <h3 style={{ margin: "0 0 8px", fontSize: 14, color: "#0f172a" }}>Published Blog Paragraph Opportunities (Review &amp; Edit Blog)</h3>
                    <div style={{ display: "grid", gap: 8 }}>
                      {orphanOppsModal.blogMatches.map((bm, i) => (
                        <div key={`${bm.postId}-${i}`} style={{ padding: 12, border: "1px solid #cbd5e1", borderRadius: 8, background: "#f8fafc" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <div style={{ fontSize: 12.5, fontWeight: 700, color: "#0f172a" }}>
                              Blog:{" "}
                              <a href={bm.blogPath || bm.blogUrl} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", textDecoration: "none" }}>
                                {bm.blogTitle}
                              </a>
                              {" → "}
                              <a href={bm.destinationUrl} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", textDecoration: "none" }}>
                                {bm.destinationTitle}
                              </a>
                            </div>
                            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                              <Pill>{Math.round((bm.relevance || 0) * 100)}% relevance</Pill>
                              <Link href={`/admin/blog/${bm.postId}/edit`} target="_blank" rel="noopener noreferrer" style={{ ...subtleButton, textDecoration: "none" }}>
                                Edit Blog Post
                              </Link>
                            </div>
                          </div>
                          <div style={{ marginTop: 4, fontSize: 11.5, color: "#475569" }}>
                            Section: <strong>{bm.sectionName}</strong> · Suggested anchor: “<strong>{bm.anchorText}</strong>”
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {!orphanOppsModal.suggestions.length && !orphanOppsModal.blogMatches.length && (
                  <div style={{ padding: 24, textAlign: "center", color: "#475569", fontSize: 13 }}>
                    <strong>No relevant source paragraph found. Content improvement or a new supporting page may be required.</strong>
                    <div style={{ marginTop: 6, fontSize: 12, color: "#64748b" }}>
                      Orphan priority never overrides semantic relevance or search intent. Add supporting clinical paragraphs on source pages or map exact approved phrases in Keyword Mappings.
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {alternativesModal && (
        <div role="dialog" aria-modal="true" aria-label="Alternative internal linking sources" onClick={() => !busy && setAlternativesModal(null)} style={{ position: "fixed", inset: 0, zIndex: 1220, padding: 18, background: "rgba(15,23,42,.56)", display: "grid", placeItems: "center" }}>
          <section onClick={(event) => event.stopPropagation()} style={{ ...cardStyle, width: "min(1120px, 100%)", maxHeight: "90vh", overflow: "auto", padding: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 12 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, color: "#0f172a" }}>{alternativesModal.title}</h2>
                {!alternativesModal.loading && alternativesModal.summary && (
                  <div style={{ display: "flex", gap: 7, flexWrap: "wrap", marginTop: 8 }}>
                    <Pill color="gray">Destinations checked: {alternativesModal.results?.length ?? 0}</Pill>
                    <Pill color="green">With alternatives: {alternativesModal.summary.destinationsWithAlternatives}</Pill>
                    <Pill color="teal">Editable DB SEO matches: {alternativesModal.summary.editableAlternativesCount}</Pill>
                    <Pill color="blue">Blog / Static read-only matches: {alternativesModal.summary.readOnlyAlternativesCount}</Pill>
                    <Pill color="amber">Content opportunities (no source): {alternativesModal.summary.destinationsNoSuitableSource}</Pill>
                  </div>
                )}
              </div>
              <button type="button" onClick={() => !busy && setAlternativesModal(null)} style={{ ...subtleButton, padding: 7 }} aria-label="Close alternative sources"><X size={16} /></button>
            </div>

            {alternativesModal.loading ? (
              <div style={{ padding: 36, textAlign: "center", color: "#64748b", fontSize: 13 }}>
                <Loader2 size={18} className="adt-spin" style={{ display: "inline", marginRight: 8 }} />
                {alternativesProgress
                  ? `Searching diverse sources for blocked destinations: ${alternativesProgress.processed}/${alternativesProgress.total} (${alternativesProgress.withAlts} found, ${alternativesProgress.contentOpps} content opportunities)…`
                  : "Searching all published SEO pages, blogs, static service pages, and crawled pages…"}
              </div>
            ) : (
              <div style={{ display: "grid", gap: 16, marginTop: 16 }}>
                {(alternativesModal.results || []).map((group) => (
                  <div key={group.destKey} style={{ padding: 14, border: "1px solid #cbd5e1", borderRadius: 10, background: "#f8fafc" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                      <div>
                        <div style={{ fontSize: 14.5, fontWeight: 800, color: "#0f172a" }}>
                          Destination:{" "}
                          <a href={group.destination?.canonicalUrl || group.destination?.path || "#"} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", textDecoration: "underline" }}>
                            {group.destination?.title}
                          </a>
                        </div>
                        <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 2 }}>
                          <code>{group.destination?.path}</code> · Topic: <strong>{group.destination?.topicCluster?.replaceAll("_", " ")}</strong> · Primary KW: <strong>{group.destination?.primaryKeyword}</strong>
                        </div>
                      </div>
                      <Pill color={group.noSuitableSource ? "amber" : "green"}>
                        {group.noSuitableSource ? "Content opportunity — no suitable source found" : `${group.alternatives.length} diverse alternative(s)`}
                      </Pill>
                    </div>

                    {group.blockedItems?.length > 0 && (
                      <div style={{ marginTop: 8, padding: "7px 10px", borderRadius: 7, background: "#fef2f2", border: "1px solid #fecaca", fontSize: 11.5, color: "#991b1b" }}>
                        <strong>Originally blocked ({group.blockedItems.length}):</strong>{" "}
                        {group.blockedItems.slice(0, 3).map((b) => `“${b.anchorText}” on ${b.sourceTitle} (${b.reason})`).join(" · ")}
                      </div>
                    )}

                    {group.alternatives?.length > 0 ? (
                      <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
                        {group.alternatives.map((alt) => (
                          <div key={alt.id} style={{ padding: 12, borderRadius: 8, border: "1px solid #e2e8f0", background: "#fff" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
                              <div>
                                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                                  <Pill color={alt.editable ? "teal" : alt.sourceMode === "db_blog" ? "blue" : "amber"}>
                                    {alt.sourceLabel}
                                  </Pill>
                                  <Pill color={alt.badgeColor || "green"}>{alt.score}/100 ({alt.confidenceBadge})</Pill>
                                  <Pill color="gray">{alt.sourceCurrentLinks}/{alt.sourceMaxLinks} links used</Pill>
                                  <Pill color="blue">{alt.matchType?.replaceAll("_", " ")}</Pill>
                                </div>
                                <div style={{ marginTop: 6, fontSize: 13.5, fontWeight: 750, color: "#0f172a" }}>
                                  <a href={alt.sourceUrl || alt.sourcePath} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", textDecoration: "none" }}>
                                    {alt.sourceTitle}
                                  </a>
                                  {" → "}
                                  <a href={alt.destinationUrl || alt.destinationPath} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", textDecoration: "none" }}>
                                    {alt.destinationTitle}
                                  </a>
                                </div>
                                <div style={{ marginTop: 3, fontSize: 12, color: "#475569" }}>
                                  Section: <strong>{alt.sectionHeading}</strong> · Anchor text: “<strong>{alt.anchorText}</strong>”
                                </div>
                              </div>
                              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                {alt.editable ? (
                                  alt.queuedSuggestionId ? (
                                    <Pill color="green">Queued in Opportunities</Pill>
                                  ) : (
                                    <button type="button" style={primaryButton} disabled={busy} onClick={() => queueEditableAlternative(alt)}>
                                      <Plus size={13} />Queue for Approval
                                    </button>
                                  )
                                ) : (
                                  <>
                                    {alt.manualRecommendation?.editHref && (
                                      <Link href={alt.manualRecommendation.editHref} target="_blank" rel="noopener noreferrer" style={{ ...subtleButton, textDecoration: "none" }}>
                                        Edit Blog Post ↗
                                      </Link>
                                    )}
                                    <button
                                      type="button"
                                      style={subtleButton}
                                      onClick={() => copyAlternativeSnippet(alt.id, alt.manualRecommendation?.snippetHtml || `<a href="${alt.destinationUrl}">${alt.anchorText}</a>`)}
                                    >
                                      {copiedSnippetId === alt.id ? "Copied!" : `Copy ${alt.manualRecommendation?.snippetLabel || "Snippet"}`}
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            <div style={{ marginTop: 7, fontSize: 11.5, color: "#475569", background: "#f8fafc", padding: "6px 9px", borderRadius: 6 }}>
                              <strong>Validation:</strong> {alt.validationReason}
                            </div>

                            {alt.manualRecommendation && (
                              <div style={{ marginTop: 7, fontSize: 11.5, color: "#92400e", background: "#fffbeb", border: "1px solid #fde68a", padding: "7px 9px", borderRadius: 6 }}>
                                <strong>Manual implementation recommendation:</strong> {alt.manualRecommendation.instruction}
                                <div style={{ marginTop: 4 }}><code>{alt.manualRecommendation.snippetHtml}</code></div>
                              </div>
                            )}

                            <div style={{ marginTop: 8, padding: 10, borderRadius: 7, border: "1px solid #e2e8f0", background: "#f8fafc", fontSize: 12.5, lineHeight: 1.6 }} onClick={handlePreviewHtmlClick} className="seo-link-preview seo-link-preview--after" dangerouslySetInnerHTML={{ __html: alt.afterHtml || alt.paragraphPreview }} />
                          </div>
                        ))}
                      </div>
                    ) : group.contentOpportunity ? (
                      <div style={{ marginTop: 10, padding: 12, borderRadius: 8, border: "1px solid #fde68a", background: "#fffbeb", fontSize: 12, color: "#78350f", display: "grid", gap: 6 }}>
                        <div><strong>{group.contentOpportunity.statusLabel}</strong></div>
                        <div><strong>Recommended paragraph addition:</strong> {group.contentOpportunity.recommendedSectionTarget}</div>
                        <div style={{ padding: 9, background: "#fff", borderRadius: 6, border: "1px solid #fde68a", color: "#334155" }}>
                          “{group.contentOpportunity.recommendedParagraph}”
                        </div>
                        <div><strong>Recommended supporting blog topic:</strong> {group.contentOpportunity.recommendedBlogTopic}</div>
                      </div>
                    ) : null}
                  </div>
                ))}
                {!alternativesModal.results?.length && (
                  <div style={{ padding: 24, textAlign: "center", color: "#64748b", fontSize: 13 }}>
                    No blocked opportunities found to search alternatives for.
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {preview && (() => {
        const previewTarget = getSuggestionTargetDisplay(preview.suggestion);
        const sourceHref = preview.suggestion.sourcePage?.slug ? `/${preview.suggestion.sourcePage.slug}` : "#";
        const ra = preview.preview?.relevanceAnalysis || null;
        const pAuth = preview.preview?.authoritative || null;
        const isActionablePreview = ["pending", "needs_review", "invalid", "stale"].includes(preview.suggestion.status);
        const canApprovePreview = isActionablePreview && Boolean(preview.preview?.valid && (pAuth ? pAuth.canApprove : true));
        return (
        <div role="dialog" aria-modal="true" aria-label="Internal link content preview" onClick={() => closePreviewModal()} style={{ position: "fixed", inset: 0, zIndex: 1200, padding: 18, background: "rgba(15,23,42,.56)", display: "grid", placeItems: "center" }}>
          <section
            ref={previewModalScrollRef}
            onScroll={(event) => handleModalScroll("preview", event.currentTarget.scrollTop)}
            onClick={(event) => event.stopPropagation()}
            style={{ ...cardStyle, width: "min(1080px, 100%)", maxHeight: "90vh", overflow: "auto", padding: 20 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 12 }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <h2 style={{ margin: 0, fontSize: 18, color: "#0f172a" }}>Before &amp; after content preview</h2>
                  <Pill color={isActionablePreview ? (pAuth?.badgeColor || "gray") : (preview.suggestion.status === "applied" ? "teal" : "gray")}>
                    {isActionablePreview ? (pAuth?.badgeLabel || preview.suggestion.status.replace("_", " ")) : preview.suggestion.status.replace("_", " ")}
                  </Pill>
                  {(pAuth || ra) && (
                    <Pill color={(pAuth?.score ?? ra?.score ?? 0) >= 90 ? "green" : (pAuth?.score ?? ra?.score ?? 0) >= 80 ? "amber" : "red"}>
                      Score: {pAuth?.score ?? ra?.score ?? 0}/100
                    </Pill>
                  )}
                </div>
                <p style={{ margin: "6px 0 0", color: "#64748b", fontSize: 12, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                  <a href={sourceHref} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", fontWeight: 700, textDecoration: "underline" }}>
                    {preview.suggestion.sourcePage.h1Title}
                  </a>
                  <span>→</span>
                  <a href={previewTarget.href} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", fontWeight: 700, textDecoration: "underline" }}>
                    {previewTarget.title}
                  </a>
                  <a href={sourceHref} target="_blank" rel="noopener noreferrer" style={{ ...subtleButton, padding: "2px 8px", fontSize: 11, textDecoration: "none" }}>
                    Visit Source ↗
                  </a>
                  <a href={previewTarget.url || previewTarget.href} target="_blank" rel="noopener noreferrer" style={{ ...subtleButton, padding: "2px 8px", fontSize: 11, textDecoration: "none" }}>
                    Visit Destination ↗
                  </a>
                  {preview.preview?.sectionName ? <span>· {preview.preview.sectionName}</span> : null}
                  {preview.preview?.paragraphLabel ? <span>({preview.preview.paragraphLabel})</span> : null}
                </p>
                {preview.preview && (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                    <Pill color={preview.preview.matchFound ? "green" : "red"}>
                      {preview.preview.matchFound ? `Anchor: "${preview.suggestion.anchorText}"` : "Keyword not found"}
                    </Pill>
                    <Pill color={preview.preview.destinationValid ? "green" : "red"}>
                      {preview.preview.destinationValid ? "Destination valid" : "Destination invalid"}
                    </Pill>
                    <Pill color={preview.preview.hyperlinkGenerated ? "teal" : "red"}>
                      {preview.preview.hyperlinkGenerated ? "Hyperlink generated" : "No hyperlink"}
                    </Pill>
                    {ra?.matchType && <Pill color="blue">Match: {ra.matchType.replaceAll("_", " ")}</Pill>}
                    {ra?.sourceTopic && <Pill color="gray">Source topic: {ra.sourceTopic.replaceAll("_", " ")}</Pill>}
                    {ra?.destinationTopic && <Pill color="gray">Dest topic: {ra.destinationTopic.replaceAll("_", " ")}</Pill>}
                    {ra?.searchIntentCompatibility && <Pill color={ra.hardRejected ? "red" : "teal"}>{ra.searchIntentCompatibility}</Pill>}
                  </div>
                )}
              </div>
              <button type="button" onClick={() => closePreviewModal()} style={{ ...subtleButton, padding: 7 }} aria-label="Close preview"><X size={16} /></button>
            </div>

            {ra && (
              <div style={{ marginTop: 12, padding: 12, borderRadius: 9, border: "1px solid #e2e8f0", background: "#f8fafc", display: "grid", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, fontSize: 12, color: "#334155" }}>
                  <span><strong>Destination URL:</strong> <a href={previewTarget.url || previewTarget.href} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e" }}><code>{previewTarget.url || previewTarget.href}</code></a></span>
                  <span><strong>Explanation:</strong> {ra.explanation}</span>
                </div>
                {ra.breakdown && (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))", gap: 7 }}>
                    {[
                      ["Primary Topic", ra.breakdown.primaryTopic],
                      ["Paragraph Context", ra.breakdown.paragraphContext],
                      ["Search Intent", ra.breakdown.intentCompatibility],
                      ["Source Relation", ra.breakdown.sourceRelationship],
                      ["Title & Slug", ra.breakdown.titleSlugRelevance],
                    ].map(([label, part]) => (
                      <div key={label} style={{ padding: "6px 9px", borderRadius: 7, background: "#fff", border: "1px solid #e2e8f0" }}>
                        <div style={{ fontSize: 10.5, color: "#64748b", fontWeight: 650 }}>{label}</div>
                        <div style={{ fontSize: 14, fontWeight: 800, color: "#0f172a", marginTop: 2 }}>{part?.score ?? 0} / {part?.max ?? 0}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {preview.preview && !preview.preview.valid && preview.preview.blockingReason && (
              <div role="alert" style={{ marginTop: 12, padding: "9px 12px", borderRadius: 8, border: "1px solid #fecaca", background: "#fef2f2", color: "#991b1b", fontSize: 12.5 }}>
                {preview.preview.blockingReason}
              </div>
            )}
            {preview.preview ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 12, marginTop: 16 }}>
                <div style={{ border: "1px solid #e2e8f0", borderRadius: 9, overflow: "hidden" }}>
                  <div style={{ padding: "9px 12px", background: "#f8fafc", color: "#475569", fontSize: 12, fontWeight: 800 }}>Before (Original)</div>
                  <div onClick={handlePreviewHtmlClick} className="seo-link-preview seo-link-preview--before" style={{ maxHeight: 380, overflow: "auto", padding: 14, color: "#334155", fontSize: 13, lineHeight: 1.7 }} dangerouslySetInnerHTML={{ __html: preview.preview.beforeHtml || "<em>Content unavailable.</em>" }} />
                </div>
                <div style={{ border: "1px solid #e2e8f0", borderRadius: 9, overflow: "hidden" }}>
                  <div style={{ padding: "9px 12px", background: "#f0fdfa", color: "#0f766e", fontSize: 12, fontWeight: 800 }}>After (With inserted link)</div>
                  <div onClick={handlePreviewHtmlClick} className="seo-link-preview seo-link-preview--after" style={{ maxHeight: 380, overflow: "auto", padding: 14, color: "#334155", fontSize: 13, lineHeight: 1.7 }} dangerouslySetInnerHTML={{ __html: preview.preview.afterHtml || "<em style='color:#94a3b8'>No hyperlink generated.</em>" }} />
                </div>
              </div>
            ) : <p style={{ padding: 14, color: "#b91c1c" }}>This content changed after scanning, or the destination is no longer eligible. Run a fresh scan.</p>}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap", marginTop: 16 }}>
              <button type="button" style={subtleButton} onClick={() => closePreviewModal()}>Close preview</button>
              {isActionablePreview && (
                <>
                  <button
                    type="button"
                    style={subtleButton}
                    onClick={() => {
                      startEditingSuggestion(preview.suggestion);
                      setOrphanOppsModal(null);
                      setOrphanOppsContext(null);
                      closePreviewModal(false);
                      selectTab("opportunities");
                    }}
                  >
                    <Settings2 size={14} />Edit suggestion
                  </button>
                  <button
                    type="button"
                    style={subtleButton}
                    disabled={busy}
                    onClick={() => suggestionAction(preview.suggestion.id, "reject", { openNext: true })}
                  >
                    <X size={14} />Reject &amp; Next
                  </button>
                  <button
                    type="button"
                    style={{ ...primaryButton, opacity: (busy || !canApprovePreview) ? 0.55 : 1, cursor: (busy || !canApprovePreview) ? "not-allowed" : "pointer" }}
                    disabled={busy || !canApprovePreview}
                    onClick={() => suggestionAction(preview.suggestion.id, "approve", { openNext: true })}
                  >
                    <CheckCheck size={14} />Approve &amp; Next
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
        );
      })()}

      {importModalOpen && (
        <div role="dialog" aria-modal="true" aria-label="Import keyword mappings from Excel or CSV" onClick={() => { if (!importBusy) { pushNextHistoryRef.current = true; setImportModalOpen(false); } }} style={{ position: "fixed", inset: 0, zIndex: 1200, padding: 18, background: "rgba(15,23,42,.56)", display: "grid", placeItems: "center" }}>
          <section
            ref={importModalScrollRef}
            onScroll={(event) => handleModalScroll("import", event.currentTarget.scrollTop)}
            onClick={(event) => event.stopPropagation()}
            style={{ ...cardStyle, width: "min(1080px, 100%)", maxHeight: "90vh", overflow: "auto", padding: 20 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 12 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, color: "#0f172a" }}>Bulk Import Keyword Mappings (Excel / CSV)</h2>
                <p style={{ margin: "4px 0 0", color: "#64748b", fontSize: 12 }}>
                  Columns: <code>keyword</code>, <code>anchor_variations</code> (comma-separated), <code>category</code>, <code>destination_url</code>. Destinations resolve against the unified registry.
                </p>
              </div>
              <button type="button" onClick={() => { if (!importBusy) { pushNextHistoryRef.current = true; setImportModalOpen(false); } }} style={{ ...subtleButton, padding: 7 }} aria-label="Close import modal"><X size={16} /></button>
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
                  <button type="button" style={subtleButton} disabled={importBusy} onClick={() => { pushNextHistoryRef.current = true; setImportModalOpen(false); }}>Cancel</button>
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
      {kwGenModalOpen && (
        <div role="dialog" aria-modal="true" aria-label="Auto Generate Missing Keyword Rules" onClick={() => { if (!kwGenCommitBusy) setKwGenModalOpen(false); }} style={{ position: "fixed", inset: 0, zIndex: 1250, padding: 18, background: "rgba(15,23,42,.56)", display: "grid", placeItems: "center" }}>
          <section onClick={(e) => e.stopPropagation()} style={{ ...cardStyle, width: "min(1100px, 100%)", maxHeight: "92vh", overflow: "auto", padding: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 12, marginBottom: 14 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, color: "#0f172a" }}>
                  Auto-Generate Missing Keyword Rules {kwGenCategoryLabel ? `— ${kwGenCategoryLabel}` : ""}
                </h2>
                <p style={{ margin: "4px 0 0", color: "#64748b", fontSize: 12.5 }}>
                  Generates specific, collision-checked keyword candidates from existing page titles, slugs, headings, and topic clusters. Existing manual rules are never overwritten.
                </p>
              </div>
              <button type="button" onClick={() => { if (!kwGenCommitBusy) setKwGenModalOpen(false); }} style={{ ...subtleButton, padding: 7 }} aria-label="Close keyword generator"><X size={16} /></button>
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", padding: 12, borderRadius: 8, background: "#f8fafc", border: "1px solid #e2e8f0", marginBottom: 12 }}>
              <select
                value={kwGenScope}
                onChange={(e) => setKwGenScope(e.target.value)}
                style={{ ...inputStyle, width: "auto", minWidth: 210 }}
              >
                <option value="missing_all">All destinations missing rules</option>
                <option value="orphans">Orphan pages missing rules</option>
                <option value="category">Selected medical category</option>
              </select>
              {kwGenScope === "category" && (
                <select
                  value={kwGenCategoryIds[0] || ""}
                  onChange={(e) => {
                    const id = e.target.value;
                    setKwGenCategoryIds(id ? [id] : []);
                    setKwGenCategoryLabel(kwGenCategories.find((c) => c.id === id)?.name || "");
                  }}
                  style={{ ...inputStyle, width: "auto", minWidth: 190 }}
                >
                  <option value="">All / Pick category…</option>
                  {kwGenCategories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.missingKeywordRules ?? c.totalPublishedPages} missing)</option>
                  ))}
                </select>
              )}
              <button type="button" style={primaryButton} disabled={kwGenLoading} onClick={() => runKeywordGeneratorPreview()}>
                {kwGenLoading ? <Loader2 size={14} className="adt-spin" /> : <Sparkles size={14} />}
                {kwGenLoading ? "Generating…" : "Refresh Preview"}
              </button>
              {kwGenPreview?.candidates?.length > 0 && (
                <button type="button" style={subtleButton} onClick={() => exportGeneratedRules("xlsx")}>
                  <Download size={14} />Export Queue (.xlsx)
                </button>
              )}
            </div>

            {kwGenLoading && !kwGenPreview && (
              <div style={{ padding: 36, textAlign: "center", color: "#64748b", fontSize: 13 }}>
                <Loader2 size={18} className="adt-spin" style={{ display: "inline", marginRight: 8 }} />Analyzing destinations and checking keyword collisions…
              </div>
            )}

            {kwGenPreview && (
              <>
                <div style={{ display: "grid", gap: 6, padding: 10, borderRadius: 9, background: "#f8fafc", border: "1px solid #e2e8f0", marginBottom: 10 }}>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <Pill color="gray">Pages reported missing: {kwGenPreview.pagesReportedMissing ?? kwGenPreview.counts?.pagesReportedMissing ?? 0}</Pill>
                    <Pill color="gray">Pages checked: {kwGenPreview.counts?.pagesChecked ?? kwGenPreview.targetsChecked ?? 0}</Pill>
                    <Pill color="teal">Candidates generated: {kwGenPreview.counts?.candidatesGenerated ?? kwGenPreview.counts?.totalCandidates ?? 0}</Pill>
                    <Pill color="blue">Canonical aliases skipped: {kwGenPreview.counts?.excludedCanonicalAliases ?? kwGenPreview.canonicalAliasesExcluded ?? 0}</Pill>
                    <Pill color="gray">Already mapped excluded: {kwGenPreview.counts?.excludedAlreadyMapped ?? 0}</Pill>
                    <Pill color="amber">Needs-review excluded: {kwGenPreview.counts?.excludedNeedsReview ?? 0}</Pill>
                    <Pill color="gray">
                      Other exclusions: {(kwGenPreview.counts?.excludedUtility ?? 0) + (kwGenPreview.counts?.excludedOther ?? 0)}
                    </Pill>
                    {(kwGenPreview.excludedPages?.length > 0 || kwGenPreview.skipped?.length > 0) && (
                      <button
                        type="button"
                        style={{ ...subtleButton, padding: "4px 9px", fontSize: 11.5 }}
                        onClick={() => setKwGenShowExcluded((v) => !v)}
                      >
                        {kwGenShowExcluded ? "Hide Excluded Pages" : `Inspect Excluded Pages (${(kwGenPreview.excludedPages || kwGenPreview.skipped || []).length})`}
                      </button>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <Pill color="green">Ready to activate: {kwGenPreview.counts?.readyToActivate ?? kwGenPreview.counts?.valid ?? 0}</Pill>
                    <Pill color="amber">Manual review: {kwGenPreview.counts?.manualReviewRequired ?? 0}</Pill>
                    <Pill color="red">Blocked: {kwGenPreview.counts?.blocked ?? 0}</Pill>
                    <Pill color="amber">Semantic review flag: {kwGenPreview.counts?.potentialSemanticConflicts ?? 0}</Pill>
                    <Pill color="red">Exact KW conflicts: {kwGenPreview.counts?.exactKeywordConflicts ?? 0}</Pill>
                    <Pill color="amber">Variation conflicts: {kwGenPreview.counts?.anchorVariationConflicts ?? 0}</Pill>
                    <Pill color="red">Canonical conflicts: {kwGenPreview.counts?.canonicalConflicts ?? 0}</Pill>
                    <Pill color="red">Primary intent: {kwGenPreview.counts?.incorrectPrimaryIntent ?? 0}</Pill>
                    <Pill color="amber">Category mismatch: {kwGenPreview.counts?.categoryMismatch ?? 0}</Pill>
                    <span style={{ fontSize: 11, color: "#64748b" }}>
                      Candidate partition: {(kwGenPreview.counts?.readyToActivate ?? 0) + (kwGenPreview.counts?.manualReviewRequired ?? 0) + (kwGenPreview.counts?.blocked ?? 0)} / {kwGenPreview.counts?.candidatesGenerated ?? kwGenPreview.counts?.totalCandidates ?? 0} (Semantic review overlaps Manual review/Blocked; not double-counted).
                    </span>
                  </div>
                </div>

                {kwGenShowExcluded && (kwGenPreview.excludedPages || kwGenPreview.skipped || []).length > 0 && (
                  <div style={{ maxHeight: 220, overflow: "auto", border: "1px solid #cbd5e1", borderRadius: 9, marginBottom: 10, background: "#fff" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
                      <thead>
                        <tr style={{ background: "#f1f5f9", color: "#334155", textAlign: "left" }}>
                          <th style={{ padding: 7 }}>Page Path</th>
                          <th style={{ padding: 7 }}>Title</th>
                          <th style={{ padding: 7 }}>Exclusion Outcome</th>
                          <th style={{ padding: 7 }}>Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(kwGenPreview.excludedPages || kwGenPreview.skipped || []).map((ex, i) => (
                          <tr key={`${ex.path}-${i}`} style={{ borderTop: "1px solid #e2e8f0" }}>
                            <td style={{ padding: 7 }}>
                              <a href={ex.path} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", fontWeight: 700 }}>
                                <code>{ex.path}</code>
                              </a>
                            </td>
                            <td style={{ padding: 7 }}>{ex.title || "—"}</td>
                            <td style={{ padding: 7 }}>
                              <Pill color={ex.outcome === "excludedCanonicalAliases" ? "blue" : ex.outcome === "excludedNeedsReview" ? "amber" : "gray"}>
                                {ex.outcome || "excluded"}
                              </Pill>
                            </td>
                            <td style={{ padding: 7, color: "#475569" }}>{ex.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <input
                      value={kwGenSearch}
                      onChange={(e) => setKwGenSearch(e.target.value)}
                      placeholder="Filter keywords, variations, URLs, or conflicts…"
                      style={{ ...inputStyle, width: 240 }}
                    />
                    <select value={kwGenFilter} onChange={(e) => setKwGenFilter(e.target.value)} style={{ ...inputStyle, width: "auto" }}>
                      <option value="all">All candidates ({kwGenPreview.candidates?.length ?? 0})</option>
                      <option value="valid">Ready to activate ({kwGenPreview.counts?.readyToActivate ?? kwGenPreview.counts?.valid ?? 0})</option>
                      <option value="exact_keyword_conflict">Exact keyword conflicts ({kwGenPreview.counts?.exactKeywordConflicts ?? 0})</option>
                      <option value="anchor_variation_conflict">Anchor variation conflicts ({kwGenPreview.counts?.anchorVariationConflicts ?? 0})</option>
                      <option value="potential_semantic_conflict">Potential semantic conflicts ({kwGenPreview.counts?.potentialSemanticConflicts ?? 0})</option>
                      <option value="canonical_conflict">Canonical conflicts ({kwGenPreview.counts?.canonicalConflicts ?? 0})</option>
                      <option value="incorrect_primary_intent">Incorrect primary intent ({kwGenPreview.counts?.incorrectPrimaryIntent ?? 0})</option>
                      <option value="category_mismatch">Category mismatch ({kwGenPreview.counts?.categoryMismatch ?? 0})</option>
                      <option value="manual_review_required">Manual review required ({kwGenPreview.counts?.manualReviewRequired ?? 0})</option>
                      <option value="blocked">Blocked ({kwGenPreview.counts?.blocked ?? 0})</option>
                      <option value="duplicate">Duplicates ({kwGenPreview.counts?.duplicate ?? 0})</option>
                    </select>
                    <button
                      type="button"
                      style={subtleButton}
                      disabled={kwGenRevalidating || kwGenCommitBusy}
                      onClick={() => revalidateKeywordQueue(kwGenPreview.candidates)}
                    >
                      {kwGenRevalidating ? <Loader2 size={13} className="adt-spin" /> : <RefreshCw size={13} />}
                      {kwGenRevalidating ? "Revalidating…" : "Revalidate Queue"}
                    </button>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, color: "#475569" }}>
                      <input type="checkbox" checked={kwGenAllowConflicts} onChange={(e) => setKwGenAllowConflicts(e.target.checked)} />
                      Allow semantic review rows
                    </label>
                    <button
                      type="button"
                      style={subtleButton}
                      disabled={kwGenRevalidating || kwGenCommitBusy}
                      onClick={() =>
                        setKwGenPreview((curr) => ({
                          ...curr,
                          candidates: (curr.candidates || []).map((c) => ({ ...c, approved: Boolean(c.activationEligible) })),
                        }))
                      }
                    >
                      Select All Valid
                    </button>
                    <button
                      type="button"
                      style={subtleButton}
                      disabled={kwGenRevalidating || kwGenCommitBusy}
                      onClick={() =>
                        setKwGenPreview((curr) => ({
                          ...curr,
                          candidates: (curr.candidates || []).map((c) => ({ ...c, approved: false })),
                        }))
                      }
                    >
                      Deselect All
                    </button>
                  </div>
                </div>

                <div style={{ maxHeight: 410, overflow: "auto", border: "1px solid #e2e8f0", borderRadius: 9 }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, minWidth: 1080 }}>
                    <thead>
                      <tr style={{ background: "#f8fafc", color: "#475569", textAlign: "left" }}>
                        <th style={{ padding: 8, width: 32 }}>Pick</th>
                        <th style={{ padding: 8, minWidth: 200 }}>Keyword (Editable)</th>
                        <th style={{ padding: 8, minWidth: 270 }}>Anchor Variations (Click × to remove)</th>
                        <th style={{ padding: 8, minWidth: 135 }}>Type &amp; Rule Cat</th>
                        <th style={{ padding: 8, minWidth: 220 }}>Destination &amp; Topics</th>
                        <th style={{ padding: 8, minWidth: 250 }}>Validation, Conflicts &amp; Ownership</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(kwGenPreview.candidates || [])
                        .filter((c) => {
                          if (kwGenFilter === "valid" && !c.activationEligible) return false;
                          else if (kwGenFilter === "exact_keyword_conflict" && !(c.exactKeywordConflicts?.length > 0)) return false;
                          else if (kwGenFilter === "anchor_variation_conflict" && !(c.anchorVariationConflicts?.length > 0)) return false;
                          else if (kwGenFilter === "potential_semantic_conflict" && !(c.potentialSemanticConflicts?.length > 0)) return false;
                          else if (kwGenFilter === "canonical_conflict" && c.validationStatus !== "canonical_conflict") return false;
                          else if (kwGenFilter === "incorrect_primary_intent" && c.validationStatus !== "incorrect_primary_intent") return false;
                          else if (kwGenFilter === "category_mismatch" && c.validationStatus !== "category_mismatch") return false;
                          else if (kwGenFilter === "manual_review_required" && !c.manualReviewRequired) return false;
                          else if (kwGenFilter === "blocked" && !c.isBlocked) return false;
                          else if (kwGenFilter === "duplicate" && c.validationStatus !== "duplicate") return false;

                          if (kwGenSearch.trim()) {
                            const hay = [
                              c.keyword,
                              c.anchorVariationsRaw,
                              c.destinationTitle,
                              c.destinationPath,
                              c.destinationType,
                              c.primaryTopic,
                              c.topicClusterName,
                              ...(c.conflictingPhrases || []),
                              c.blockingReason || "",
                            ]
                              .join(" ")
                              .toLowerCase();
                            if (!hay.includes(kwGenSearch.trim().toLowerCase())) return false;
                          }
                          return true;
                        })
                        .map((row) => {
                          const selectable = Boolean(
                            row.activationEligible ||
                              (kwGenAllowConflicts && row.validationStatus === "potential_semantic_conflict" && !row.isBlocked)
                          );
                          const conflictPhraseSet = new Set(
                            (row.conflictingPhrases || []).map((p) => String(p).trim().toLowerCase().replace(/[^a-z0-9\s]+/g, " ").replace(/\s+/g, " ").trim())
                          );
                          const statusColor = row.activationEligible
                            ? "green"
                            : row.validationStatus === "potential_semantic_conflict"
                            ? "amber"
                            : row.isBlocked
                            ? "red"
                            : "amber";
                          return (
                            <tr key={`${row.rowNumber}-${row.destinationPath}`} style={{ borderTop: "1px solid #e2e8f0", verticalAlign: "top" }}>
                              <td style={{ padding: 8 }}>
                                <input
                                  type="checkbox"
                                  disabled={!selectable || kwGenCommitBusy || kwGenRevalidating}
                                  checked={Boolean(row.approved && selectable)}
                                  onChange={(e) => updateCandidateRowLocal(row.rowNumber, { approved: e.target.checked })}
                                />
                              </td>
                              <td style={{ padding: 8 }}>
                                <input
                                  value={row.keyword}
                                  disabled={kwGenCommitBusy}
                                  onChange={(e) => updateCandidateRowLocal(row.rowNumber, { keyword: e.target.value })}
                                  onBlur={() => revalidateKeywordQueue(kwGenPreview.candidates)}
                                  style={{ ...inputStyle, minHeight: 32, padding: "5px 8px", fontSize: 12 }}
                                />
                                {row.originalKeyword && row.originalKeyword.toLowerCase() !== String(row.keyword || "").toLowerCase() && (
                                  <div style={{ marginTop: 3, fontSize: 10.5, color: "#64748b" }}>
                                    Original: {row.originalKeyword}
                                  </div>
                                )}
                              </td>
                              <td style={{ padding: 8 }}>
                                <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 5 }}>
                                  {(row.anchorVariations || []).map((variation) => {
                                    const vNorm = String(variation).trim().toLowerCase().replace(/[^a-z0-9\s]+/g, " ").replace(/\s+/g, " ").trim();
                                    const isConflicting = conflictPhraseSet.has(vNorm);
                                    return (
                                      <span
                                        key={variation}
                                        style={{
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: 4,
                                          padding: "2px 7px",
                                          borderRadius: 999,
                                          fontSize: 11,
                                          background: isConflicting ? "#fef2f2" : "#f1f5f9",
                                          color: isConflicting ? "#b91c1c" : "#334155",
                                          border: `1px solid ${isConflicting ? "#fca5a5" : "#cbd5e1"}`,
                                        }}
                                        title={isConflicting ? "Conflicting variation — click × to remove" : variation}
                                      >
                                        <span>{variation}</span>
                                        <button
                                          type="button"
                                          disabled={kwGenCommitBusy || kwGenRevalidating}
                                          onClick={() => {
                                            const remaining = (row.anchorVariations || []).filter((item) => item !== variation);
                                            updateCandidateRowLocal(
                                              row.rowNumber,
                                              { anchorVariations: remaining, anchorVariationsRaw: remaining.join(", ") },
                                              { revalidateAfter: true }
                                            );
                                          }}
                                          aria-label={`Remove ${variation}`}
                                          style={{
                                            border: "none",
                                            background: "transparent",
                                            color: isConflicting ? "#b91c1c" : "#64748b",
                                            cursor: "pointer",
                                            padding: 0,
                                            lineHeight: 1,
                                            fontWeight: 800,
                                          }}
                                        >
                                          ×
                                        </button>
                                      </span>
                                    );
                                  })}
                                </div>
                                <input
                                  value={row.anchorVariationsRaw}
                                  disabled={kwGenCommitBusy}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    const arr = raw.split(",").map((s) => s.trim()).filter(Boolean);
                                    updateCandidateRowLocal(row.rowNumber, { anchorVariationsRaw: raw, anchorVariations: arr });
                                  }}
                                  onBlur={() => revalidateKeywordQueue(kwGenPreview.candidates)}
                                  placeholder="Comma-separated variations"
                                  style={{ ...inputStyle, minHeight: 28, padding: "4px 7px", fontSize: 11 }}
                                />
                              </td>
                              <td style={{ padding: 8 }}>
                                <div style={{ marginBottom: 4 }}>
                                  <Pill color={row.destinationType === "blog" ? "teal" : row.destinationType === "service" ? "green" : "gray"}>
                                    {row.destinationType || "seo_page"}
                                  </Pill>
                                </div>
                                <select
                                  value={row.category}
                                  disabled={kwGenCommitBusy}
                                  onChange={(e) => updateCandidateRowLocal(row.rowNumber, { category: e.target.value })}
                                  style={{ ...inputStyle, minHeight: 30, padding: "4px 6px", width: 110, fontSize: 11.5 }}
                                >
                                  <option value="category">category</option>
                                  <option value="service">service</option>
                                  <option value="location">location</option>
                                </select>
                              </td>
                              <td style={{ padding: 8 }}>
                                <div style={{ fontWeight: 700, color: "#0f172a" }}>{row.destinationTitle}</div>
                                <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap", marginTop: 3 }}>
                                  <code style={{ fontSize: 11, color: "#0f766e" }}>{row.destinationPath}</code>
                                  <Pill color="teal">{row.primaryTopic || row.topicClusterName}</Pill>
                                  {row.isOrphan && <Pill color="red">Orphan</Pill>}
                                </div>
                                {(row.secondaryTopics?.length > 0) && (
                                  <div style={{ marginTop: 3, fontSize: 10.5, color: "#64748b" }}>
                                    Secondary: {row.secondaryTopics.join(", ")}
                                  </div>
                                )}
                                {row.canonicalUrl && !row.canonicalUrl.endsWith(row.destinationPath) && (
                                  <div style={{ marginTop: 2, fontSize: 10.5, color: "#b91c1c" }}>
                                    Canonical: {row.canonicalUrl}
                                  </div>
                                )}
                              </td>
                              <td style={{ padding: 8 }}>
                                <div style={{ display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap" }}>
                                  <Pill color={statusColor}>{row.validationStatus || row.status}</Pill>
                                  {row.activationEligible && <Pill color="green">eligible</Pill>}
                                  {row.manualReviewRequired && <Pill color="amber">review</Pill>}
                                </div>
                                {row.blockingReason && (
                                  <div style={{ marginTop: 4, fontSize: 11, color: row.isBlocked ? "#b91c1c" : "#92400e", lineHeight: 1.35 }}>
                                    {row.blockingReason}
                                  </div>
                                )}
                                {(row.competingDestinations?.length > 0) && (
                                  <div style={{ marginTop: 4, fontSize: 10.5, color: "#475569", background: "#f8fafc", padding: "4px 6px", borderRadius: 6, border: "1px solid #e2e8f0" }}>
                                    <strong>Competing ({row.competingDestinations.length}):</strong>{" "}
                                    {row.competingDestinations
                                      .slice(0, 3)
                                      .map((c) => `${c.path} [${c.conflictType}${c.ownershipScore != null ? ` · score ${c.ownershipScore}` : ""}]`)
                                      .join("; ")}
                                    {row.competingDestinations.length > 3 ? ` +${row.competingDestinations.length - 3} more` : ""}
                                  </div>
                                )}
                                {row.preferredOwner?.reason && (
                                  <div style={{ marginTop: 3, fontSize: 10.5, color: "#0f766e" }}>
                                    <strong>Owner:</strong> {row.preferredOwner.reason}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
                  <div style={{ fontSize: 11.5, color: "#64748b" }}>
                    Server revalidates every row before saving · conflicting or blocked rows are never activated.
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button type="button" style={subtleButton} disabled={kwGenCommitBusy} onClick={() => setKwGenModalOpen(false)}>Cancel</button>
                    <button
                      type="button"
                      style={primaryButton}
                      disabled={
                        kwGenCommitBusy ||
                        kwGenRevalidating ||
                        !kwGenPreview.candidates?.some(
                          (c) =>
                            c.approved &&
                            (c.activationEligible ||
                              (kwGenAllowConflicts && c.validationStatus === "potential_semantic_conflict" && !c.isBlocked))
                        )
                      }
                      onClick={commitGeneratedRules}
                    >
                      {kwGenCommitBusy ? <Loader2 size={14} className="adt-spin" /> : <CheckCheck size={14} />}
                      {kwGenCommitBusy
                        ? "Saving…"
                        : `Activate Selected (${
                            kwGenPreview.candidates.filter(
                              (c) =>
                                c.approved &&
                                (c.activationEligible ||
                                  (kwGenAllowConflicts && c.validationStatus === "potential_semantic_conflict" && !c.isBlocked))
                            ).length
                          })`}
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
