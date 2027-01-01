"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileText,
  FolderTree,
  GitMerge,
  Globe,
  Loader2,
  MapPin,
  Network,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Stethoscope,
  X,
} from "lucide-react";

const API = "/api/admin/internal-links";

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
  gap: 6,
  border: "1px solid #0f766e",
  borderRadius: 7,
  padding: "8px 12px",
  background: "#0d9488",
  color: "#fff",
  fontSize: 12.5,
  fontWeight: 700,
  cursor: "pointer",
};
const subtleButton = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 5,
  border: "1px solid #cbd5e1",
  borderRadius: 7,
  padding: "7px 10px",
  background: "#fff",
  color: "#334155",
  fontSize: 12,
  fontWeight: 650,
  cursor: "pointer",
};
const inputStyle = {
  width: "100%",
  minHeight: 38,
  border: "1px solid #cbd5e1",
  borderRadius: 7,
  padding: "7px 10px",
  color: "#0f172a",
  background: "#fff",
  fontSize: 12.5,
};

function Pill({ children, color = "teal" }) {
  const styles = {
    teal: { background: "#ccfbf1", color: "#0f766e" },
    green: { background: "#dcfce7", color: "#15803d" },
    amber: { background: "#fef3c7", color: "#92400e" },
    red: { background: "#fee2e2", color: "#b91c1c" },
    blue: { background: "#dbeafe", color: "#1d4ed8" },
    violet: { background: "#ede9fe", color: "#6d28d9" },
    gray: { background: "#f1f5f9", color: "#475569" },
  };
  return (
    <span style={{ ...(styles[color] || styles.gray), display: "inline-flex", alignItems: "center", borderRadius: 999, padding: "2px 8px", fontSize: 11, fontWeight: 750 }}>
      {children}
    </span>
  );
}

async function req(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}

export default function TopicClustersTab({
  onNotify,
  onFindPageOpportunities,
  onOpenLinkDetails,
  onOpenKeywordGenerator,
  onOpportunitiesGenerated,
  onViewCreatedOpportunities,
  globalBusy,
}) {
  const [subTab, setSubTab] = useState("categories"); // categories | pages | map | diagnostics
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [data, setData] = useState(null);
  const [diagnostics, setDiagnostics] = useState(null);
  const [catFilter, setCatFilter] = useState("all");
  const [subcatFilter, setSubcatFilter] = useState("all");
  const [pageTypeFilter, setPageTypeFilter] = useState("all");
  const [orphanFilter, setOrphanFilter] = useState("all");
  const [intentFilter, setIntentFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [committedSearch, setCommittedSearch] = useState("");
  const [pageNum, setPageNum] = useState(1);

  const [selectedPaths, setSelectedPaths] = useState([]);
  const [bulkCatId, setBulkCatId] = useState("");
  const [bulkSubcat, setBulkSubcat] = useState("");

  // Modals & forms
  const [catModal, setCatModal] = useState(null); // { mode: 'create'|'edit', id?, name, description, color, subcategoriesText }
  const [subcatModal, setSubcatModal] = useState(null); // { categoryId, subcategoryName }
  const [mergeModal, setMergeModal] = useState(null); // { sourceCategoryId, targetCategoryId }
  const [pillarModal, setPillarModal] = useState(null); // { categoryId, categoryName, currentPath, search }
  const [assignModal, setAssignModal] = useState(null); // page object editing multi-dimensional assignment
  const [catSourcesModal, setCatSourcesModal] = useState(null);
  const [catProgress, setCatProgress] = useState(null);

  // Cluster Map state
  const [mapCatId, setMapCatId] = useState("cataract");
  const [mapStatus, setMapStatus] = useState("all");
  const [mapData, setMapData] = useState(null);
  const [mapLoading, setMapLoading] = useState(false);
  const [selectedNode, setSelectedNode] = useState(null);
  const catSourcesLockRef = useRef(false);

  useEffect(() => {
    const t = window.setTimeout(() => setCommittedSearch(search), 240);
    return () => window.clearTimeout(t);
  }, [search]);

  const loadClusters = useCallback(async ({ withDiagnostics = false } = {}) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        categoryId: catFilter,
        subcategory: subcatFilter,
        pageType: pageTypeFilter,
        orphanStatus: orphanFilter,
        searchIntent: intentFilter,
        role: roleFilter,
        q: committedSearch,
        page: String(pageNum),
        pageSize: "25",
      });
      if (withDiagnostics || subTab === "diagnostics") {
        params.set("diagnostics", "1");
      }
      const res = await req(`${API}/topic-clusters?${params}`);
      setData(res);
      if (res.diagnostics) setDiagnostics(res.diagnostics);
    } catch (err) {
      onNotify?.(err.message || "Failed to load topic clusters.", true);
    } finally {
      setLoading(false);
    }
  }, [catFilter, subcatFilter, pageTypeFilter, orphanFilter, intentFilter, roleFilter, committedSearch, pageNum, subTab, onNotify]);

  useEffect(() => {
    loadClusters();
  }, [loadClusters]);

  const loadClusterMap = useCallback(async () => {
    setMapLoading(true);
    try {
      const params = new URLSearchParams({ categoryId: mapCatId, status: mapStatus });
      const res = await req(`${API}/topic-clusters/map?${params}`);
      setMapData(res);
      setSelectedNode(res.nodes?.[0] || null);
    } catch (err) {
      onNotify?.(err.message || "Failed to build topic cluster map.", true);
    } finally {
      setMapLoading(false);
    }
  }, [mapCatId, mapStatus, onNotify]);

  useEffect(() => {
    if (subTab === "map") loadClusterMap();
  }, [subTab, loadClusterMap]);

  const categories = data?.categories || [];
  const activeCatObj = useMemo(() => categories.find((c) => c.id === catFilter) || null, [categories, catFilter]);

  async function runAutoClassify(overwriteManual = false) {
    if (busy || globalBusy) return;
    setBusy(true);
    try {
      const res = await req(`${API}/topic-clusters`, {
        method: "POST",
        body: JSON.stringify({ action: "auto_classify", overwriteManual }),
      });
      onNotify?.(
        `Auto-classified ${res.updatedCount} page(s) across ${res.categoryStats?.length || 18} categories (${res.preservedManualCount} manual lock(s) preserved, ${res.uncategorizedCount} uncategorized).`
      );
      await loadClusters({ withDiagnostics: subTab === "diagnostics" });
    } catch (err) {
      onNotify?.(err.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function saveCategoryModal(e) {
    e.preventDefault();
    if (!catModal || busy) return;
    setBusy(true);
    try {
      const subcategories = String(catModal.subcategoriesText || "")
        .split(/\n|,/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (catModal.mode === "create") {
        await req(`${API}/topic-clusters`, {
          method: "POST",
          body: JSON.stringify({
            action: "create_category",
            name: catModal.name,
            description: catModal.description,
            color: catModal.color,
            subcategories,
          }),
        });
        onNotify?.(`Created category "${catModal.name}".`);
      } else {
        await req(`${API}/topic-clusters`, {
          method: "POST",
          body: JSON.stringify({
            action: "update_category",
            id: catModal.id,
            name: catModal.name,
            description: catModal.description,
            color: catModal.color,
            subcategories,
          }),
        });
        onNotify?.(`Updated category "${catModal.name}".`);
      }
      setCatModal(null);
      await loadClusters();
    } catch (err) {
      onNotify?.(err.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function saveSubcategory(e) {
    e.preventDefault();
    if (!subcatModal || busy) return;
    setBusy(true);
    try {
      await req(`${API}/topic-clusters`, {
        method: "POST",
        body: JSON.stringify({
          action: "create_subcategory",
          categoryId: subcatModal.categoryId,
          subcategoryName: subcatModal.subcategoryName,
        }),
      });
      onNotify?.(`Added subcategory "${subcatModal.subcategoryName}".`);
      setSubcatModal(null);
      await loadClusters();
    } catch (err) {
      onNotify?.(err.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function executeMergeCategories(e) {
    e.preventDefault();
    if (!mergeModal || busy) return;
    if (!window.confirm(`Merge "${mergeModal.sourceCategoryId}" into "${mergeModal.targetCategoryId}"? This moves all member pages cleanly without deleting page content.`)) {
      return;
    }
    setBusy(true);
    try {
      const res = await req(`${API}/topic-clusters`, {
        method: "POST",
        body: JSON.stringify({
          action: "merge_categories",
          sourceCategoryId: mergeModal.sourceCategoryId,
          targetCategoryId: mergeModal.targetCategoryId,
        }),
      });
      onNotify?.(`Merged "${res.mergedFrom}" into "${res.mergedInto}" (${res.migratedCount} page assignment(s) migrated).`);
      if (catFilter === mergeModal.sourceCategoryId) setCatFilter(mergeModal.targetCategoryId);
      setMergeModal(null);
      await loadClusters();
    } catch (err) {
      onNotify?.(err.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function savePageAssignment(payload) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await req(`${API}/topic-clusters`, {
        method: "POST",
        body: JSON.stringify({ action: "assign_pages", ...payload }),
      });
      onNotify?.(`Updated & manually locked ${res.updatedCount} page classification(s).`);
      setAssignModal(null);
      setSelectedPaths([]);
      await loadClusters();
    } catch (err) {
      onNotify?.(err.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function assignPillar(categoryId, pagePath) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await req(`${API}/topic-clusters`, {
        method: "POST",
        body: JSON.stringify({ action: "set_pillar", categoryId, pagePath }),
      });
      onNotify?.(`Assigned "${res.pillarTitle}" (${res.pillarPagePath}) as Pillar Page.`);
      setPillarModal(null);
      await loadClusters();
      if (subTab === "map" && mapCatId === categoryId) await loadClusterMap();
    } catch (err) {
      onNotify?.(err.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function runCategorySourceFinder({ categoryId = null, allCategories = false, title = "Category Source Opportunities" } = {}) {
    if (busy || catSourcesLockRef.current) return;
    catSourcesLockRef.current = true;
    setBusy(true);
    setCatSourcesModal({
      loading: true,
      error: null,
      progressText: "Preparing source corpus & active keyword rules…",
      title,
      categoryId,
      allCategories: Boolean(allCategories),
      results: [],
      summary: null,
      capacityPolicy: null,
      selectedIds: [],
      showDiagnostics: false,
      validating: false,
      generating: false,
      generationResult: null,
    });
    let offset = 0;
    let orphanOffset = 0;
    let done = false;
    const catMap = new Map();
    const seenDestPathsByCat = new Map();
    let mergedSummary = null;
    let lastCapacityPolicy = null;
    let totalCats = allCategories ? categories.length : 1;

    try {
      while (!done) {
        const batch = await req(`${API}/topic-clusters`, {
          method: "POST",
          body: JSON.stringify({
            action: "find_category_sources",
            categoryId,
            allCategories,
            offset,
            batchSize: allCategories ? 1 : 2,
            orphanOffset,
            orphanBatchSize: 15,
          }),
        });
        totalCats = Number(batch.totalCategories || totalCats);
        if (batch.capacityPolicy) lastCapacityPolicy = batch.capacityPolicy;
        if (batch.summary) {
          if (!mergedSummary) {
            mergedSummary = { ...batch.summary };
          } else {
            for (const [k, v] of Object.entries(batch.summary)) {
              if (["totalSourcesScanned", "editableSourcesWithSpareCapacity", "editableSourcesAtLimit", "readOnlySourcesScanned", "activeKeywordRulesLoaded"].includes(k)) {
                mergedSummary[k] = v;
              } else if (k === "categoryActiveRulesLoaded" && !allCategories) {
                mergedSummary[k] = Math.max(Number(mergedSummary[k] || 0), Number(v || 0));
              } else {
                mergedSummary[k] = Number(mergedSummary[k] || 0) + Number(v || 0);
              }
            }
          }
        }
        for (const r of batch.results || []) {
          if (!catMap.has(r.categoryId)) {
            catMap.set(r.categoryId, {
              ...r,
              destinations: [],
            });
            seenDestPathsByCat.set(r.categoryId, new Set());
          } else {
            const existing = catMap.get(r.categoryId);
            existing.orphanChecked += r.orphanChecked || 0;
            existing.missingKeywordRulesCount += r.missingKeywordRulesCount || 0;
            existing.withSourcesCount += r.withSourcesCount || 0;
            existing.contentGapCount += r.contentGapCount || 0;
            if (typeof r.totalOrphansInCategory === "number") {
              existing.totalOrphansInCategory = r.totalOrphansInCategory;
            }
          }
          const targetCat = catMap.get(r.categoryId);
          const seenPaths = seenDestPathsByCat.get(r.categoryId);
          for (const d of r.destinations || []) {
            const dp = d?.destination?.path;
            if (dp && !seenPaths.has(dp)) {
              seenPaths.add(dp);
              targetCat.destinations.push(d);
            }
          }
        }

        const mergedResultsSoFar = [...catMap.values()];
        if (allCategories) {
          const catsSoFar = mergedResultsSoFar.length;
          setCatProgress({ processed: Math.min(catsSoFar, totalCats), total: totalCats });
          setCatSourcesModal((curr) =>
            curr ? { ...curr, progressText: `Processed ${Math.min(catsSoFar, totalCats)} / ${totalCats} categories…`, results: mergedResultsSoFar, summary: mergedSummary } : curr
          );
        } else {
          const totalOrphs = Number(batch.totalOrphansInCategory ?? mergedResultsSoFar[0]?.orphanChecked ?? 0);
          const doneOrphs = Number(mergedResultsSoFar[0]?.orphanChecked ?? 0);
          setCatSourcesModal((curr) =>
            curr ? { ...curr, progressText: `Scanning ${doneOrphs} / ${totalOrphs} orphan page(s)…`, results: mergedResultsSoFar, summary: mergedSummary } : curr
          );
        }

        const nextCatOffset = Number(batch.nextOffset ?? 0);
        const nextOrphOffset = Number(batch.nextOrphanOffset ?? 0);
        done = Boolean(batch.done) || (nextCatOffset === offset && nextOrphOffset === orphanOffset && Number(batch.orphansProcessedInBatch ?? 0) === 0);
        offset = nextCatOffset;
        orphanOffset = nextOrphOffset;
      }

      const finalResults = [...catMap.values()];
      const initialSelected = [...new Set(
        finalResults
          .flatMap((cat) => (cat.destinations || []).flatMap((d) => d.alternatives || []))
          .filter((m) => m.selectable)
          .map((m) => m.id)
      )];
      setCatSourcesModal({
        loading: false,
        error: null,
        progressText: null,
        title,
        categoryId,
        allCategories: Boolean(allCategories),
        results: finalResults,
        summary: mergedSummary,
        capacityPolicy: lastCapacityPolicy,
        selectedIds: initialSelected,
        validating: false,
        generating: false,
        generationResult: null,
      });
    } catch (err) {
      const errMsg = err?.message || "Failed to scan category sources.";
      setCatSourcesModal((curr) => ({
        ...(curr || { title, categoryId, allCategories: Boolean(allCategories), results: [], selectedIds: [] }),
        loading: false,
        error: errMsg,
        progressText: null,
      }));
      onNotify?.(errMsg, true);
    } finally {
      catSourcesLockRef.current = false;
      setCatProgress(null);
      setBusy(false);
    }
  }

  function getAllDiscoveredMatches(modalState = catSourcesModal) {
    if (!modalState?.results) return [];
    return modalState.results.flatMap((cat) => (cat.destinations || []).flatMap((d) => d.alternatives || []));
  }

  function applyUpdatedMatchesToModal(updatedMatches, extraPatch = {}) {
    const byId = new Map((updatedMatches || []).map((m) => [m.id, m]));
    setCatSourcesModal((curr) => {
      if (!curr) return curr;
      const nextResults = (curr.results || []).map((cat) => ({
        ...cat,
        destinations: (cat.destinations || []).map((d) => ({
          ...d,
          alternatives: (d.alternatives || []).map((m) => (byId.has(m.id) ? { ...m, ...byId.get(m.id) } : m)),
        })),
      }));
      const nextSelectableSet = new Set(
        nextResults
          .flatMap((c) => (c.destinations || []).flatMap((d) => d.alternatives || []))
          .filter((m) => m.selectable && !["queued_to_persist", "duplicate_skipped"].includes(m.persistedStatus))
          .map((m) => m.id)
      );
      return {
        ...curr,
        results: nextResults,
        selectedIds: (curr.selectedIds || []).filter((id) => nextSelectableSet.has(id)),
        ...extraPatch,
      };
    });
  }

  async function validateSelectedCategorySources() {
    if (!catSourcesModal || catSourcesModal.validating || catSourcesModal.generating) return;
    const allMatches = getAllDiscoveredMatches();
    const selectedSet = new Set(catSourcesModal.selectedIds || []);
    const targetMatches = selectedSet.size > 0 ? allMatches.filter((m) => selectedSet.has(m.id)) : allMatches;
    if (!targetMatches.length) {
      onNotify?.("No source matches selected to validate.", true);
      return;
    }
    setCatSourcesModal((curr) => (curr ? { ...curr, validating: true } : curr));
    try {
      const res = await req(`${API}/topic-clusters`, {
        method: "POST",
        body: JSON.stringify({ action: "validate_category_sources", matches: targetMatches }),
      });
      applyUpdatedMatchesToModal(res.matches, {
        validating: false,
        lastValidationSummary: res.summary,
      });
      const passCount = res.summary?.candidatesPassingFinalValidation ?? 0;
      onNotify?.(`Validated ${targetMatches.length} source match(es): ${passCount} passed final validation.`);
    } catch (err) {
      setCatSourcesModal((curr) => (curr ? { ...curr, validating: false } : curr));
      onNotify?.(err.message || "Failed to validate selected sources.", true);
    }
  }

  async function generateSelectedCategoryOpportunities() {
    if (!catSourcesModal || catSourcesModal.generating || catSourcesModal.validating) return;
    const selectedSet = new Set(catSourcesModal.selectedIds || []);
    const selectedMatches = getAllDiscoveredMatches().filter((m) => selectedSet.has(m.id) && m.selectable);
    if (!selectedMatches.length) {
      onNotify?.("Select at least one activation-eligible source match before generating opportunities.", true);
      return;
    }
    setCatSourcesModal((curr) => (curr ? { ...curr, generating: true } : curr));
    try {
      const res = await req(`${API}/topic-clusters`, {
        method: "POST",
        body: JSON.stringify({
          action: "generate_category_opportunities",
          categoryId: catSourcesModal.categoryId || null,
          matches: selectedMatches,
        }),
      });
      applyUpdatedMatchesToModal(res.matches, {
        generating: false,
        generationResult: res,
      });
      const createdCount = res.summary?.newlyPersistedPendingOpportunities ?? 0;
      const existingCount = res.summary?.existingPendingOpportunities ?? 0;
      if (createdCount > 0) {
        onNotify?.(`Created ${createdCount} new pending opportunity suggestion(s). Total pending in queue: ${res.totalPendingInDb ?? createdCount}.`);
      } else {
        onNotify?.(`0 new opportunities created (duplicates skipped: ${res.summary?.duplicateSuggestions ?? 0}, existing pending: ${existingCount}, rejected/blocked: ${(res.summary?.candidatesRejectedByRelevance ?? 0) + (res.summary?.candidatesBlockedByLinkCapacity ?? 0) + (res.summary?.alreadyLinkedOccurrences ?? 0)}).`, true);
      }
      await onOpportunitiesGenerated?.();
    } catch (err) {
      setCatSourcesModal((curr) => (curr ? { ...curr, generating: false } : curr));
      onNotify?.(err.message || "Failed to generate opportunities.", true);
    }
  }

  async function exportDiscoveryDiagnosticsFile(format = "xlsx") {
    if (!catSourcesModal?.results) return;
    try {
      const resp = await fetch(`${API}/topic-clusters`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "export_category_sources",
          results: catSourcesModal.results,
          summary: catSourcesModal.generationResult?.summary || catSourcesModal.summary,
          format,
        }),
      });
      if (!resp.ok) throw new Error("Failed to export discovery diagnostics.");
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `oracle-eye-source-discovery.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      onNotify?.(err.message || "Export failed.", true);
    }
  }

  function exportExcel() {
    const params = new URLSearchParams({
      categoryId: catFilter,
      subcategory: subcatFilter,
      pageType: pageTypeFilter,
      orphanStatus: orphanFilter,
      searchIntent: intentFilter,
      role: roleFilter,
      q: committedSearch,
      format: "xlsx",
    });
    window.open(`${API}/topic-clusters/export?${params}`, "_blank", "noopener,noreferrer");
  }

  const pageRows = data?.pages || [];
  const allVisibleSelected = pageRows.length > 0 && pageRows.every((r) => selectedPaths.includes(r.path));

  return (
    <section style={{ ...cardStyle, padding: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
        <div>
          <h2 style={{ margin: 0, color: "#0f172a", fontSize: 18, fontWeight: 800 }}>Medical Topic Clusters &amp; Category Manager</h2>
          <p style={{ margin: "4px 0 0", color: "#64748b", fontSize: 12.5 }}>
            {data?.totalUniqueCanonicalPages ?? 0} unique canonical pages across {categories.length} medical clusters ·{" "}
            <strong>{data?.uncategorizedCount ?? 0}</strong> uncategorized · Page types remain strictly separate.
          </p>
        </div>
        <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
          <button type="button" style={primaryButton} disabled={busy || globalBusy} onClick={() => runAutoClassify(false)}>
            {busy ? <Loader2 size={13} className="adt-spin" /> : <Sparkles size={13} />}
            Auto-Classify Pages
          </button>
          <button
            type="button"
            style={subtleButton}
            disabled={busy}
            onClick={() => setCatModal({ mode: "create", name: "", description: "", color: "#0f766e", subcategoriesText: "" })}
          >
            <Plus size={13} />New Category
          </button>
          <button
            type="button"
            style={subtleButton}
            disabled={busy || !categories.length}
            onClick={() => setSubcatModal({ categoryId: categories[0]?.id || "cataract", subcategoryName: "" })}
          >
            <FolderTree size={13} />New Subcategory
          </button>
          <button
            type="button"
            style={subtleButton}
            disabled={busy || categories.length < 2}
            onClick={() => setMergeModal({ sourceCategoryId: categories[categories.length - 1]?.id || "", targetCategoryId: categories[0]?.id || "" })}
          >
            <GitMerge size={13} />Merge Categories
          </button>
          <button type="button" style={subtleButton} onClick={exportExcel}>
            <Download size={13} />Export Excel
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 16, borderBottom: "1px solid #e2e8f0", paddingBottom: 10 }}>
        {[
          ["categories", "Categories & Orphan Health", FolderTree],
          ["pages", `Classified Pages (${data?.totalUniqueCanonicalPages ?? 0})`, FileText],
          ["map", "Visual Cluster Map", Network],
          ["diagnostics", "Diagnostics (Coverage & Zero Opps)", AlertTriangle],
        ].map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            style={{
              ...(subTab === id ? primaryButton : subtleButton),
              padding: "7px 12px",
            }}
          >
            <Icon size={13} />{label}
          </button>
        ))}
        {data?.uncategorizedCount > 0 && (
          <button
            type="button"
            onClick={() => {
              setCatFilter("uncategorized");
              setPageNum(1);
              setSubTab("pages");
            }}
            style={{ ...subtleButton, borderColor: "#fde68a", background: "#fffbeb", color: "#92400e", marginLeft: "auto" }}
          >
            <AlertTriangle size={13} />Review Uncategorized ({data.uncategorizedCount})
          </button>
        )}
      </div>

      {catProgress && (
        <div style={{ marginBottom: 14, padding: 11, borderRadius: 8, background: "#f0fdfa", border: "1px solid #99f6e4", fontSize: 12, color: "#0f766e" }}>
          Scanning category sources in batches: <strong>{catProgress.processed} / {catProgress.total}</strong> categories processed…
        </div>
      )}

      {/* SUBTAB 1: CATEGORIES & ORPHAN HEALTH */}
      {subTab === "categories" && (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
            <span style={{ fontSize: 12.5, color: "#475569" }}>
              Select any cluster to drill down into its supporting pages, assign a canonical pillar page, or discover same-category links.
            </span>
            <button
              type="button"
              style={{ ...subtleButton, color: "#0f766e", borderColor: "#99f6e4", background: "#f0fdfa" }}
              disabled={busy || globalBusy}
              onClick={() => runCategorySourceFinder({ allCategories: true, title: "Category-Wise Source Discovery (All Categories)" })}
            >
              <Sparkles size={13} />Find Opportunities for All Categories
            </button>
          </div>

          {loading && !categories.length ? (
            <div style={{ padding: 36, textAlign: "center", color: "#64748b" }}><Loader2 size={18} className="adt-spin" style={{ display: "inline", marginRight: 8 }} />Classifying website pages…</div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(330px,1fr))", gap: 12 }}>
              {categories.map((cat) => (
                <article key={cat.id} style={{ padding: 14, borderRadius: 10, border: "1px solid #e2e8f0", background: "#fff", display: "grid", gap: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                        <span style={{ width: 10, height: 10, borderRadius: 99, background: cat.color || "#0f766e" }} />
                        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: "#0f172a" }}>{cat.name}</h3>
                        <Pill color={cat.completionPercent >= 70 ? "green" : cat.completionPercent >= 30 ? "amber" : "red"}>
                          {cat.completionPercent}% linked
                        </Pill>
                      </div>
                      <p style={{ margin: "3px 0 0", fontSize: 11.5, color: "#64748b" }}>{cat.description}</p>
                    </div>
                    <button
                      type="button"
                      style={{ ...subtleButton, padding: "4px 8px", fontSize: 11 }}
                      onClick={() =>
                        setCatModal({
                          mode: "edit",
                          id: cat.id,
                          name: cat.name,
                          description: cat.description,
                          color: cat.color,
                          subcategoriesText: (cat.subcategories || []).join("\n"),
                        })
                      }
                    >
                      <Settings2 size={12} />Edit
                    </button>
                  </div>

                  {/* Pillar Page */}
                  <div style={{ padding: "7px 10px", borderRadius: 7, background: "#f8fafc", border: "1px solid #e2e8f0", fontSize: 11.5, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <div style={{ minWidth: 0 }}>
                      <span style={{ color: "#64748b", fontWeight: 650 }}>Pillar page: </span>
                      {cat.pillarPagePath ? (
                        <a href={cat.pillarPagePath} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e", fontWeight: 750, textDecoration: "none" }}>
                          {cat.pillarPageTitle || cat.pillarPagePath}
                        </a>
                      ) : (
                        <span style={{ color: "#b45309" }}>Not assigned</span>
                      )}
                    </div>
                    <button
                      type="button"
                      style={{ border: 0, background: "transparent", color: "#0f766e", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
                      onClick={() => {
                        setCatFilter(cat.id);
                        setSubTab("pages");
                        setPageNum(1);
                        setPillarModal({ categoryId: cat.id, categoryName: cat.name, currentPath: cat.pillarPagePath || "", search: "" });
                      }}
                    >
                      Select Pillar
                    </button>
                  </div>

                  {/* Metrics Grid */}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 6, fontSize: 11 }}>
                    {[
                      ["Published", cat.totalPublishedPages, "#0f172a"],
                      ["Conf. Orphans", cat.confirmedOrphanPages, "#b91c1c"],
                      ["Ctx Orphans", cat.contextualOrphanPages, "#b45309"],
                      ["Low Links", cat.lowLinkedPages, "#92400e"],
                      ["Well-Linked", cat.wellLinkedPages, "#15803d"],
                      ["In Links", cat.totalIncomingLinks, "#1d4ed8"],
                      ["Out Links", cat.totalOutgoingLinks, "#0f766e"],
                      ["Valid Opps", cat.availableOpportunities, "#15803d"],
                      ["Missing KW Rules", cat.missingKeywordRules ?? 0, (cat.missingKeywordRules ?? 0) > 0 ? "#b45309" : "#15803d"],
                      ["Resolved", cat.resolvedOrphanPages, "#0d9488"],
                    ].map(([lbl, v, col]) => (
                      <div key={lbl} style={{ padding: "5px 6px", borderRadius: 6, background: "#f8fafc", border: "1px solid #f1f5f9" }}>
                        <div style={{ color: "#64748b", fontSize: 10 }}>{lbl}</div>
                        <div style={{ color: col, fontWeight: 800, fontSize: 13 }}>{v}</div>
                      </div>
                    ))}
                  </div>

                  {/* Role breakdown */}
                  <div style={{ display: "flex", gap: 5, flexWrap: "wrap", fontSize: 10.5 }}>
                    <Pill color="teal">Supporting: {cat.roleBreakdown?.supporting ?? 0}</Pill>
                    <Pill color="blue">Blogs: {cat.roleBreakdown?.blog ?? 0}</Pill>
                    <Pill color="gray">Doctors: {cat.roleBreakdown?.doctor ?? 0}</Pill>
                    <Pill color="gray">Locations: {cat.roleBreakdown?.location ?? 0}</Pill>
                  </div>

                  {/* Progress Bar */}
                  <div style={{ height: 5, borderRadius: 9, background: "#e2e8f0", overflow: "hidden" }}>
                    <div style={{ width: `${cat.completionPercent}%`, height: "100%", background: cat.color || "#0d9488" }} />
                  </div>

                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      style={{ ...subtleButton, flex: 1 }}
                      onClick={() => {
                        setCatFilter(cat.id);
                        setSubcatFilter("all");
                        setPageNum(1);
                        setSubTab("pages");
                      }}
                    >
                      View Pages ({cat.totalPublishedPages})
                    </button>
                    {onOpenKeywordGenerator && (
                      <button
                        type="button"
                        style={{ ...subtleButton, color: "#92400e", borderColor: "#fde68a", background: "#fffbeb" }}
                        disabled={busy || globalBusy}
                        onClick={() => onOpenKeywordGenerator({ scope: "category", categoryIds: [cat.id], categoryName: cat.name })}
                      >
                        <Plus size={12} />Generate KW ({cat.missingKeywordRules ?? 0})
                      </button>
                    )}
                    <button
                      type="button"
                      style={{ ...subtleButton, color: "#0f766e", borderColor: "#99f6e4", background: "#f0fdfa" }}
                      disabled={busy}
                      onClick={() => runCategorySourceFinder({ categoryId: cat.id, title: `Source Discovery → ${cat.name}` })}
                    >
                      <Sparkles size={12} />Find Sources
                    </button>
                    <button
                      type="button"
                      style={subtleButton}
                      onClick={() => {
                        setMapCatId(cat.id);
                        setSubTab("map");
                      }}
                    >
                      <Network size={12} />Map
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: CLASSIFIED PAGES & MULTI-DIMENSIONAL TABLE */}
      {subTab === "pages" && (
        <div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            <div style={{ position: "relative", flex: "1 1 210px" }}>
              <Search size={14} style={{ position: "absolute", left: 10, top: 12, color: "#94a3b8" }} />
              <input value={search} onChange={(e) => { setSearch(e.target.value); setPageNum(1); }} placeholder="Search title, URL, condition, location, keyword…" style={{ ...inputStyle, paddingLeft: 30 }} />
            </div>
            <select value={catFilter} onChange={(e) => { setCatFilter(e.target.value); setSubcatFilter("all"); setPageNum(1); }} style={{ ...inputStyle, width: "auto", minWidth: 165 }}>
              <option value="all">All Categories</option>
              <option value="uncategorized">Uncategorized ({data?.uncategorizedCount ?? 0})</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.totalPublishedPages})</option>)}
            </select>
            {activeCatObj?.subcategories?.length > 0 && (
              <select value={subcatFilter} onChange={(e) => { setSubcatFilter(e.target.value); setPageNum(1); }} style={{ ...inputStyle, width: "auto", minWidth: 170 }}>
                <option value="all">All Subcategories</option>
                {activeCatObj.subcategories.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            )}
            <select value={pageTypeFilter} onChange={(e) => { setPageTypeFilter(e.target.value); setPageNum(1); }} style={{ ...inputStyle, width: "auto", minWidth: 135 }}>
              <option value="all">All Page Types</option>
              {["seo_page", "blog", "service", "doctor", "location", "homepage", "info", "other"].map((t) => (
                <option key={t} value={t}>{t.replace("_", " ")}</option>
              ))}
            </select>
            <select value={orphanFilter} onChange={(e) => { setOrphanFilter(e.target.value); setPageNum(1); }} style={{ ...inputStyle, width: "auto", minWidth: 145 }}>
              <option value="all">All Orphan States</option>
              <option value="orphan">Orphan (0 in)</option>
              <option value="content_gap">Content Gaps</option>
              <option value="low">Low Links</option>
              <option value="well">Well-Linked</option>
              <option value="resolved">Resolved Orphans</option>
            </select>
            <select value={intentFilter} onChange={(e) => { setIntentFilter(e.target.value); setPageNum(1); }} style={{ ...inputStyle, width: "auto", minWidth: 140 }}>
              <option value="all">All Intents</option>
              {["treatment", "disease", "diagnostic", "commercial", "doctor", "hospital_location", "informational"].map((i) => (
                <option key={i} value={i}>{i.replace("_", " ")}</option>
              ))}
            </select>
            <select value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPageNum(1); }} style={{ ...inputStyle, width: "auto", minWidth: 130 }}>
              <option value="all">All Roles</option>
              {["pillar", "supporting", "blog", "doctor", "location", "resource"].map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>

          {selectedPaths.length > 0 && (
            <div style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 8, background: "#f0fdfa", border: "1px solid #99f6e4", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <strong style={{ fontSize: 12, color: "#0f766e" }}>{selectedPaths.length} page(s) selected</strong>
              <select value={bulkCatId} onChange={(e) => { setBulkCatId(e.target.value); setBulkSubcat(""); }} style={{ ...inputStyle, width: "auto", minWidth: 170 }}>
                <option value="">Choose category…</option>
                <option value="uncategorized">Mark Uncategorized</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {bulkCatId && categories.find((c) => c.id === bulkCatId)?.subcategories?.length > 0 && (
                <select value={bulkSubcat} onChange={(e) => setBulkSubcat(e.target.value)} style={{ ...inputStyle, width: "auto", minWidth: 170 }}>
                  <option value="">(Optional) Subcategory…</option>
                  {categories.find((c) => c.id === bulkCatId).subcategories.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              )}
              <button
                type="button"
                style={primaryButton}
                disabled={busy || !bulkCatId}
                onClick={() => savePageAssignment({ pagePaths: selectedPaths, primaryCategory: bulkCatId, subcategory: bulkSubcat || undefined })}
              >
                <Check size={13} />Bulk Assign Category
              </button>
              <button
                type="button"
                style={subtleButton}
                disabled={busy || globalBusy}
                onClick={() => {
                  const keys = pageRows.filter((r) => selectedPaths.includes(r.path)).map((r) => r.key);
                  if (keys.length) onFindPageOpportunities?.({ destinationKeys: keys, title: `Opportunities for ${keys.length} Selected Cluster Page(s)` });
                }}
              >
                <Sparkles size={13} />Find Opportunities ({selectedPaths.length})
              </button>
              <button type="button" style={{ border: 0, background: "transparent", color: "#475569", fontSize: 12, cursor: "pointer" }} onClick={() => setSelectedPaths([])}>Clear</button>
            </div>
          )}

          <div style={{ overflowX: "auto", border: "1px solid #e2e8f0", borderRadius: 9 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 1020, fontSize: 12 }}>
              <thead>
                <tr style={{ background: "#f8fafc", color: "#475569", textAlign: "left" }}>
                  <th style={{ padding: 9, width: 32 }}>
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={(e) =>
                        setSelectedPaths(
                          e.target.checked
                            ? [...new Set([...selectedPaths, ...pageRows.map((r) => r.path)])]
                            : selectedPaths.filter((p) => !pageRows.some((r) => r.path === p))
                        )
                      }
                      aria-label="Select visible pages"
                    />
                  </th>
                  <th style={{ padding: 9 }}>Page &amp; Page Type</th>
                  <th style={{ padding: 9 }}>Medical Category &amp; Dimensions</th>
                  <th style={{ padding: 9 }}>Intent · Role · Conf.</th>
                  <th style={{ padding: 9 }}>In / Out · Opps</th>
                  <th style={{ padding: 9, textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row) => (
                  <tr key={row.key} style={{ borderTop: "1px solid #e2e8f0" }}>
                    <td style={{ padding: 9 }}>
                      <input
                        type="checkbox"
                        checked={selectedPaths.includes(row.path)}
                        onChange={(e) => setSelectedPaths((curr) => e.target.checked ? [...curr, row.path] : curr.filter((p) => p !== row.path))}
                      />
                    </td>
                    <td style={{ padding: 9 }}>
                      <div style={{ display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap" }}>
                        <a href={row.path || "/"} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 750, color: "#0f172a", textDecoration: "none" }}>
                          {row.title}
                        </a>
                        <Pill color="gray">{row.pageType.replace("_", " ")}</Pill>
                      </div>
                      <code style={{ display: "block", marginTop: 2, fontSize: 11, color: "#64748b" }}>{row.path}</code>
                    </td>
                    <td style={{ padding: 9 }}>
                      <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
                        <Pill color={row.primaryCategory ? "teal" : "amber"}>{row.primaryCategoryName}</Pill>
                        {row.subcategory && <Pill color="blue">{row.subcategory}</Pill>}
                        {row.location && <Pill color="gray"><MapPin size={10} style={{ marginRight: 3 }} />{row.location}</Pill>}
                      </div>
                      {(row.medicalCondition || row.treatmentType || row.diagnosticProcedure || row.secondaryCategories?.length > 0) && (
                        <div style={{ marginTop: 4, fontSize: 11, color: "#64748b" }}>
                          {[
                            row.medicalCondition && `Condition: ${row.medicalCondition}`,
                            row.treatmentType && `Tx: ${row.treatmentType}`,
                            row.diagnosticProcedure && `Dx: ${row.diagnosticProcedure}`,
                            row.secondaryCategories?.length && `Also: ${row.secondaryCategories.join(", ")}`,
                          ].filter(Boolean).join(" · ")}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: 9 }}>
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        <Pill color={row.clusterRole === "pillar" ? "violet" : "gray"}>{row.clusterRole}</Pill>
                        <Pill color="gray">{row.searchIntent}</Pill>
                        <Pill color={row.confidence >= 85 ? "green" : row.confidence >= 65 ? "amber" : "red"}>
                          {row.confidence}% {row.manualOverride ? "· Locked" : ""}
                        </Pill>
                      </div>
                    </td>
                    <td style={{ padding: 9 }}>
                      <div style={{ display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap" }}>
                        <button type="button" onClick={() => onOpenLinkDetails?.(row, "incoming")} style={{ ...subtleButton, padding: "2px 7px", fontSize: 11, color: row.inboundLinks === 0 ? "#b91c1c" : "#0f766e" }}>
                          {row.inboundLinks} in
                        </button>
                        <button type="button" onClick={() => onOpenLinkDetails?.(row, "outgoing")} style={{ ...subtleButton, padding: "2px 7px", fontSize: 11 }}>
                          {row.sourceWasScanned ? `${row.outboundLinks ?? 0} out` : "Unscanned"}
                        </button>
                        <span style={{ fontSize: 11, color: "#475569" }}>{row.validOpportunitiesCount} opps</span>
                      </div>
                      <div style={{ marginTop: 3, fontSize: 10.5, color: "#64748b" }}>{row.recommendedAction}</div>
                    </td>
                    <td style={{ padding: 9, textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: 5, flexWrap: "wrap", justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          style={{ ...subtleButton, padding: "4px 8px", fontSize: 11 }}
                          onClick={() =>
                            setAssignModal({
                              path: row.path,
                              title: row.title,
                              pageType: row.pageType,
                              primaryCategory: row.primaryCategory || "",
                              secondaryCategories: row.secondaryCategories || [],
                              subcategory: row.subcategory || "",
                              medicalCondition: row.medicalCondition || "",
                              treatmentType: row.treatmentType || "",
                              diagnosticProcedure: row.diagnosticProcedure || "",
                              location: row.location || "",
                              clusterRole: row.clusterRole || "supporting",
                              searchIntent: row.searchIntent || "informational",
                            })
                          }
                        >
                          <Settings2 size={11} />Reassign
                        </button>
                        <button
                          type="button"
                          style={{ ...subtleButton, padding: "4px 8px", fontSize: 11, color: "#0f766e", borderColor: "#99f6e4", background: "#f0fdfa" }}
                          disabled={busy || globalBusy || !row.isPublished || !row.isIndexable}
                          onClick={() => onFindPageOpportunities?.({ destinationKeys: [row.key], title: `Incoming Links → ${row.title}` })}
                        >
                          <Sparkles size={11} />Find Links
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!pageRows.length && <tr><td colSpan={6} style={{ padding: 26, textAlign: "center", color: "#64748b" }}>No pages match these filters.</td></tr>}
              </tbody>
            </table>
          </div>

          {data?.pagination && data.pagination.totalPages > 1 && (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 12, fontSize: 12, color: "#64748b" }}>
              <span>{data.pagination.total} pages · Page {data.pagination.page} of {data.pagination.totalPages}</span>
              <div style={{ display: "flex", gap: 6 }}>
                <button type="button" style={subtleButton} disabled={data.pagination.page <= 1} onClick={() => setPageNum((p) => p - 1)}><ChevronLeft size={14} />Prev</button>
                <button type="button" style={subtleButton} disabled={data.pagination.page >= data.pagination.totalPages} onClick={() => setPageNum((p) => p + 1)}>Next<ChevronRight size={14} /></button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: VISUAL TOPIC CLUSTER MAP */}
      {subTab === "map" && (
        <div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
            <select value={mapCatId} onChange={(e) => setMapCatId(e.target.value)} style={{ ...inputStyle, width: "auto", minWidth: 210 }}>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name} Cluster ({c.totalPublishedPages})</option>)}
            </select>
            <select value={mapStatus} onChange={(e) => setMapStatus(e.target.value)} style={{ ...inputStyle, width: "auto", minWidth: 160 }}>
              <option value="all">All Published Nodes</option>
              <option value="orphan">Orphan Nodes Only</option>
              <option value="linked">Linked Nodes Only</option>
              <option value="draft">Draft Pages</option>
            </select>
            <button type="button" style={subtleButton} onClick={loadClusterMap} disabled={mapLoading}>
              <RefreshCw size={12} />Refresh Map
            </button>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginLeft: "auto", fontSize: 11 }}>
              <Pill color="violet">Pillar</Pill>
              <Pill color="teal">Supporting SEO / Service</Pill>
              <Pill color="blue">Blog</Pill>
              <Pill color="gray">Doctor / Location</Pill>
              <Pill color="red">Orphan (0 in)</Pill>
            </div>
          </div>

          {mapLoading ? (
            <div style={{ padding: 48, textAlign: "center", color: "#64748b" }}><Loader2 size={18} className="adt-spin" style={{ display: "inline", marginRight: 8 }} />Rendering cluster topology…</div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(260px,320px)", gap: 14, alignItems: "start" }}>
              <div style={{ border: "1px solid #cbd5e1", borderRadius: 10, background: "#f8fafc", overflow: "hidden", position: "relative" }}>
                {(() => {
                  const nodes = mapData?.nodes || [];
                  const edges = mapData?.edges || [];
                  if (!nodes.length) {
                    return <div style={{ padding: 40, textAlign: "center", color: "#64748b", fontSize: 13 }}>No nodes match the current cluster filter.</div>;
                  }
                  const W = 760;
                  const H = 520;
                  const cx = W / 2;
                  const cy = H / 2;
                  const pillarIdx = nodes.findIndex((n) => n.clusterRole === "pillar");
                  const centerNode = pillarIdx >= 0 ? nodes[pillarIdx] : nodes[0];
                  const outerNodes = nodes.filter((n) => n.id !== centerNode.id);

                  const coords = new Map();
                  coords.set(centerNode.id, { x: cx, y: cy });
                  outerNodes.forEach((n, idx) => {
                    const ring = idx < 16 ? 155 : 225;
                    const countInRing = idx < 16 ? Math.min(16, outerNodes.length) : Math.max(1, outerNodes.length - 16);
                    const angleIdx = idx < 16 ? idx : idx - 16;
                    const angle = (angleIdx / countInRing) * Math.PI * 2 - Math.PI / 2;
                    coords.set(n.id, {
                      x: cx + Math.cos(angle) * (ring + (idx % 2) * 14),
                      y: cy + Math.sin(angle) * (ring * 0.85),
                    });
                  });

                  const nodeColor = (n) => {
                    if (n.id === centerNode.id || n.clusterRole === "pillar") return "#6d28d9";
                    if (n.isOrphan) return "#dc2626";
                    if (n.pageType === "blog") return "#2563eb";
                    if (n.clusterRole === "doctor" || n.clusterRole === "location") return "#475569";
                    return "#0d9488";
                  };

                  return (
                    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }}>
                      {edges.map((ed) => {
                        const a = coords.get(ed.source);
                        const b = coords.get(ed.target);
                        if (!a || !b) return null;
                        return (
                          <line
                            key={ed.id}
                            x1={a.x}
                            y1={a.y}
                            x2={b.x}
                            y2={b.y}
                            stroke={ed.type === "existing" ? "#0d9488" : "#3b82f6"}
                            strokeWidth={ed.type === "existing" ? 1.8 : 1.2}
                            strokeDasharray={ed.type === "opportunity" ? "4 3" : undefined}
                            strokeOpacity={0.65}
                          />
                        );
                      })}
                      {nodes.map((n) => {
                        const pt = coords.get(n.id);
                        if (!pt) return null;
                        const isSelected = selectedNode?.id === n.id;
                        const r = n.id === centerNode.id ? 20 : n.isOrphan ? 10 : 13;
                        const shortLabel = n.title.length > 22 ? `${n.title.slice(0, 20)}…` : n.title;
                        return (
                          <g key={n.id} onClick={() => setSelectedNode(n)} style={{ cursor: "pointer" }}>
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={r}
                              fill={nodeColor(n)}
                              stroke={isSelected ? "#0f172a" : "#fff"}
                              strokeWidth={isSelected ? 3 : 2}
                            />
                            <text
                              x={pt.x}
                              y={pt.y + r + 12}
                              textAnchor="middle"
                              fontSize="9.5"
                              fontWeight={n.id === centerNode.id ? "700" : "600"}
                              fill="#1e293b"
                            >
                              {shortLabel}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  );
                })()}
                <div style={{ padding: "8px 12px", borderTop: "1px solid #e2e8f0", background: "#fff", fontSize: 11, color: "#64748b", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                  <span>Showing {mapData?.displayedNodes ?? 0} of {mapData?.totalMembersInCluster ?? 0} nodes · {(mapData?.edges || []).length} connections</span>
                  <span>Solid teal = existing internal link · Dashed blue = pending opportunity</span>
                </div>
              </div>

              <aside style={{ padding: 14, borderRadius: 10, border: "1px solid #e2e8f0", background: "#fff", display: "grid", gap: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: "#0f172a" }}>Node Inspector</div>
                {selectedNode ? (
                  <>
                    <div>
                      <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginBottom: 6 }}>
                        <Pill color={selectedNode.clusterRole === "pillar" ? "violet" : selectedNode.isOrphan ? "red" : "teal"}>{selectedNode.clusterRole}</Pill>
                        <Pill color="gray">{selectedNode.pageType}</Pill>
                        {selectedNode.isSecondaryMember && <Pill color="blue">cross-cluster</Pill>}
                      </div>
                      <a href={selectedNode.path} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 750, fontSize: 13.5, color: "#0f766e", textDecoration: "underline" }}>
                        {selectedNode.title}
                      </a>
                      <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}><code>{selectedNode.path}</code></div>
                    </div>
                    <div style={{ fontSize: 12, color: "#334155", display: "grid", gap: 4 }}>
                      <div>Inbound links: <strong>{selectedNode.inboundLinks}</strong> · Outbound: <strong>{selectedNode.outboundLinks}</strong></div>
                      <div>Pending opportunities: <strong>{selectedNode.availableOpportunities}</strong> · Blocked: <strong>{selectedNode.blockedOpportunities}</strong></div>
                      {selectedNode.subcategory && <div>Subcategory: <strong>{selectedNode.subcategory}</strong></div>}
                      {selectedNode.location && <div>Location: <strong>{selectedNode.location}</strong></div>}
                    </div>
                    <button
                      type="button"
                      style={subtleButton}
                      onClick={() => selectedNode.key && onFindPageOpportunities?.({ destinationKeys: [selectedNode.key], title: `Opportunities → ${selectedNode.title}` })}
                    >
                      <Sparkles size={12} />Inspect Link Opportunities
                    </button>
                  </>
                ) : (
                  <p style={{ fontSize: 12, color: "#64748b", margin: 0 }}>Click any node in the graph to inspect its links and opportunities.</p>
                )}
              </aside>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 4: DIAGNOSTICS */}
      {subTab === "diagnostics" && (
        <div style={{ display: "grid", gap: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div style={{ fontSize: 12.5, color: "#475569" }}>
              Investigates published vs scanned coverage gaps, failed HTML crawl URLs, canonical aliases, and category-wise reasons editable SEO pages yield zero new opportunities.
            </div>
            <button type="button" style={subtleButton} onClick={() => loadClusters({ withDiagnostics: true })} disabled={loading}>
              <RefreshCw size={12} />Re-run Diagnostics
            </button>
          </div>

          {diagnostics?.coverageDiscrepancy && (
            <div style={{ padding: 14, borderRadius: 10, border: "1px solid #cbd5e1", background: "#f8fafc", display: "grid", gap: 10 }}>
              <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800, color: "#0f172a" }}>Published vs Scanned Coverage &amp; Crawl Discrepancy Audit</h3>
              <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
                <Pill color="gray">Total published: {diagnostics.coverageDiscrepancy.totalPublishedPages}</Pill>
                <Pill color="teal">Eligible published: {diagnostics.coverageDiscrepancy.totalEligiblePublished}</Pill>
                <Pill color="green">Scanned eligible: {diagnostics.coverageDiscrepancy.totalScannedPublished}</Pill>
                <Pill color={diagnostics.coverageDiscrepancy.differencePublishedVsScanned ? "amber" : "green"}>
                  Published - Scanned diff: {diagnostics.coverageDiscrepancy.differencePublishedVsScanned}
                </Pill>
                <Pill color={diagnostics.coverageDiscrepancy.crawlFailedPages ? "red" : "green"}>
                  Failed HTML crawls: {diagnostics.coverageDiscrepancy.crawlFailedPages}
                </Pill>
                <Pill color="amber">Skipped crawls: {diagnostics.coverageDiscrepancy.crawlSkippedPages}</Pill>
                <Pill color="gray">Alias / duplicate overlaps deduplicated: {diagnostics.coverageDiscrepancy.aliasOverlapsCount}</Pill>
              </div>

              {diagnostics.coverageDiscrepancy.failedCrawls?.length > 0 && (
                <div style={{ padding: 10, borderRadius: 7, background: "#fef2f2", border: "1px solid #fecaca", fontSize: 12, color: "#991b1b" }}>
                  <strong>Failed Public HTML Crawl URL(s):</strong>
                  <ul style={{ margin: "6px 0 0 18px" }}>
                    {diagnostics.coverageDiscrepancy.failedCrawls.map((fc) => (
                      <li key={fc.path}><code>{fc.path}</code> — HTTP {fc.httpStatus ?? "N/A"} ({fc.reason})</li>
                    ))}
                  </ul>
                </div>
              )}

              {diagnostics.coverageDiscrepancy.ineligiblePublishedPages?.length > 0 && (
                <div style={{ padding: 10, borderRadius: 7, background: "#fffbeb", border: "1px solid #fde68a", fontSize: 12, color: "#92400e" }}>
                  <strong>Published Pages Excluded From Eligible Scanned Set ({diagnostics.coverageDiscrepancy.ineligiblePublishedPages.length}):</strong>
                  <ul style={{ margin: "6px 0 0 18px" }}>
                    {diagnostics.coverageDiscrepancy.ineligiblePublishedPages.map((ip) => (
                      <li key={ip.path}><code>{ip.path}</code> — {ip.validationStatus} (indexable: {String(ip.isIndexable)})</li>
                    ))}
                  </ul>
                </div>
              )}

              {diagnostics.coverageDiscrepancy.reportedUrlChecks?.length > 0 && (
                <div style={{ overflowX: "auto", border: "1px solid #e2e8f0", borderRadius: 8, background: "#fff" }}>
                  <div style={{ padding: "8px 10px", background: "#f1f5f9", fontSize: 12, fontWeight: 800, color: "#0f172a" }}>
                    Specific URL Coverage &amp; 404 Investigation (Read-Only)
                  </div>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5, minWidth: 760 }}>
                    <thead>
                      <tr style={{ background: "#f8fafc", color: "#475569", textAlign: "left" }}>
                        <th style={{ padding: 8 }}>URL</th>
                        <th style={{ padding: 8 }}>DB Status</th>
                        <th style={{ padding: 8 }}>Sitemap · Scanned</th>
                        <th style={{ padding: 8 }}>HTTP · Status</th>
                        <th style={{ padding: 8 }}>In / Out</th>
                        <th style={{ padding: 8 }}>Recommendation</th>
                      </tr>
                    </thead>
                    <tbody>
                      {diagnostics.coverageDiscrepancy.reportedUrlChecks.map((u) => (
                        <tr key={u.path} style={{ borderTop: "1px solid #e2e8f0" }}>
                          <td style={{ padding: 8 }}>
                            <a href={u.path} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 700, color: "#0f766e" }}><code>{u.path}</code></a>
                          </td>
                          <td style={{ padding: 8 }}>{u.dbStatus}{u.dbSeoPageId ? ` (#${u.dbSeoPageId})` : ""}</td>
                          <td style={{ padding: 8 }}>{u.inSitemap ? "In sitemap" : "Not in sitemap"} · {u.sourceWasScanned ? "Scanned" : "Unscanned"}</td>
                          <td style={{ padding: 8 }}>
                            <Pill color={u.isEligible ? "green" : "red"}>
                              {u.httpStatus ? `HTTP ${u.httpStatus} · ` : ""}{u.validationStatus}
                            </Pill>
                          </td>
                          <td style={{ padding: 8 }}>{u.inboundLinks} in / {u.outboundLinks ?? "—"} out</td>
                          <td style={{ padding: 8, color: "#334155" }}>{u.recommendation}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {diagnostics?.editableSeoOverview && (
            <div style={{ padding: 14, borderRadius: 10, border: "1px solid #e2e8f0", background: "#fff", display: "grid", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800, color: "#0f172a" }}>
                  Global Source Capacity Audit ({diagnostics.editableSeoOverview.sourcesWithCapacity}/{diagnostics.editableSeoOverview.totalEditableSeoSources} editable SEO pages with spare capacity · active mode: {diagnostics.editableSeoOverview.activePolicyMode || "fixed"})
                </h3>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <Pill color="gray">Contextual links: {diagnostics.editableSeoOverview.totalContextualLinks ?? 0}</Pill>
                  <Pill color="teal">CTA/Non-ctx excluded: {diagnostics.editableSeoOverview.totalNonContextualExcluded ?? 0}</Pill>
                  {diagnostics.editableSeoOverview.adaptiveModeComparison && (
                    <Pill color="green">
                      Dry-Run Adaptive spare pages: {diagnostics.editableSeoOverview.adaptiveModeComparison.pagesWithSpareCapacity}/{diagnostics.editableSeoOverview.totalEditableSeoSources} (+{diagnostics.editableSeoOverview.adaptiveModeComparison.netAdditionalSpareSlots} slots)
                    </Pill>
                  )}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {diagnostics.editableSeoOverview.sources.slice(0, 12).map((src) => (
                  <div key={src.id} style={{ padding: "8px 10px", borderRadius: 7, border: `1px solid ${src.overLimit ? "#fecaca" : "#e2e8f0"}`, background: src.overLimit ? "#fffafa" : "#f8fafc", fontSize: 12 }}>
                    <div style={{ fontWeight: 700, color: "#0f172a" }}>{src.h1Title}</div>
                    <div style={{ color: src.overLimit ? "#b91c1c" : "#475569", marginTop: 2 }}>
                      <code>/{src.slug}</code> · {src.wordCount ?? 0} words · <strong>{src.currentLinks}/{src.maxLinksPerPage} ctx links</strong> (Adaptive limit: {src.adaptiveLimit ?? src.maxLinksPerPage})
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {diagnostics?.categoryDiagnostics && (
            <div style={{ overflowX: "auto", border: "1px solid #e2e8f0", borderRadius: 9 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5, minWidth: 1080 }}>
                <thead>
                  <tr style={{ background: "#f8fafc", color: "#475569", textAlign: "left" }}>
                    <th style={{ padding: 9 }}>Category</th>
                    <th style={{ padding: 9 }}>Source Level (Cat SEO / Spare / At Limit)</th>
                    <th style={{ padding: 9 }}>Missing KW Rules (All / Orphans)</th>
                    <th style={{ padding: 9 }}>No Anchor Match</th>
                    <th style={{ padding: 9 }}>True Missing Paragraph</th>
                    <th style={{ padding: 9 }}>Candidate Limit Exhausted</th>
                    <th style={{ padding: 9 }}>Already Linked (HTML / Dest)</th>
                    <th style={{ padding: 9 }}>Rejected Combos</th>
                    <th style={{ padding: 9 }}>Low Rel / Mismatch</th>
                    <th style={{ padding: 9 }}>Valid Opps</th>
                  </tr>
                </thead>
                <tbody>
                  {diagnostics.categoryDiagnostics.map((cd) => {
                    const sl = cd.sourceLevel || {};
                    const dl = cd.destinationLevel || {};
                    const cl = cd.candidateLevel || {};
                    return (
                      <tr key={cd.categoryId} style={{ borderTop: "1px solid #e2e8f0" }}>
                        <td style={{ padding: 9, fontWeight: 750, color: "#0f172a" }}>
                          {cd.categoryName} <span style={{ fontWeight: 500, color: "#64748b" }}>({cd.totalMembers})</span>
                        </td>
                        <td style={{ padding: 9 }}>{sl.editableSeoSourcesInCat ?? cd.editableSeoSourcesInCat} src ({sl.editableSeoWithSpareCapacity ?? 0} spare / {sl.editableSeoAtLimit ?? cd.editableSeoOverLimitInCat} full)</td>
                        <td style={{ padding: 9, fontWeight: 700, color: (dl.missingKeywordRules ?? cd.reasons.missingKeywordMappings) > 0 ? "#b45309" : "#15803d" }}>
                          {dl.missingKeywordRules ?? cd.reasons.missingKeywordMappings} ({dl.orphansMissingKeywordRules ?? 0} orphan)
                        </td>
                        <td style={{ padding: 9 }}>{dl.noMatchingAnchorOccurrences ?? 0}</td>
                        <td style={{ padding: 9 }}>{dl.actualMissingRelevantParagraphs ?? cd.reasons.missingSourceParagraphs}</td>
                        <td style={{ padding: 9 }}>{cl.sourceCapacityExhausted ?? cd.reasons.linkLimitReached}</td>
                        <td style={{ padding: 9 }}>{cl.existingHyperlinks ?? 0} / {cl.existingDestinationLinks ?? 0}</td>
                        <td style={{ padding: 9 }}>{cl.previouslyRejectedCombinations ?? cd.reasons.rejectedDuplicates}</td>
                        <td style={{ padding: 9 }}>{cl.lowRelevance ?? 0} / {cl.topicMismatch ?? 0}</td>
                        <td style={{ padding: 9, color: (cl.validOpportunities ?? cd.validOpportunities) > 0 ? "#15803d" : "#64748b", fontWeight: 700 }}>
                          {cl.validOpportunities ?? cd.validOpportunities}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODAL: CREATE / EDIT CATEGORY */}
      {catModal && (
        <div role="dialog" aria-modal="true" onClick={() => setCatModal(null)} style={{ position: "fixed", inset: 0, zIndex: 1250, padding: 18, background: "rgba(15,23,42,.56)", display: "grid", placeItems: "center" }}>
          <form onSubmit={saveCategoryModal} onClick={(e) => e.stopPropagation()} style={{ ...cardStyle, width: "min(520px, 100%)", padding: 20, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>{catModal.mode === "create" ? "Create Medical Category" : `Edit Category: ${catModal.name}`}</h3>
              <button type="button" onClick={() => setCatModal(null)} style={{ ...subtleButton, padding: 6 }}><X size={14} /></button>
            </div>
            <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Category Name
              <input required minLength={2} style={{ ...inputStyle, marginTop: 4 }} value={catModal.name} onChange={(e) => setCatModal({ ...catModal, name: e.target.value })} />
            </label>
            <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Description
              <textarea rows={2} style={{ ...inputStyle, marginTop: 4 }} value={catModal.description} onChange={(e) => setCatModal({ ...catModal, description: e.target.value })} />
            </label>
            <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Subcategories (comma or newline separated)
              <textarea rows={3} style={{ ...inputStyle, marginTop: 4 }} value={catModal.subcategoriesText} onChange={(e) => setCatModal({ ...catModal, subcategoriesText: e.target.value })} />
            </label>
            <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Accent Color
              <input type="color" style={{ ...inputStyle, width: 80, padding: 4, marginTop: 4 }} value={catModal.color} onChange={(e) => setCatModal({ ...catModal, color: e.target.value })} />
            </label>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" style={subtleButton} onClick={() => setCatModal(null)}>Cancel</button>
              <button type="submit" style={primaryButton} disabled={busy}>Save Category</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: CREATE SUBCATEGORY */}
      {subcatModal && (
        <div role="dialog" aria-modal="true" onClick={() => setSubcatModal(null)} style={{ position: "fixed", inset: 0, zIndex: 1250, padding: 18, background: "rgba(15,23,42,.56)", display: "grid", placeItems: "center" }}>
          <form onSubmit={saveSubcategory} onClick={(e) => e.stopPropagation()} style={{ ...cardStyle, width: "min(440px, 100%)", padding: 20, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Add Subcategory</h3>
              <button type="button" onClick={() => setSubcatModal(null)} style={{ ...subtleButton, padding: 6 }}><X size={14} /></button>
            </div>
            <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Parent Category
              <select style={{ ...inputStyle, marginTop: 4 }} value={subcatModal.categoryId} onChange={(e) => setSubcatModal({ ...subcatModal, categoryId: e.target.value })}>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Subcategory Name
              <input required minLength={2} style={{ ...inputStyle, marginTop: 4 }} value={subcatModal.subcategoryName} onChange={(e) => setSubcatModal({ ...subcatModal, subcategoryName: e.target.value })} />
            </label>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" style={subtleButton} onClick={() => setSubcatModal(null)}>Cancel</button>
              <button type="submit" style={primaryButton} disabled={busy}>Add Subcategory</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: MERGE CATEGORIES */}
      {mergeModal && (
        <div role="dialog" aria-modal="true" onClick={() => setMergeModal(null)} style={{ position: "fixed", inset: 0, zIndex: 1250, padding: 18, background: "rgba(15,23,42,.56)", display: "grid", placeItems: "center" }}>
          <form onSubmit={executeMergeCategories} onClick={(e) => e.stopPropagation()} style={{ ...cardStyle, width: "min(460px, 100%)", padding: 20, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Merge Topic Categories</h3>
              <button type="button" onClick={() => setMergeModal(null)} style={{ ...subtleButton, padding: 6 }}><X size={14} /></button>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: "#64748b" }}>Moves all page assignments &amp; subcategories from source into target cleanly without modifying any public URLs.</p>
            <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Source Category (will be merged out)
              <select style={{ ...inputStyle, marginTop: 4 }} value={mergeModal.sourceCategoryId} onChange={(e) => setMergeModal({ ...mergeModal, sourceCategoryId: e.target.value })}>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.totalPublishedPages})</option>)}
              </select>
            </label>
            <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Target Category (will absorb pages)
              <select style={{ ...inputStyle, marginTop: 4 }} value={mergeModal.targetCategoryId} onChange={(e) => setMergeModal({ ...mergeModal, targetCategoryId: e.target.value })}>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.totalPublishedPages})</option>)}
              </select>
            </label>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" style={subtleButton} onClick={() => setMergeModal(null)}>Cancel</button>
              <button type="submit" style={primaryButton} disabled={busy || mergeModal.sourceCategoryId === mergeModal.targetCategoryId}>Merge Categories</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: MULTI-DIMENSIONAL PAGE ASSIGNMENT + PILLAR SELECTOR */}
      {assignModal && (
        <div role="dialog" aria-modal="true" onClick={() => setAssignModal(null)} style={{ position: "fixed", inset: 0, zIndex: 1250, padding: 18, background: "rgba(15,23,42,.56)", display: "grid", placeItems: "center" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ ...cardStyle, width: "min(640px, 100%)", maxHeight: "90vh", overflow: "auto", padding: 20, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Edit Multi-Dimensional Classification</h3>
                <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{assignModal.title} (<code>{assignModal.path}</code> · Page Type: <strong>{assignModal.pageType}</strong>)</div>
              </div>
              <button type="button" onClick={() => setAssignModal(null)} style={{ ...subtleButton, padding: 6 }}><X size={14} /></button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Primary Medical Category
                <select style={{ ...inputStyle, marginTop: 4 }} value={assignModal.primaryCategory} onChange={(e) => setAssignModal({ ...assignModal, primaryCategory: e.target.value, subcategory: "" })}>
                  <option value="">Uncategorized</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Subcategory
                <select style={{ ...inputStyle, marginTop: 4 }} value={assignModal.subcategory} onChange={(e) => setAssignModal({ ...assignModal, subcategory: e.target.value })}>
                  <option value="">None / General</option>
                  {(categories.find((c) => c.id === assignModal.primaryCategory)?.subcategories || []).map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Medical Condition
                <input style={{ ...inputStyle, marginTop: 4 }} value={assignModal.medicalCondition} onChange={(e) => setAssignModal({ ...assignModal, medicalCondition: e.target.value })} placeholder="e.g. Cataract, Diabetic Retinopathy" />
              </label>
              <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Treatment Type
                <input style={{ ...inputStyle, marginTop: 4 }} value={assignModal.treatmentType} onChange={(e) => setAssignModal({ ...assignModal, treatmentType: e.target.value })} placeholder="e.g. Surgical Procedure" />
              </label>
              <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Diagnostic Procedure
                <input style={{ ...inputStyle, marginTop: 4 }} value={assignModal.diagnosticProcedure} onChange={(e) => setAssignModal({ ...assignModal, diagnosticProcedure: e.target.value })} placeholder="e.g. OCT Scan" />
              </label>
              <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Location
                <input style={{ ...inputStyle, marginTop: 4 }} value={assignModal.location} onChange={(e) => setAssignModal({ ...assignModal, location: e.target.value })} placeholder="e.g. Moradabad, Bijnor" />
              </label>
              <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Search Intent
                <select style={{ ...inputStyle, marginTop: 4 }} value={assignModal.searchIntent} onChange={(e) => setAssignModal({ ...assignModal, searchIntent: e.target.value })}>
                  {["treatment", "disease", "diagnostic", "commercial", "doctor", "hospital_location", "informational"].map((i) => <option key={i} value={i}>{i}</option>)}
                </select>
              </label>
              <label style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Cluster Role
                <select style={{ ...inputStyle, marginTop: 4 }} value={assignModal.clusterRole} onChange={(e) => setAssignModal({ ...assignModal, clusterRole: e.target.value })}>
                  {["pillar", "supporting", "blog", "doctor", "location", "resource"].map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, paddingTop: 8, borderTop: "1px solid #e2e8f0" }}>
              {assignModal.primaryCategory && (
                <button type="button" style={subtleButton} disabled={busy} onClick={() => assignPillar(assignModal.primaryCategory, assignModal.path)}>
                  Set as Category Pillar Page
                </button>
              )}
              <div style={{ display: "flex", gap: 8, marginLeft: "auto" }}>
                <button type="button" style={subtleButton} onClick={() => setAssignModal(null)}>Cancel</button>
                <button
                  type="button"
                  style={primaryButton}
                  disabled={busy}
                  onClick={() =>
                    savePageAssignment({
                      pagePaths: [assignModal.path],
                      primaryCategory: assignModal.primaryCategory || "uncategorized",
                      secondaryCategories: assignModal.secondaryCategories,
                      subcategory: assignModal.subcategory,
                      medicalCondition: assignModal.medicalCondition,
                      treatmentType: assignModal.treatmentType,
                      diagnosticProcedure: assignModal.diagnosticProcedure,
                      location: assignModal.location,
                      clusterRole: assignModal.clusterRole,
                      searchIntent: assignModal.searchIntent,
                    })
                  }
                >
                  <Check size={13} />Save &amp; Lock Manual Override
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PILLAR SELECTOR */}
      {pillarModal && (
        <div role="dialog" aria-modal="true" onClick={() => setPillarModal(null)} style={{ position: "fixed", inset: 0, zIndex: 1250, padding: 18, background: "rgba(15,23,42,.56)", display: "grid", placeItems: "center" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ ...cardStyle, width: "min(620px, 100%)", maxHeight: "85vh", overflow: "auto", padding: 20, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Select Pillar Page for {pillarModal.categoryName}</h3>
              <button type="button" onClick={() => setPillarModal(null)} style={{ ...subtleButton, padding: 6 }}><X size={14} /></button>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: "#64748b" }}>Only canonical, published, indexable, non-duplicate pages are eligible to act as authoritative Pillar Pages.</p>
            <input style={inputStyle} placeholder="Filter pages in this category…" value={pillarModal.search} onChange={(e) => setPillarModal({ ...pillarModal, search: e.target.value })} />
            <div style={{ display: "grid", gap: 6, maxHeight: 340, overflow: "auto" }}>
              {pageRows
                .filter((p) => p.isPublished && p.isIndexable && p.isEligible && (!pillarModal.search || `${p.title} ${p.path}`.toLowerCase().includes(pillarModal.search.toLowerCase())))
                .map((p) => (
                  <div key={p.path} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: 9, border: "1px solid #e2e8f0", borderRadius: 7 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 12.5 }}>{p.title} <Pill color="gray">{p.pageType}</Pill></div>
                      <code style={{ fontSize: 11, color: "#64748b" }}>{p.path} · {p.inboundLinks} in</code>
                    </div>
                    <button type="button" style={p.path === pillarModal.currentPath ? primaryButton : subtleButton} disabled={busy} onClick={() => assignPillar(pillarModal.categoryId, p.path)}>
                      {p.path === pillarModal.currentPath ? "Current Pillar" : "Set Pillar"}
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CATEGORY SOURCES DISCOVERY + VALIDATION + OPPORTUNITY GENERATION */}
      {catSourcesModal && (
        <div role="dialog" aria-modal="true" onClick={() => !busy && !catSourcesModal.validating && !catSourcesModal.generating && setCatSourcesModal(null)} style={{ position: "fixed", inset: 0, zIndex: 1250, padding: 18, background: "rgba(15,23,42,.56)", display: "grid", placeItems: "center" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ ...cardStyle, width: "min(1140px, 100%)", maxHeight: "92vh", overflow: "auto", padding: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>{catSourcesModal.title}</h3>
                <div style={{ marginTop: 3, fontSize: 12, color: "#64748b" }}>
                  Capacity policy: <strong>{catSourcesModal.capacityPolicy?.mode || "fixed"}</strong> · Active rules loaded:{" "}
                  <strong>{catSourcesModal.summary?.activeKeywordRulesLoaded ?? 0}</strong> · Select validated editable matches to create pending Opportunities without altering live pages.
                </div>
              </div>
              <button type="button" onClick={() => !busy && !catSourcesModal.validating && !catSourcesModal.generating && setCatSourcesModal(null)} style={{ ...subtleButton, padding: 6 }}><X size={14} /></button>
            </div>
            {catSourcesModal.loading ? (
              <div style={{ padding: 36, textAlign: "center", color: "#64748b" }}>
                <Loader2 size={18} className="adt-spin" style={{ display: "inline", marginRight: 8 }} />
                {catSourcesModal.progressText || "Scanning source paragraphs, active keyword rules, adaptive limits, and existing history…"}
              </div>
            ) : catSourcesModal.error ? (
              <div style={{ marginTop: 14, padding: 16, borderRadius: 9, border: "1px solid #fecaca", background: "#fef2f2", color: "#991b1b", display: "grid", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 800, fontSize: 14 }}>
                  <AlertTriangle size={16} />
                  <span>Source Discovery failed</span>
                </div>
                <div style={{ fontSize: 13, lineHeight: 1.45 }}>
                  {catSourcesModal.error}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    style={primaryButton}
                    disabled={busy}
                    onClick={() =>
                      runCategorySourceFinder({
                        categoryId: catSourcesModal.categoryId,
                        allCategories: Boolean(catSourcesModal.allCategories),
                        title: catSourcesModal.title,
                      })
                    }
                  >
                    <RefreshCw size={13} />Retry Source Discovery
                  </button>
                  <button type="button" style={subtleButton} onClick={() => setCatSourcesModal(null)}>
                    Close
                  </button>
                </div>
              </div>
            ) : !catSourcesModal.results?.length || catSourcesModal.results.every((r) => !(r.destinations?.length)) ? (
              <div style={{ marginTop: 14, padding: 24, borderRadius: 9, border: "1px solid #e2e8f0", background: "#f8fafc", textAlign: "center", color: "#475569", display: "grid", gap: 8, justifyItems: "center" }}>
                <strong style={{ fontSize: 14, color: "#0f172a" }}>No eligible unresolved orphan pages found</strong>
                <div style={{ fontSize: 12.5, maxWidth: 560 }}>
                  All eligible published pages in this category either already have contextual incoming links or are awaiting canonical/indexability verification.
                </div>
                <button
                  type="button"
                  style={subtleButton}
                  disabled={busy}
                  onClick={() =>
                    runCategorySourceFinder({
                      categoryId: catSourcesModal.categoryId,
                      allCategories: Boolean(catSourcesModal.allCategories),
                      title: catSourcesModal.title,
                    })
                  }
                >
                  <RefreshCw size={13} />Re-run Discovery
                </button>
              </div>
            ) : (
              <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
                {(() => {
                  const s = catSourcesModal.summary || {};
                  const gen = catSourcesModal.generationResult?.summary || null;
                  const allMatches = getAllDiscoveredMatches();
                  const selectableMatches = allMatches.filter((m) => m.selectable);
                  const selectedCount = (catSourcesModal.selectedIds || []).filter((id) => selectableMatches.some((m) => m.id === id)).length;
                  return (
                    <>
                      <div style={{ display: "grid", gap: 6, padding: 10, borderRadius: 9, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <Pill color="gray">Orphans checked: {s.orphanDestinationsChecked ?? 0}</Pill>
                          <Pill color="green">With sources: {s.destinationsWithDiscoveredSources ?? 0}</Pill>
                          <Pill color="amber">Missing KW rules: {s.missingKeywordRules ?? 0}</Pill>
                          <Pill color="red">Canonical conflicts: {s.canonicalConflicts ?? 0}</Pill>
                          <Pill color="amber">Confirmed content gaps: {s.confirmedContentGaps ?? 0}</Pill>
                          <Pill color="teal">Active KW rules: {s.activeKeywordRulesLoaded ?? 0} (cat: {s.categoryActiveRulesLoaded ?? 0})</Pill>
                        </div>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <Pill color="gray">Exact matches: {s.exactParagraphMatches ?? 0}</Pill>
                          <Pill color="green">Passing validation: {s.candidatesPassingFinalValidation ?? 0}</Pill>
                          <Pill color="red">Rejected relevance: {s.candidatesRejectedByRelevance ?? 0}</Pill>
                          <Pill color="amber">Blocked capacity: {s.candidatesBlockedByLinkCapacity ?? 0}</Pill>
                          <Pill color="amber">Already linked: {s.alreadyLinkedOccurrences ?? 0}</Pill>
                          <Pill color="gray">Duplicates: {s.duplicateSuggestions ?? 0}</Pill>
                          <Pill color="gray">Previously rejected: {s.previouslyRejectedExactOccurrences ?? 0}</Pill>
                          <Pill color="red">Canonical blocked: {s.canonicalBlockedCandidates ?? 0}</Pill>
                          <Pill color="blue">Read-only matches: {s.readOnlySourceMatches ?? 0}</Pill>
                          <Pill color="teal">Existing pending: {s.existingPendingOpportunities ?? 0}</Pill>
                          {gen && (
                            <>
                              <Pill color="green">Newly persisted: {gen.newlyPersistedPendingOpportunities ?? 0}</Pill>
                              <Pill color={gen.databaseWriteFailures ? "red" : "gray"}>Write failures: {gen.databaseWriteFailures ?? 0}</Pill>
                            </>
                          )}
                        </div>
                      </div>

                      {gen && gen.newlyPersistedPendingOpportunities === 0 && (
                        <div style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #fecaca", background: "#fef2f2", color: "#991b1b", fontSize: 12 }}>
                          <strong>0 new pending opportunities persisted.</strong>{" "}
                          Duplicates skipped: {gen.duplicateSuggestions ?? 0} (Existing pending: {gen.existingPendingOpportunities ?? 0}) ·
                          Rejected relevance: {gen.candidatesRejectedByRelevance ?? 0} ·
                          Capacity blocked: {gen.candidatesBlockedByLinkCapacity ?? 0} ·
                          Already linked: {gen.alreadyLinkedOccurrences ?? 0} ·
                          Previously rejected: {gen.previouslyRejectedExactOccurrences ?? 0} ·
                          Read-only: {gen.readOnlySourceMatches ?? 0}.
                        </div>
                      )}

                      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            style={subtleButton}
                            disabled={catSourcesModal.validating || catSourcesModal.generating || !selectableMatches.length}
                            onClick={() => setCatSourcesModal((curr) => ({ ...curr, selectedIds: selectableMatches.map((m) => m.id) }))}
                          >
                            Select All Valid ({selectableMatches.length})
                          </button>
                          <button
                            type="button"
                            style={subtleButton}
                            disabled={catSourcesModal.validating || catSourcesModal.generating || !catSourcesModal.selectedIds?.length}
                            onClick={() => setCatSourcesModal((curr) => ({ ...curr, selectedIds: [] }))}
                          >
                            Deselect All
                          </button>
                          <button
                            type="button"
                            style={subtleButton}
                            disabled={catSourcesModal.validating || catSourcesModal.generating || !allMatches.length}
                            onClick={validateSelectedCategorySources}
                          >
                            {catSourcesModal.validating ? <Loader2 size={13} className="adt-spin" /> : <Check size={13} />}
                            {catSourcesModal.validating ? "Validating…" : "Validate Selected Sources"}
                          </button>
                          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "#475569", padding: "0 6px", cursor: "pointer" }}>
                            <input
                              type="checkbox"
                              checked={Boolean(catSourcesModal.showDiagnostics)}
                              onChange={(e) => setCatSourcesModal((curr) => (curr ? { ...curr, showDiagnostics: e.target.checked } : curr))}
                            />
                            Show already-linked / blocked diagnostics ({allMatches.filter((m) => !m.selectable && m.validationStatus !== "read_only_source").length})
                          </label>
                        </div>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            style={subtleButton}
                            onClick={() => exportDiscoveryDiagnosticsFile("xlsx")}
                          >
                            <Download size={13} />Export Discovery Diagnostics
                          </button>
                          {(gen || (s.existingPendingOpportunities ?? 0) > 0) && (
                            <button
                              type="button"
                              style={{ ...subtleButton, color: "#0f766e", borderColor: "#99f6e4", background: "#f0fdfa" }}
                              onClick={() => {
                                const cid = catSourcesModal.categoryId;
                                setCatSourcesModal(null);
                                onViewCreatedOpportunities?.({ categoryId: cid });
                              }}
                            >
                              <Eye size={13} />View Created Opportunities
                            </button>
                          )}
                          <button
                            type="button"
                            style={primaryButton}
                            disabled={catSourcesModal.generating || catSourcesModal.validating || selectedCount === 0}
                            onClick={generateSelectedCategoryOpportunities}
                          >
                            {catSourcesModal.generating ? <Loader2 size={13} className="adt-spin" /> : <Sparkles size={13} />}
                            {catSourcesModal.generating ? "Persisting…" : `Generate Selected Opportunities (${selectedCount})`}
                          </button>
                        </div>
                      </div>
                    </>
                  );
                })()}

                {catSourcesModal.results.map((catRes) => (
                  <div key={catRes.categoryId} style={{ padding: 12, borderRadius: 9, border: "1px solid #cbd5e1", background: "#f8fafc" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
                      <strong style={{ fontSize: 14 }}>{catRes.categoryName}</strong>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <Pill color="gray">Orphans checked: {catRes.orphanChecked}</Pill>
                        <Pill color="green">With sources: {catRes.withSourcesCount}</Pill>
                        <Pill color="amber">Missing KW rules: {catRes.missingKeywordRulesCount ?? 0}</Pill>
                        <Pill color="amber">Content gaps: {catRes.contentGapCount}</Pill>
                      </div>
                    </div>
                    <div style={{ display: "grid", gap: 10 }}>
                      {catRes.destinations.map((d) => (
                        <div key={d.destination.path} style={{ padding: 10, borderRadius: 8, background: "#fff", border: "1px solid #e2e8f0", fontSize: 12 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                            <div style={{ fontWeight: 750 }}>
                              <a href={d.destination.path} target="_blank" rel="noopener noreferrer" style={{ color: "#0f766e" }}>{d.destination.title}</a>
                              {" "}
                              <code style={{ fontSize: 11, color: "#64748b", fontWeight: 400 }}>{d.destination.canonicalUrl || d.destination.path}</code>
                            </div>
                            <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                              {d.missingKeywordRule ? (
                                <Pill color="amber">Missing keyword rule</Pill>
                              ) : (
                                <Pill color="teal">{d.activeKeywordRulesCount ?? 0} active rule(s)</Pill>
                              )}
                              <Pill color={d.validMatchesCount > 0 ? "green" : d.statusKind === "confirmed_content_gap" ? "amber" : "gray"}>
                                {d.statusKind === "valid_sources_available"
                                  ? `${d.validMatchesCount} valid source(s)`
                                  : d.statusKind === "missing_keyword_rule"
                                  ? "Missing keyword rule (not confirmed content gap)"
                                  : d.statusKind === "sources_blocked"
                                  ? `${d.alternatives.length} candidate(s) blocked`
                                  : d.statusKind === "read_only_sources_only"
                                  ? `${d.alternatives.length} read-only source(s)`
                                  : d.statusKind === "existing_pending_or_applied"
                                  ? "Pending/Applied suggestion exists"
                                  : d.statusKind === "canonical_conflict"
                                  ? "Canonical conflict"
                                  : "Confirmed content gap"}
                              </Pill>
                            </div>
                          </div>

                          {(() => {
                            const visibleAlternatives = (d.alternatives || []).filter(
                              (m) =>
                                catSourcesModal.showDiagnostics ||
                                m.selectable ||
                                m.validationStatus === "read_only_source"
                            );
                            if (visibleAlternatives.length > 0) {
                              return (
                                <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
                                  {visibleAlternatives.map((m) => {
                                const isChecked = (catSourcesModal.selectedIds || []).includes(m.id) && m.selectable;
                                const statusColor =
                                  m.validationStatus === "valid"
                                    ? "green"
                                    : m.validationStatus === "manual_review"
                                    ? "amber"
                                    : m.validationStatus === "read_only_source"
                                    ? "blue"
                                    : "red";
                                return (
                                  <label
                                    key={m.id}
                                    style={{
                                      display: "grid",
                                      gridTemplateColumns: "20px minmax(0,1fr)",
                                      gap: 8,
                                      padding: "8px 10px",
                                      borderRadius: 7,
                                      border: `1px solid ${m.selectable ? "#bbf7d0" : "#e2e8f0"}`,
                                      background: m.selectable ? "#f0fdf4" : "#f8fafc",
                                      alignItems: "start",
                                      cursor: m.selectable ? "pointer" : "default",
                                    }}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={!m.selectable || catSourcesModal.generating || catSourcesModal.validating}
                                      checked={isChecked}
                                      onChange={(e) => {
                                        const checked = e.target.checked;
                                        setCatSourcesModal((curr) => {
                                          const set = new Set(curr?.selectedIds || []);
                                          if (checked) set.add(m.id);
                                          else set.delete(m.id);
                                          return curr ? { ...curr, selectedIds: [...set] } : curr;
                                        });
                                      }}
                                    />
                                    <div style={{ display: "grid", gap: 4 }}>
                                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                                        <Pill color={m.editable ? "teal" : "blue"}>{m.sourceLabel}</Pill>
                                        <a href={m.sourcePath} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 750, color: "#0f172a" }}>
                                          {m.sourceTitle}
                                        </a>
                                        <code style={{ fontSize: 11, color: "#64748b" }}>{m.sourcePath}</code>
                                        <Pill color={statusColor}>{m.validationStatus}</Pill>
                                        <Pill color={m.badgeColor || "gray"}>
                                          Discovery {m.discoveryScore}/100 · Final {m.finalRelevanceScore}/100
                                        </Pill>
                                        <Pill color={m.remainingCapacity > 0 ? "gray" : "red"}>
                                          Links: {m.sourceCurrentLinks}/{m.sourceMaxLinks} (Rem: {m.remainingCapacity} · {m.capacityMode})
                                        </Pill>
                                      </div>
                                      <div style={{ fontSize: 11.5, color: "#334155" }}>
                                        <strong>Anchor:</strong> “{m.anchorText}” ·{" "}
                                        <strong>Rule:</strong> {m.activeKeywordRule} ·{" "}
                                        <strong>Section:</strong> {m.sectionHeading}
                                      </div>
                                      <div style={{ fontSize: 11, color: "#475569", background: "#fff", padding: "5px 7px", borderRadius: 5, border: "1px solid #e2e8f0" }}>
                                        {m.paragraphPreview}
                                      </div>
                                      {m.blockingReason && (
                                        <div style={{ fontSize: 11, color: m.validationStatus === "read_only_source" ? "#1d4ed8" : "#b91c1c" }}>
                                          <strong>Status note:</strong> {m.blockingReason}
                                        </div>
                                      )}
                                      {m.persistedStatus && (
                                        <div style={{ fontSize: 11, color: "#0f766e", fontWeight: 700 }}>
                                          Action result: {m.persistedStatus}
                                        </div>
                                      )}
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                              );
                            }
                            if ((d.alternatives || []).length > 0) {
                              return (
                                <div style={{ marginTop: 6, fontSize: 11.5, color: "#64748b" }}>
                                  {(d.alternatives || []).length} already-applied / already-linked / blocked diagnostic candidate(s) hidden. Enable “Show already-linked / blocked diagnostics” above to inspect.
                                </div>
                              );
                            }
                            return d.contentOpportunity ? (
                              <div style={{ marginTop: 6, color: "#92400e", fontSize: 11.5 }}>
                                Suggested blog/paragraph: {d.contentOpportunity.recommendedBlogTopic}
                              </div>
                            ) : null;
                          })()}
                        </div>
                      ))}
                      {!catRes.destinations.length && <div style={{ fontSize: 12, color: "#64748b" }}>No unresolved orphan destinations in this category.</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
