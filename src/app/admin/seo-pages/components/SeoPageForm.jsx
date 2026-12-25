"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  ArrowLeft,
  ArrowRight,
  Save,
  Loader2,
  RefreshCw,
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  Layers,
  Sparkles,
  FileText,
  CheckCircle2,
  ListOrdered,
  CheckSquare,
  AlertCircle,
  Eye,
  Code,
  UserCheck,
  Link2,
  Search,
  X,
  Stethoscope,
  ExternalLink,
  Clock,
} from "lucide-react";
import ImageUpload from "../../components/ImageUpload";
import { toast } from "../../components/Toast";
import { normalizeCanonicalUrl } from "@/lib/siteUrl";
import {
  getCachedSeoReferences,
  fetchSeoReferences,
  invalidateSeoReferencesCache,
  getSavedSeoPagesListUrl,
} from "../seoReferencesCache";
import "../../admin.css";
import "../../components/datatable.css";

const RichHtmlEditor = dynamic(() => import("./RichHtmlEditor"), {
  ssr: false,
  loading: () => (
    <div
      className="adt-skeleton"
      style={{
        height: 170,
        borderRadius: 6,
        border: "1px solid #e2e8f0",
      }}
    />
  ),
});

const FloatingVerticalToolbar = dynamic(() => import("./FloatingVerticalToolbar"), {
  ssr: false,
});

const SeoPagePreviewModal = dynamic(() => import("./SeoPagePreviewModal"), {
  ssr: false,
});

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

function buildInitialFormState(initialData, isEditing) {
  return {
    slug: initialData?.slug || "",
    status: initialData?.status || "published",
    noindex: Boolean(initialData?.noindex),
    metaTitle: initialData?.metaTitle || "",
    metaDescription: initialData?.metaDescription || "",
    keywords: initialData?.keywords || "",
    canonicalUrl: initialData?.canonicalUrl
      ? normalizeCanonicalUrl(initialData.canonicalUrl)
      : initialData?.slug
      ? normalizeCanonicalUrl(initialData.slug)
      : "",
    ogImage: initialData?.ogImage || "",
    heroBadge: initialData?.heroBadge ?? (isEditing ? "" : "NABH-Accredited Eye Hospital in Moradabad"),
    h1Title: initialData?.h1Title || "",
    heroSubtitle: initialData?.heroSubtitle || "",
    heroImage: initialData?.heroImage || "",
    heroChips: Array.isArray(initialData?.heroChips) && initialData.heroChips.length > 0
      ? initialData.heroChips
      : [
        { label: "Recovery Time", value: "24–48 Hours" },
        { label: "Procedure Time", value: "10–15 Minutes" },
        { label: "Success Rate", value: "99.8% Safety" },
      ],
    ctaPrimaryText: initialData?.ctaPrimaryText || "Book Consultation",
    ctaPrimaryLink: initialData?.ctaPrimaryLink || "https://www.oracleeyehospital.com/",
    ctaPhone: initialData?.ctaPhone || "+919458422606",
    sections: Array.isArray(initialData?.sections) && initialData.sections.length > 0
      ? initialData.sections
      : [
        {
          id: "overview",
          heading: "Overview of Treatment",
          type: "highlight",
          content: "Describe the clinical advantages and hygiene standards at Oracle Eye Hospital.",
          items: [
            "NABH-Accredited modern super-specialty eye center",
            "25,000+ surgeries successfully performed",
            "Cashless insurance and TPA facility available",
          ],
        },
      ],
    doctorIds: Array.isArray(initialData?.doctorIds) ? initialData.doctorIds : [],
    faqs: Array.isArray(initialData?.faqs) && initialData.faqs.length > 0
      ? initialData.faqs
      : [
        {
          question: "How long does the recovery take?",
          answer: "Most patients can resume light routine activities within 24 to 48 hours.",
        },
      ],
    customSchema: initialData?.schemaJson
      ? JSON.stringify(initialData.schemaJson, null, 2)
      : initialData?.customSchema || "",
    relatedIds: Array.isArray(initialData?.relatedIds) ? initialData.relatedIds : [],
    customLinks: Array.isArray(initialData?.customLinks) ? initialData.customLinks : [],
  };
}

export default function SeoPageForm({ initialData = null, doctorsList = [], allPages = [] }) {
  const router = useRouter();
  const isEditing = Boolean(initialData && initialData.id);

  // Active Tab: "seo" | "hero" | "content" | "doctors" | "related" | "schema"
  const [activeTab, setActiveTab] = useState("seo");

  // Form State
  const [form, setForm] = useState(() => buildInitialFormState(initialData, isEditing));

  // Lazy-loaded published SEO pages (for Related Links & Preview)
  const [loadedAllPages, setLoadedAllPages] = useState(() => {
    if (Array.isArray(allPages) && allPages.length > 0) return allPages;
    return getCachedSeoReferences()?.allPages || [];
  });
  const [loadingAllPages, setLoadingAllPages] = useState(false);
  const [allPagesError, setAllPagesError] = useState("");
  const [remoteSlugDuplicate, setRemoteSlugDuplicate] = useState(false);
  const [backHref, setBackHref] = useState("/admin/seo-pages");

  const [schemaUpdatedAt, setSchemaUpdatedAt] = useState(
    initialData?.schemaUpdatedAt || initialData?.schema_updated_at || null
  );
  const [schemaRatingConfirmed, setSchemaRatingConfirmed] = useState(false);
  const [schemaStatusMsg, setSchemaStatusMsg] = useState({ type: "", text: "" });

  // Local list of doctors (allows adding new doctor dynamically)
  const [localDoctors, setLocalDoctors] = useState(doctorsList || []);
  const [doctorModalOpen, setDoctorModalOpen] = useState(false);
  const [savingDoctor, setSavingDoctor] = useState(false);
  const [newDoctor, setNewDoctor] = useState({
    name: "",
    role: "Senior Eye Surgeon & Ophthalmologist",
    qualification: "MBBS, MS (Ophthalmology)",
    image: "",
    badgeText: "Senior Consultant",
    profileHref: "",
    bio: "",
    sortOrder: 0,
  });

  // Search & Pagination for Related Services & Internal Linking
  const [relatedSearch, setRelatedSearch] = useState("");
  const [relatedPageNumber, setRelatedPageNumber] = useState(1);

  const [slugLocked, setSlugLocked] = useState(isEditing);
  const [saving, setSaving] = useState(false);
  const [savingSchemaOnly, setSavingSchemaOnly] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [showPreview, setShowPreview] = useState(false);

  // Active Rich Text Editor & Section tracker for floating vertical toolbar
  const [activeEditor, setActiveEditor] = useState(null);
  const [activeSectionIdx, setActiveSectionIdx] = useState(0);

  // Draft persistence for "Add New SEO Page" and "Edit SEO Page" to prevent data loss on refresh
  const DRAFT_KEY = isEditing && initialData?.id
    ? `seo_page_edit_draft_${initialData.id}`
    : "seo_page_new_draft_v1";
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);

  // 1. Restore draft and active tab on initial mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(DRAFT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          const { _activeTab, ...savedFormData } = parsed;
          setForm((prev) => ({
            ...prev,
            ...savedFormData,
            heroBadge: savedFormData.heroBadge || (isEditing ? prev.heroBadge : "NABH-Accredited Eye Hospital in Moradabad"),
          }));
          if (savedFormData.slug) setSlugLocked(true);
          if (_activeTab) setActiveTab(_activeTab);
          setHasRestoredDraft(true);
        }
      }
    } catch {
      // ignore JSON parse or storage errors
    }
  }, [DRAFT_KEY, isEditing]);

  // 2. Auto-save form data + current active tab to localStorage (debounced by 500ms so UI remains super responsive)
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const dataToSave = {
          ...form,
          _activeTab: activeTab,
        };
        localStorage.setItem(DRAFT_KEY, JSON.stringify(dataToSave));
      } catch {
        // ignore storage errors
      }
    }, 500);

    return () => clearTimeout(timer);
  }, [form, activeTab, DRAFT_KEY]);

  // Resolve saved list URL (pagination/search/filter) and prefetch it for fast Back navigation
  useEffect(() => {
    const savedUrl = getSavedSeoPagesListUrl();
    setBackHref(savedUrl);
    router.prefetch(savedUrl);
  }, [router]);

  const ensureRelatedPagesLoaded = useCallback(async ({ force = false } = {}) => {
    if (!force && loadedAllPages.length > 0) return;

    if (!force) {
      const cached = getCachedSeoReferences();
      if (cached && Array.isArray(cached.allPages) && cached.allPages.length > 0) {
        setLoadedAllPages(cached.allPages);
        setAllPagesError("");
        return;
      }
    }

    setLoadingAllPages(true);
    setAllPagesError("");
    try {
      const refs = await fetchSeoReferences({ force });
      setLoadedAllPages(refs.allPages || []);
    } catch (err) {
      setAllPagesError(err?.message || "Failed to load related SEO pages.");
    } finally {
      setLoadingAllPages(false);
    }
  }, [loadedAllPages.length]);

  // Fetch published SEO pages lazily only when Tab 5 or Preview is opened
  useEffect(() => {
    if ((activeTab === "related" || showPreview) && loadedAllPages.length === 0) {
      ensureRelatedPagesLoaded();
    }
  }, [activeTab, showPreview, loadedAllPages.length, ensureRelatedPagesLoaded]);

  // Lightweight slug duplicate check when allPages isn't loaded yet
  useEffect(() => {
    const trimmedSlug = form.slug.trim().toLowerCase();
    if (!trimmedSlug || loadedAllPages.length > 0) {
      setRemoteSlugDuplicate(false);
      return undefined;
    }
    if (isEditing && trimmedSlug === String(initialData?.slug || "").trim().toLowerCase()) {
      setRemoteSlugDuplicate(false);
      return undefined;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ slug: trimmedSlug });
        if (initialData?.id) params.set("excludeId", String(initialData.id));
        const res = await fetch(`/api/admin/seo-pages/check-slug?${params.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => ({}));
        setRemoteSlugDuplicate(Boolean(data.exists));
      } catch {
        // ignore abort/network error
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [form.slug, loadedAllPages.length, isEditing, initialData?.id, initialData?.slug]);

  function handleDiscardDraft() {
    const confirmText = isEditing
      ? "Are you sure you want to discard your unsaved changes and reload original data?"
      : "Are you sure you want to discard this auto-saved draft and reset to default?";
    if (window.confirm(confirmText)) {
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch { }
      setForm(buildInitialFormState(initialData, isEditing));
      setSlugLocked(isEditing);
      setHasRestoredDraft(false);
      toast(isEditing ? "Unsaved changes discarded." : "Draft discarded.", "info");
    }
  }

  // Add new doctor via API and automatically select them
  async function handleCreateDoctor(e) {
    if (e) e.preventDefault();
    if (!newDoctor.name.trim()) {
      toast("Doctor name is required.", "error");
      return;
    }

    setSavingDoctor(true);
    try {
      const res = await fetch("/api/admin/doctors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newDoctor),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "Failed to add doctor.", "error");
      } else {
        invalidateSeoReferencesCache();
        toast(`Doctor "${data.name}" added successfully!`, "success");
        setLocalDoctors((prev) => [...prev, data]);
        // Auto-select this newly created doctor
        setForm((prev) => ({
          ...prev,
          doctorIds: prev.doctorIds.includes(data.id) ? prev.doctorIds : [...prev.doctorIds, data.id],
        }));
        // Reset form & close modal
        setNewDoctor({
          name: "",
          role: "Senior Eye Surgeon & Ophthalmologist",
          qualification: "MBBS, MS (Ophthalmology)",
          image: "",
          badgeText: "Senior Consultant",
          profileHref: "",
          bio: "",
          sortOrder: 0,
        });
        setDoctorModalOpen(false);
      }
    } catch {
      toast("Error creating doctor. Please check your connection.", "error");
    } finally {
      setSavingDoctor(false);
    }
  }

  // Handle H1 title change (auto-update slug if not locked)
  function handleH1Change(e) {
    const title = e.target.value;
    const generatedSlug = slugify(title);
    setForm((prev) => {
      const nextSlug = !slugLocked ? generatedSlug : prev.slug;
      const isDefaultOrCanonical =
        !prev.canonicalUrl ||
        prev.canonicalUrl.includes("oracleeyehospital.com") ||
        prev.canonicalUrl.includes("localhost");
      return {
        ...prev,
        h1Title: title,
        slug: nextSlug,
        metaTitle: !prev.metaTitle ? `${title} | Oracle Eye Hospital` : prev.metaTitle,
        canonicalUrl: isDefaultOrCanonical
          ? (nextSlug ? normalizeCanonicalUrl(nextSlug) : "")
          : prev.canonicalUrl,
      };
    });
  }

  // Handle manual slug input
  function handleSlugChange(e) {
    const clean = slugify(e.target.value);
    setSlugLocked(true);
    setForm((prev) => {
      const isDefaultOrCanonical =
        !prev.canonicalUrl ||
        prev.canonicalUrl.includes("oracleeyehospital.com") ||
        prev.canonicalUrl.includes("localhost");
      return {
        ...prev,
        slug: clean,
        canonicalUrl: isDefaultOrCanonical
          ? (clean ? normalizeCanonicalUrl(clean) : "")
          : prev.canonicalUrl,
      };
    });
  }

  // Sync slug with current H1
  function syncSlugWithH1() {
    const generated = slugify(form.h1Title);
    setForm((prev) => ({
      ...prev,
      slug: generated,
      canonicalUrl: generated ? normalizeCanonicalUrl(generated) : "",
    }));
    setSlugLocked(false);
  }

  // ── Stat Chips Helpers ─────────────────────────────────────────
  function addChip() {
    setForm((prev) => ({
      ...prev,
      heroChips: [...prev.heroChips, { label: "", value: "" }],
    }));
  }

  function updateChip(index, field, val) {
    setForm((prev) => {
      const next = [...prev.heroChips];
      next[index] = { ...next[index], [field]: val };
      return { ...prev, heroChips: next };
    });
  }

  function removeChip(index) {
    setForm((prev) => ({
      ...prev,
      heroChips: prev.heroChips.filter((_, i) => i !== index),
    }));
  }

  // ── Content Sections Helpers ────────────────────────────────────
  function addSection() {
    const newId = `section-${Date.now()}`;
    setForm((prev) => ({
      ...prev,
      sections: [
        ...prev.sections,
        {
          id: newId,
          heading: "New Section Heading",
          headingLevel: 2,
          type: "text",
          content: "",
          items: [],
        },
      ],
    }));

    // Auto-scroll to the newly created section
    setTimeout(() => {
      const el = document.getElementById(newId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        const headingInput = el.querySelector("input");
        if (headingInput) {
          headingInput.focus();
          headingInput.select();
        }
      }
    }, 120);
  }

  function updateSection(index, field, val) {
    setForm((prev) => {
      const next = [...prev.sections];
      next[index] = { ...next[index], [field]: val };
      return { ...prev, sections: next };
    });
  }

  function moveSection(index, dir) {
    const target = index + dir;
    if (target < 0 || target >= form.sections.length) return;
    setForm((prev) => {
      const next = [...prev.sections];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return { ...prev, sections: next };
    });
  }

  function removeSection(index) {
    setForm((prev) => ({
      ...prev,
      sections: prev.sections.filter((_, i) => i !== index),
    }));
  }

  // Section Items (checklist / numbered steps / highlight bullets)
  function addSectionItem(sectionIndex) {
    setForm((prev) => {
      const next = [...prev.sections];
      const curItems = Array.isArray(next[sectionIndex].items) ? next[sectionIndex].items : [];
      next[sectionIndex] = {
        ...next[sectionIndex],
        items: [...curItems, ""],
      };
      return { ...prev, sections: next };
    });
  }

  function updateSectionItem(sectionIndex, itemIndex, text) {
    setForm((prev) => {
      const next = [...prev.sections];
      const nextItems = [...(next[sectionIndex].items || [])];
      nextItems[itemIndex] = text;
      next[sectionIndex] = { ...next[sectionIndex], items: nextItems };
      return { ...prev, sections: next };
    });
  }

  function removeSectionItem(sectionIndex, itemIndex) {
    setForm((prev) => {
      const next = [...prev.sections];
      next[sectionIndex] = {
        ...next[sectionIndex],
        items: next[sectionIndex].items.filter((_, i) => i !== itemIndex),
      };
      return { ...prev, sections: next };
    });
  }

  function handleToggleExternalBullets() {
    const idx = activeSectionIdx;
    if (form.sections && form.sections[idx]) {
      const sec = form.sections[idx];
      if (sec.type === "highlight") {
        updateSection(idx, "type", "text");
      } else {
        const existingItems = Array.isArray(sec.items) && sec.items.length > 0 ? sec.items : ["", ""];
        setForm((prev) => {
          const next = [...prev.sections];
          next[idx] = {
            ...next[idx],
            type: "highlight",
            calloutHeading: next[idx].calloutHeading || "Why Choose Oracle Eye Hospital?",
            items: existingItems,
          };
          return { ...prev, sections: next };
        });
      }
    }
  }

  function handleToggleExternalNumbered() {
    const idx = activeSectionIdx;
    if (form.sections && form.sections[idx]) {
      const sec = form.sections[idx];
      if (sec.type === "numbered") {
        updateSection(idx, "type", "text");
      } else {
        const existingItems = Array.isArray(sec.items) && sec.items.length > 0 ? sec.items : ["", ""];
        setForm((prev) => {
          const next = [...prev.sections];
          next[idx] = { ...next[idx], type: "numbered", items: existingItems };
          return { ...prev, sections: next };
        });
      }
    }
  }

  // ── Doctors Multi-select ────────────────────────────────────────
  function toggleDoctor(docId) {
    setForm((prev) => {
      const has = prev.doctorIds.includes(docId);
      const next = has
        ? prev.doctorIds.filter((id) => id !== docId)
        : [...prev.doctorIds, docId];
      return { ...prev, doctorIds: next };
    });
  }

  // ── FAQs Helpers ────────────────────────────────────────────────
  function addFaq() {
    setForm((prev) => ({
      ...prev,
      faqs: [...prev.faqs, { question: "", answer: "" }],
    }));
  }

  function updateFaq(index, field, val) {
    setForm((prev) => {
      const next = [...prev.faqs];
      next[index] = { ...next[index], [field]: val };
      return { ...prev, faqs: next };
    });
  }

  function moveFaq(index, dir) {
    const target = index + dir;
    if (target < 0 || target >= form.faqs.length) return;
    setForm((prev) => {
      const next = [...prev.faqs];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return { ...prev, faqs: next };
    });
  }

  function removeFaq(index) {
    setForm((prev) => ({
      ...prev,
      faqs: prev.faqs.filter((_, i) => i !== index),
    }));
  }

  // ── Related Services Multi-select ───────────────────────────────
  function toggleRelated(pageId) {
    setForm((prev) => {
      const has = prev.relatedIds.includes(pageId);
      const next = has
        ? prev.relatedIds.filter((id) => id !== pageId)
        : [...prev.relatedIds, pageId];
      return { ...prev, relatedIds: next };
    });
  }

  // ── Custom Links Helpers (Tab 5) ─────────────────────────────────
  function addCustomLink() {
    setForm((prev) => ({
      ...prev,
      customLinks: [
        ...(Array.isArray(prev.customLinks) ? prev.customLinks : []),
        {
          title: "",
          url: "https://www.oracleeyehospital.com/",
        },
      ],
    }));
  }

  function updateCustomLink(index, field, value) {
    setForm((prev) => {
      const current = Array.isArray(prev.customLinks) ? [...prev.customLinks] : [];
      if (!current[index]) current[index] = { title: "", url: "https://www.oracleeyehospital.com/" };
      current[index] = { ...current[index], [field]: value };
      return { ...prev, customLinks: current };
    });
  }

  function removeCustomLink(index) {
    setForm((prev) => ({
      ...prev,
      customLinks: (Array.isArray(prev.customLinks) ? prev.customLinks : []).filter((_, i) => i !== index),
    }));
  }

  // ── Form Submit ─────────────────────────────────────────────────
  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMsg("");

    if (!form.h1Title.trim()) {
      setErrorMsg("H1 Title is required.");
      setActiveTab("hero");
      return;
    }

    if (!form.slug.trim()) {
      setErrorMsg("URL slug is required.");
      setActiveTab("seo");
      return;
    }

    if (isSlugDuplicate) {
      setErrorMsg(`The URL slug "${form.slug}" is already in use by another page. Please choose a unique slug.`);
      setActiveTab("seo");
      toast(`Duplicate slug: "/${form.slug}" is already taken.`, "error");
      return;
    }

    // Validate Schema JSON if provided
    let parsedSchema = null;
    if (form.customSchema && form.customSchema.trim()) {
      let text = form.customSchema.trim();
      if (text.startsWith("<script") && text.endsWith("</script>")) {
        text = text.replace(/<script[^>]*>/i, "").replace(/<\/script>$/i, "").trim();
      }
      try {
        parsedSchema = JSON.parse(text);
      } catch (err) {
        setErrorMsg(`Schema JSON Syntax Error: ${err.message}. Please fix before saving.`);
        setActiveTab("schema");
        toast("Invalid Schema JSON syntax", "error");
        return;
      }

      if (typeof parsedSchema !== "object" || parsedSchema === null) {
        setErrorMsg("Schema must be a JSON object or array of objects.");
        setActiveTab("schema");
        toast("Schema must be a JSON object or array of objects.", "error");
        return;
      }

      // Check structure: must have @type or @graph
      const items = Array.isArray(parsedSchema) ? parsedSchema : [parsedSchema];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item || typeof item !== "object" || Array.isArray(item)) {
          setErrorMsg(`Schema item at index ${i} is not a valid object.`);
          setActiveTab("schema");
          return;
        }
        if (!item["@type"] && (!Array.isArray(item["@graph"]) || item["@graph"].length === 0)) {
          setErrorMsg(`Schema item at index ${i} must contain a "@type" property or an "@graph" array.`);
          setActiveTab("schema");
          toast(`Item #${i + 1} is missing "@type"`, "error");
          return;
        }
      }

      // Check for aggregateRating / review
      const hasRating = /\b(aggregateRating|review)\b/i.test(text);
      if (hasRating && !schemaRatingConfirmed) {
        const confirmMsg =
          'Your Schema contains "aggregateRating" or "review". Google requires real, verified user reviews. Are you sure you want to save this schema?';
        if (!window.confirm(confirmMsg)) {
          setErrorMsg('Save aborted: Schema contains "aggregateRating" or "review". Please remove or confirm.');
          setActiveTab("schema");
          return;
        }
        setSchemaRatingConfirmed(true);
      }
    }

    setSaving(true);
    const endpoint = isEditing ? `/api/admin/seo-pages/${initialData.id}` : "/api/admin/seo-pages";
    const method = isEditing ? "PUT" : "POST";

    const payload = {
      ...form,
      canonicalUrl: normalizeCanonicalUrl(form.canonicalUrl || form.slug),
      schemaJson: parsedSchema,
      allowRatings: true,
    };

    try {
      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const text = await res.text();
      let data = {};
      try {
        data = JSON.parse(text);
      } catch { }

      if (!res.ok) {
        const errMsg = data.error || (text && text.length < 300 && !text.includes("<html") ? text : null) || `Failed to save SEO page. (Status ${res.status})`;
        setErrorMsg(errMsg);
        toast(errMsg, "error");
      } else {
        try {
          localStorage.removeItem(DRAFT_KEY);
        } catch { }
        invalidateSeoReferencesCache();
        toast(isEditing ? "SEO page updated!" : "SEO page created successfully!", "success");
        router.push(backHref);
        router.refresh();
      }
    } catch {
      setErrorMsg("Network error. Please try again.");
      toast("Network error. Could not connect to server.", "error");
    } finally {
      setSaving(false);
    }
  }

  // Save Schema Only (useful when editing Schema in live admin)
  async function handleSaveSchemaOnly() {
    if (!isEditing || !initialData?.id) {
      toast("Please save the entire page first before using quick schema save.", "error");
      return;
    }
    setSchemaStatusMsg({ type: "", text: "" });

    let parsedSchema = null;
    if (form.customSchema && form.customSchema.trim()) {
      let text = form.customSchema.trim();
      if (text.startsWith("<script") && text.endsWith("</script>")) {
        text = text.replace(/<script[^>]*>/i, "").replace(/<\/script>$/i, "").trim();
      }
      try {
        parsedSchema = JSON.parse(text);
      } catch (err) {
        setSchemaStatusMsg({ type: "error", text: `JSON Syntax Error: ${err.message}` });
        toast("Invalid Schema JSON syntax", "error");
        return;
      }

      if (typeof parsedSchema !== "object" || parsedSchema === null) {
        setSchemaStatusMsg({ type: "error", text: "Schema must be a JSON object or array of objects." });
        return;
      }

      const items = Array.isArray(parsedSchema) ? parsedSchema : [parsedSchema];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item || typeof item !== "object" || Array.isArray(item)) {
          setSchemaStatusMsg({ type: "error", text: `Item #${i + 1} is not a valid object.` });
          return;
        }
        if (!item["@type"] && (!Array.isArray(item["@graph"]) || item["@graph"].length === 0)) {
          setSchemaStatusMsg({ type: "error", text: `Item #${i + 1} must contain "@type" or "@graph".` });
          return;
        }
      }

      const hasRating = /\b(aggregateRating|review)\b/i.test(text);
      if (hasRating && !schemaRatingConfirmed) {
        if (!window.confirm('Schema contains "aggregateRating" or "review". Confirm to proceed?')) {
          setSchemaStatusMsg({ type: "warning", text: 'Save cancelled: contains "aggregateRating" / "review".' });
          return;
        }
        setSchemaRatingConfirmed(true);
      }
    }

    setSavingSchemaOnly(true);
    try {
      const res = await fetch(`/api/admin/seo-pages/${initialData.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schemaJson: parsedSchema,
          allowRatings: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSchemaStatusMsg({ type: "error", text: data.error || "Failed to save schema." });
        toast(data.error || "Failed to save schema", "error");
      } else {
        const now = new Date();
        setSchemaUpdatedAt(now);
        setSchemaStatusMsg({ type: "success", text: "Schema saved and page revalidated successfully!" });
        toast("Schema updated and page cache refreshed!", "success");
      }
    } catch {
      setSchemaStatusMsg({ type: "error", text: "Network error saving schema." });
      toast("Network error", "error");
    } finally {
      setSavingSchemaOnly(false);
    }
  }

  // Tab Order definitions
  const TABS_ORDER = ["seo", "hero", "content", "doctors", "related", "schema"];
  const currentTabIndex = TABS_ORDER.indexOf(activeTab);
  const isFirstTab = currentTabIndex === 0;
  const isLastTab = currentTabIndex === TABS_ORDER.length - 1;

  function goToNextTab() {
    if (currentTabIndex < TABS_ORDER.length - 1) {
      setActiveTab(TABS_ORDER[currentTabIndex + 1]);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function goToPrevTab() {
    if (currentTabIndex > 0) {
      setActiveTab(TABS_ORDER[currentTabIndex - 1]);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  // Filter other pages for related selection (exclude self) and sort selected/in-use links first
  const availableRelatedPages = useMemo(() => {
    const selectedSet = new Set(Array.isArray(form.relatedIds) ? form.relatedIds : []);
    return loadedAllPages
      .filter((p) => p.id !== initialData?.id)
      .sort((a, b) => {
        const aSelected = selectedSet.has(a.id) ? 0 : 1;
        const bSelected = selectedSet.has(b.id) ? 0 : 1;
        if (aSelected !== bSelected) return aSelected - bSelected;
        return String(a.h1Title || "").localeCompare(String(b.h1Title || ""));
      });
  }, [loadedAllPages, initialData?.id, form.relatedIds]);

  // Search filtered pages for internal linking
  const filteredRelatedPages = useMemo(() => {
    if (!relatedSearch.trim()) return availableRelatedPages;
    const q = relatedSearch.toLowerCase().trim();
    return availableRelatedPages.filter((page) => (
      page.h1Title?.toLowerCase().includes(q) ||
      page.slug?.toLowerCase().includes(q) ||
      page.metaTitle?.toLowerCase().includes(q)
    ));
  }, [availableRelatedPages, relatedSearch]);

  // Pagination for Related Pages: 20 items per page
  const RELATED_PER_PAGE = 20;
  const totalRelatedPages = Math.ceil(filteredRelatedPages.length / RELATED_PER_PAGE) || 1;
  const currentRelatedPage = Math.min(Math.max(1, relatedPageNumber), totalRelatedPages);
  const paginatedRelatedPages = useMemo(() => {
    return filteredRelatedPages.slice(
      (currentRelatedPage - 1) * RELATED_PER_PAGE,
      currentRelatedPage * RELATED_PER_PAGE
    );
  }, [filteredRelatedPages, currentRelatedPage]);

  // Check if current slug is already taken by another page
  const isSlugDuplicate = useMemo(() => {
    const cleanSlug = form.slug.toLowerCase().trim();
    if (!cleanSlug) return false;
    if (loadedAllPages.length > 0) {
      return loadedAllPages.some(
        (p) =>
          p.slug?.toLowerCase().trim() === cleanSlug &&
          p.id !== initialData?.id
      );
    }
    return remoteSlugDuplicate;
  }, [form.slug, loadedAllPages, initialData?.id, remoteSlugDuplicate]);

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", paddingBottom: 60 }}>
      {/* Top Header Card - Slim, Sleek, Sticky & Single-line */}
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
        <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0, flex: 1 }}>
          <Link
            href={backHref}
            onMouseEnter={() => router.prefetch(backHref)}
            title="Back to SEO Pages List"
            style={{
              height: 32,
              padding: "0 11px",
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              color: "#475569",
              textDecoration: "none",
              borderRadius: 6,
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontSize: 12,
              fontWeight: 600,
              whiteSpace: "nowrap",
              flexShrink: 0,
              transition: "all 0.15s ease",
            }}
          >
            <ArrowLeft size={14} />
            <span>Back</span>
          </Link>

          <div style={{ minWidth: 0, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "nowrap" }}>
              <h2
                style={{
                  margin: 0,
                  fontSize: 15,
                  fontWeight: 700,
                  color: "#0f172a",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  maxWidth: 420,
                  lineHeight: 1.3,
                }}
                title={form.h1Title || "SEO Page"}
              >
                {isEditing ? `Edit: ${form.h1Title || "SEO Page"}` : "Add New SEO Page"}
              </h2>

              {hasRestoredDraft && (
                <span
                  style={{
                    background: "#ecfdf5",
                    color: "#059669",
                    border: "1px solid #bbf7d0",
                    fontSize: 10.5,
                    fontWeight: 600,
                    padding: "2px 7px",
                    borderRadius: 12,
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                  }}
                >
                  ● Draft Restored
                </span>
              )}
            </div>

            <div
              style={{
                fontSize: 11,
                color: "#64748b",
                marginTop: 2,
                display: "flex",
                alignItems: "center",
                gap: 8,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                Path:{" "}
                <code
                  style={{
                    background: "#f1f5f9",
                    padding: "1px 5px",
                    borderRadius: 4,
                    color: "#0f766e",
                    fontSize: 11,
                  }}
                >
                  /{form.slug || "[slug]"}
                </code>
              </span>
              {hasRestoredDraft && (
                <>
                  <span style={{ color: "#cbd5e1" }}>•</span>
                  <button
                    type="button"
                    onClick={handleDiscardDraft}
                    style={{
                      background: "transparent",
                      border: 0,
                      color: "#ef4444",
                      fontSize: 11,
                      cursor: "pointer",
                      textDecoration: "underline",
                      padding: 0,
                      whiteSpace: "nowrap",
                      flexShrink: 0,
                    }}
                  >
                    {isEditing ? "Discard Changes" : "Discard Draft"}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Action Controls */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          {/* Status Toggle Pill */}
          <button
            type="button"
            onClick={() =>
              setForm((prev) => ({
                ...prev,
                status: prev.status === "published" ? "draft" : "published",
              }))
            }
            style={{
              height: 32,
              padding: "0 10px",
              fontSize: 11.5,
              fontWeight: 600,
              cursor: "pointer",
              borderRadius: 6,
              border: form.status === "published" ? "1px solid #a7f3d0" : "1px solid #fecaca",
              background: form.status === "published" ? "#ecfdf5" : "#fef2f2",
              color: form.status === "published" ? "#059669" : "#dc2626",
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              whiteSpace: "nowrap",
            }}
            title={form.status === "published" ? "Status: Published (Click to switch to Draft)" : "Status: Draft (Click to Publish)"}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: "50%",
                background: form.status === "published" ? "#10b981" : "#ef4444",
              }}
            />
            {form.status === "published" ? "Published" : "Draft"}
          </button>

          {isEditing && form.slug && (
            <a
              href={`/${String(form.slug || "").trim().replace(/^\/+/, "")}`}
              target="_blank"
              rel="noopener noreferrer"
              title="View live published page"
              style={{
                height: 32,
                padding: "0 11px",
                background: "#ffffff",
                color: "#0f766e",
                border: "1px solid #ccfbf1",
                borderRadius: 6,
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                fontSize: 12,
                fontWeight: 600,
                whiteSpace: "nowrap",
                boxShadow: "0 1px 2px rgba(0,0,0,0.03)",
              }}
            >
              <ExternalLink size={13} />
              <span>View Live</span>
            </a>
          )}

          <button
            type="button"
            onMouseEnter={() => {
              import("./SeoPagePreviewModal");
              if (loadedAllPages.length === 0) ensureRelatedPagesLoaded();
            }}
            onClick={() => setShowPreview(true)}
            title="Preview Page"
            style={{
              height: 32,
              padding: "0 11px",
              background: "#ffffff",
              color: "#0284c7",
              border: "1px solid #e0f2fe",
              borderRadius: 6,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontSize: 12,
              fontWeight: 600,
              whiteSpace: "nowrap",
              boxShadow: "0 1px 2px rgba(0,0,0,0.03)",
            }}
          >
            <Eye size={13} />
            <span>Preview</span>
          </button>

          {(!isEditing && !isLastTab) ? (
            <button
              type="button"
              onClick={goToNextTab}
              style={{
                height: 32,
                padding: "0 13px",
                background: "#0d9488",
                color: "#ffffff",
                border: "1px solid #0f766e",
                borderRadius: 6,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                fontSize: 12,
                fontWeight: 600,
                whiteSpace: "nowrap",
                boxShadow: "0 1px 2px rgba(13, 148, 136, 0.2)",
              }}
            >
              <span>Next</span> <ArrowRight size={13} />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving}
              style={{
                height: 32,
                padding: "0 13px",
                background: "#0d9488",
                color: "#ffffff",
                border: "1px solid #0f766e",
                borderRadius: 6,
                cursor: saving ? "not-allowed" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                fontSize: 12,
                fontWeight: 600,
                whiteSpace: "nowrap",
                opacity: saving ? 0.7 : 1,
                boxShadow: "0 1px 2px rgba(13, 148, 136, 0.2)",
              }}
            >
              {saving ? (
                <>
                  <Loader2 size={13} className="adt-spin" /> <span>Saving…</span>
                </>
              ) : (
                <>
                  <Save size={13} /> <span>{isEditing ? "Save Page" : "Publish"}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div
          style={{
            padding: "12px 16px",
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            borderRadius: 8,
            marginBottom: 20,
            display: "flex",
            alignItems: "center",
            gap: 10,
            fontSize: 14,
          }}
        >
          <AlertCircle size={18} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Tabs Navigation */}
      <div
        style={{
          display: "flex",
          gap: 6,
          background: "#ffffff",
          padding: "8px 12px",
          borderRadius: "8px 8px 0 0",
          border: "1px solid #e5e7eb",
          borderBottom: "none",
          overflowX: "auto",
        }}
      >
        {[
          { id: "seo", label: "1. SEO & Metadata", icon: Sparkles },
          { id: "hero", label: "2. Hero Banner", icon: Layers },
          {
            id: "content",
            label: `3. Content & FAQs`,
            icon: FileText,
          },
          {
            id: "doctors",
            label: `4. Specialist Doctors`,
            icon: UserCheck,
          },
          {
            id: "related",
            label: `5. Related Links`,
            icon: Link2,
          },
          {
            id: "schema",
            label: `6. Schema (JSON-LD) ${form.customSchema?.trim() ? "✓" : ""}`,
            icon: Code,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onMouseEnter={() => {
                if (tab.id === "content") {
                  import("./RichHtmlEditor");
                  import("./FloatingVerticalToolbar");
                } else if (tab.id === "related" && loadedAllPages.length === 0) {
                  ensureRelatedPagesLoaded();
                }
              }}
              onClick={() => setActiveTab(tab.id)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "8px 14px",
                borderRadius: 6,
                fontSize: 13,
                fontWeight: 600,
                border: "none",
                cursor: "pointer",
                background: isActive ? "#0d9488" : "transparent",
                color: isActive ? "#ffffff" : "#4b5563",
                transition: "all 0.15s ease",
                whiteSpace: "nowrap",
              }}
            >
              <Icon size={15} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Form Content Area */}
      <div
        className="adt-content-card"
        style={{
          borderRadius: "0 0 8px 8px",
          borderTop: "1px solid #e5e7eb",
          padding: 24,
        }}
      >
        <form onSubmit={handleSubmit}>
          {/* ======================================================== */}
          {/* TAB 1: SEO & METADATA */}
          {/* ======================================================== */}
          {activeTab === "seo" && (
            <div style={{ display: "grid", gap: 20 }}>
              <h3 style={{ margin: "0 0 10px 0", fontSize: 16, color: "#111827", fontWeight: 700 }}>
                Search Engine Optimization &amp; Indexing
              </h3>

              {/* URL Slug */}
              <div className="adt-field">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <label>
                    URL Slug * <span style={{ color: "#6b7280", fontWeight: 400 }}>(e.g. cataract-surgery-in-moradabad)</span>
                  </label>
                  {slugLocked && (
                    <button
                      type="button"
                      onClick={syncSlugWithH1}
                      title="Reset slug to auto-generate from H1 Title"
                      style={{
                        background: "#f0fdfa",
                        border: "1px solid #99f6e4",
                        color: "#0f766e",
                        cursor: "pointer",
                        fontSize: 12,
                        fontWeight: 600,
                        padding: "3px 8px",
                        borderRadius: 5,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      <RefreshCw size={12} /> Reset to auto
                    </button>
                  )}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: 13, color: "#6b7280" }}>/</span>
                  <input
                    type="text"
                    required
                    placeholder="cataract-surgery-in-moradabad"
                    value={form.slug}
                    onChange={handleSlugChange}
                    style={{
                      flex: 1,
                      borderColor: isSlugDuplicate ? "#dc2626" : undefined,
                    }}
                  />
                </div>
                {isSlugDuplicate && (
                  <div
                    style={{
                      fontSize: 12,
                      color: "#dc2626",
                      marginTop: 5,
                      display: "flex",
                      alignItems: "center",
                      gap: 5,
                      fontWeight: 600,
                    }}
                  >
                    <AlertCircle size={14} />
                    <span>The slug &quot;{form.slug}&quot; is already in use by another page. Please choose a unique slug.</span>
                  </div>
                )}
              </div>

              {/* Meta Title */}
              <div className="adt-field">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <label>Meta Title</label>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color:
                        (form.metaTitle || "").length > 60
                          ? "#d97706"
                          : (form.metaTitle || "").length >= 50
                            ? "#0d9488"
                            : "#6b7280",
                    }}
                  >
                    {(form.metaTitle || "").length}/60 characters
                    {(form.metaTitle || "").length === 0
                      ? " (empty)"
                      : (form.metaTitle || "").length > 60
                        ? " (too long)"
                        : " (50–60 recommended)"}
                  </span>
                </div>
                <input
                  type="text"
                  placeholder="e.g. Cataract Surgery in Moradabad | Oracle Eye Hospital"
                  value={form.metaTitle || ""}
                  onChange={(e) => setForm((prev) => ({ ...prev, metaTitle: e.target.value }))}
                />
              </div>

              {/* Meta Description */}
              <div className="adt-field">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <label>Meta Description</label>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color:
                        (form.metaDescription || "").length > 160
                          ? "#d97706"
                          : (form.metaDescription || "").length >= 140
                            ? "#0d9488"
                            : "#6b7280",
                    }}
                  >
                    {(form.metaDescription || "").length}/160 characters
                    {(form.metaDescription || "").length === 0
                      ? " (empty)"
                      : (form.metaDescription || "").length > 160
                        ? " (too long)"
                        : " (140–160 recommended)"}
                  </span>
                </div>
                <textarea
                  rows={3}
                  placeholder="e.g. Looking for advanced cataract surgery in Moradabad? Oracle Eye Hospital offers stitchless phacoemulsification, robotic precision & premium IOLs. Book today!"
                  value={form.metaDescription || ""}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, metaDescription: e.target.value }))
                  }
                />
              </div>

              {/* Keywords */}
              <div className="adt-field">
                <label>Keywords (comma-separated)</label>
                <input
                  type="text"
                  placeholder="cataract surgery in moradabad, best eye doctor moradabad, phaco surgery"
                  value={form.keywords}
                  onChange={(e) => setForm((prev) => ({ ...prev, keywords: e.target.value }))}
                />
              </div>

              {/* Canonical URL */}
              <div className="adt-field">
                <label>Canonical URL</label>
                <input
                  type="url"
                  placeholder={`https://www.oracleeyehospital.com/${form.slug || ""}`}
                  value={form.canonicalUrl}
                  onChange={(e) => setForm((prev) => ({ ...prev, canonicalUrl: e.target.value }))}
                />
              </div>

              <label
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 9,
                  padding: "12px 14px",
                  border: "1px solid #e2e8f0",
                  borderRadius: 8,
                  background: "#f8fafc",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={Boolean(form.noindex)}
                  onChange={(e) => setForm((prev) => ({ ...prev, noindex: e.target.checked }))}
                  style={{ marginTop: 3 }}
                />
                <span>
                  <strong style={{ display: "block", fontSize: 13, color: "#334155" }}>
                    Exclude this page from search indexing
                  </strong>
                  <small style={{ display: "block", marginTop: 3, color: "#64748b", lineHeight: 1.5 }}>
                    Noindex pages are excluded as internal-link destinations and emit a noindex robots directive.
                  </small>
                </span>
              </label>

              {/* Open Graph Image */}
              <div className="adt-field">
                <label>Open Graph Share Image</label>
                <ImageUpload
                  currentUrl={form.ogImage}
                  onUpload={(url) => setForm((prev) => ({ ...prev, ogImage: url }))}
                  label="OG Image"
                />
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* TAB 2: HERO BANNER */}
          {/* ======================================================== */}
          {activeTab === "hero" && (
            <div style={{ display: "grid", gap: 20 }}>
              <h3 style={{ margin: "0 0 10px 0", fontSize: 16, color: "#111827", fontWeight: 700 }}>
                Hero Banner &amp; Primary Call to Action
              </h3>

              {/* Hero Badge */}
              <div className="adt-field">
                <label>Hero Badge Pill Text</label>
                <input
                  type="text"
                  placeholder="e.g. NABH-Accredited Eye Hospital in Moradabad"
                  value={form.heroBadge}
                  onChange={(e) => setForm((prev) => ({ ...prev, heroBadge: e.target.value }))}
                />
                <span style={{ fontSize: 11, color: "#64748b", display: "block", marginTop: 4 }}>
                  Default: <strong>NABH-Accredited Eye Hospital in Moradabad</strong> (Common across pages, can be edited anytime)
                </span>
              </div>

              {/* H1 Title */}
              <div className="adt-field">
                <label>H1 Page Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Advanced Cataract Surgery in Moradabad"
                  value={form.h1Title}
                  onChange={handleH1Change}
                  style={{ fontSize: 16, fontWeight: 600 }}
                />
              </div>

              {/* Hero Subtitle */}
              <div className="adt-field">
                <label>Hero Subtitle / Clinical Synopsis</label>
                <textarea
                  rows={3}
                  placeholder="Restore crystal-clear vision with 10-minute micro-incision phacoemulsification surgery. 100% stitchless, painless, injection-free with premium foldable IOLs."
                  value={form.heroSubtitle}
                  onChange={(e) => setForm((prev) => ({ ...prev, heroSubtitle: e.target.value }))}
                />
              </div>

              {/* Hero Image */}
              <div className="adt-field">
                <label>Hero Image</label>
                <ImageUpload
                  currentUrl={form.heroImage}
                  onUpload={(url) => setForm((prev) => ({ ...prev, heroImage: url }))}
                  label="Hero Image"
                />
              </div>

              {/* CTAs */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <div className="adt-field">
                  <label>Primary Button Text</label>
                  <input
                    type="text"
                    placeholder="Book Appointment"
                    value={form.ctaPrimaryText}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, ctaPrimaryText: e.target.value }))
                    }
                  />
                </div>
                <div className="adt-field">
                  <label>Primary Button Link</label>
                  <input
                    type="text"
                    placeholder="https://www.oracleeyehospital.com/"
                    value={form.ctaPrimaryLink || ""}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, ctaPrimaryLink: e.target.value }))
                    }
                  />
                  <span style={{ fontSize: 11, color: "#64748b", marginTop: 4, display: "block" }}>
                    Default: <code>https://www.oracleeyehospital.com/</code>
                  </span>
                </div>
              </div>

              <div className="adt-field">
                <label>Helpline / WhatsApp Phone</label>
                <input
                  type="text"
                  placeholder="+919458422606"
                  value={form.ctaPhone}
                  onChange={(e) => setForm((prev) => ({ ...prev, ctaPhone: e.target.value }))}
                />
              </div>

              {/* Stat Chips */}
              <div style={{ marginTop: 10 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 10,
                  }}
                >
                  <label style={{ fontWeight: 600, fontSize: 14 }}>
                    Hero Stat Chips (Badge Highlights)
                  </label>
                  <button
                    type="button"
                    onClick={addChip}
                    className="adt-btn-save"
                    style={{ fontSize: 12, padding: "4px 10px" }}
                  >
                    <Plus size={13} /> Add Stat Chip
                  </button>
                </div>

                <div style={{ display: "grid", gap: 8 }}>
                  {form.heroChips.map((chip, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        background: "#f9fafb",
                        padding: 10,
                        borderRadius: 6,
                        border: "1px solid #e5e7eb",
                      }}
                    >
                      <input
                        type="text"
                        placeholder="Label (e.g. Recovery Time)"
                        value={chip.label}
                        onChange={(e) => updateChip(idx, "label", e.target.value)}
                        style={{ flex: 1 }}
                      />
                      <input
                        type="text"
                        placeholder="Value (e.g. 24–48 Hours)"
                        value={chip.value}
                        onChange={(e) => updateChip(idx, "value", e.target.value)}
                        style={{ flex: 1 }}
                      />
                      <button
                        type="button"
                        onClick={() => removeChip(idx)}
                        style={{
                          background: "#fee2e2",
                          border: "none",
                          color: "#dc2626",
                          padding: 6,
                          borderRadius: 4,
                          cursor: "pointer",
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* TAB 3: CONTENT SECTIONS */}
          {/* ======================================================== */}
          {activeTab === "content" && (
            <div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 16,
                }}
              >
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, color: "#111827", fontWeight: 700 }}>
                    Content Sections
                  </h3>
                  <p style={{ margin: "4px 0 0 0", fontSize: 12, color: "#6b7280" }}>
                    Each section automatically creates an anchor item in the Table of Contents.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addSection}
                  className="adt-btn-save"
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <Plus size={15} /> Add Content Section
                </button>
              </div>

              <div style={{ display: "grid", gap: 20 }}>
                {form.sections.map((sec, idx) => (
                  <div
                    key={sec.id || idx}
                    id={sec.id || `section-${idx}`}
                    style={{
                      border: "1px solid #e5e7eb",
                      borderRadius: 8,
                      background: "#ffffff",
                      overflow: "hidden",
                    }}
                  >
                    {/* Section Header Toolbar */}
                    <div
                      style={{
                        padding: "10px 16px",
                        background: "#f8fafc",
                        borderBottom: "1px solid #e5e7eb",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <span
                          style={{
                            background: "#0d9488",
                            color: "#fff",
                            fontSize: 11,
                            fontWeight: 700,
                            padding: "2px 8px",
                            borderRadius: 12,
                          }}
                        >
                          #{idx + 1}
                        </span>
                        <span style={{ fontWeight: 600, color: "#1e293b", fontSize: 14 }}>
                          {sec.heading || "Untitled Section"}
                        </span>
                        <span
                          style={{
                            fontSize: 11,
                            background: "#e2e8f0",
                            color: "#475569",
                            padding: "2px 6px",
                            borderRadius: 4,
                            textTransform: "uppercase",
                          }}
                        >
                          {sec.type}
                        </span>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <button
                          type="button"
                          onClick={() => moveSection(idx, -1)}
                          disabled={idx === 0}
                          title="Move section up"
                          style={{
                            background: "none",
                            border: "1px solid #cbd5e1",
                            borderRadius: 4,
                            padding: 4,
                            cursor: idx === 0 ? "not-allowed" : "pointer",
                            opacity: idx === 0 ? 0.4 : 1,
                          }}
                        >
                          <ChevronUp size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSection(idx, 1)}
                          disabled={idx === form.sections.length - 1}
                          title="Move section down"
                          style={{
                            background: "none",
                            border: "1px solid #cbd5e1",
                            borderRadius: 4,
                            padding: 4,
                            cursor: idx === form.sections.length - 1 ? "not-allowed" : "pointer",
                            opacity: idx === form.sections.length - 1 ? 0.4 : 1,
                          }}
                        >
                          <ChevronDown size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeSection(idx)}
                          title="Remove section"
                          style={{
                            background: "#fee2e2",
                            border: "none",
                            color: "#dc2626",
                            borderRadius: 4,
                            padding: 4,
                            cursor: "pointer",
                            marginLeft: 6,
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    {/* Section Body */}
                    <div style={{ padding: 16, display: "grid", gap: 14 }}>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "2fr 1fr",
                          gap: 12,
                        }}
                      >
                        <div className="adt-field">
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                            <label style={{ margin: 0 }}>
                              Section Heading (H{sec.headingLevel || 2}) *
                            </label>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                              <span style={{ fontSize: 11, color: "#64748b", fontWeight: 600 }}>Tag:</span>
                              <select
                                value={sec.headingLevel || 2}
                                onChange={(e) => updateSection(idx, "headingLevel", parseInt(e.target.value, 10))}
                                style={{
                                  padding: "2px 6px",
                                  fontSize: 12,
                                  fontWeight: 700,
                                  borderRadius: 4,
                                  border: "1px solid #cbd5e1",
                                  background: "#f8fafc",
                                  color: "#0f766e",
                                  cursor: "pointer",
                                }}
                                title="Change heading tag level for SEO"
                              >
                                {[1, 2, 3, 4, 5, 6].map((lvl) => (
                                  <option key={lvl} value={lvl}>
                                    H{lvl}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                          <input
                            type="text"
                            required
                            placeholder="e.g. Modern Treatment Options"
                            value={sec.heading}
                            onChange={(e) => updateSection(idx, "heading", e.target.value)}
                          />
                        </div>

                        <div className="adt-field">
                          <label>Section Display Layout Type</label>
                          <select
                            value={sec.type}
                            onChange={(e) => {
                              const newType = e.target.value;
                              updateSection(idx, "type", newType);
                              if (newType === "highlight" && !sec.calloutHeading) {
                                updateSection(idx, "calloutHeading", "Why Choose Oracle Eye Hospital?");
                              }
                            }}
                            style={{
                              padding: "9px 12px",
                              border: "1px solid #d1d5db",
                              borderRadius: 6,
                              fontSize: 13,
                              background: "#fff",
                            }}
                          >
                            <option value="text">Standard Text (Paragraphs)</option>
                            <option value="checklist">Checklist (Green Check Icons)</option>
                            <option value="numbered">Numbered Steps (1, 2, 3 Pathway)</option>
                            <option value="highlight">Highlight Callout Box</option>
                          </select>
                        </div>
                      </div>

                      {/* Callout Box Heading (when layout is Highlight Callout Box) */}
                      {sec.type === "highlight" && (
                        <div
                          className="adt-field"
                          style={{
                            marginBottom: 14,
                            padding: "10px 14px",
                            background: "#f0fdfa",
                            border: "1px solid #99f6e4",
                            borderRadius: 6,
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              marginBottom: 6,
                            }}
                          >
                            <label
                              style={{
                                fontSize: 13,
                                fontWeight: 700,
                                color: "#0f766e",
                                margin: 0,
                                display: "flex",
                                alignItems: "center",
                                gap: 6,
                              }}
                            >
                              <span>Callout Box Heading</span>
                              <span style={{ fontSize: 11, fontWeight: 400, color: "#64748b" }}>
                                (Displayed inside the highlighted callout box)
                              </span>
                            </label>
                            <button
                              type="button"
                              onClick={() => updateSection(idx, "calloutHeading", "Why Choose Oracle Eye Hospital?")}
                              style={{
                                background: "none",
                                border: "none",
                                color: "#0d9488",
                                fontSize: 11.5,
                                fontWeight: 600,
                                cursor: "pointer",
                                textDecoration: "underline",
                                padding: 0,
                              }}
                              title="Reset to default heading"
                            >
                              Reset Default
                            </button>
                          </div>
                          <input
                            type="text"
                            placeholder="Why Choose Oracle Eye Hospital?"
                            value={sec.calloutHeading !== undefined ? sec.calloutHeading : "Why Choose Oracle Eye Hospital?"}
                            onChange={(e) => updateSection(idx, "calloutHeading", e.target.value)}
                            style={{
                              width: "100%",
                              padding: "8px 12px",
                              borderRadius: 6,
                              border: "1px solid #14b8a6",
                              fontSize: 13,
                              background: "#ffffff",
                              color: "#0f172a",
                            }}
                          />
                        </div>
                      )}

                      {/* Content / Intro Body */}
                      <div className="adt-field">
                        <label>
                          Body Text / Explanation{" "}
                          <span style={{ fontWeight: 400, color: "#6b7280" }}>
                            (Blank lines represent paragraph breaks)
                          </span>
                        </label>
                        <RichHtmlEditor
                          value={sec.content || ""}
                          onChange={(html) => updateSection(idx, "content", html)}
                          placeholder="Section paragraph content..."
                          minHeight={130}
                          onEditorFocus={(ed) => {
                            setActiveEditor(ed);
                            setActiveSectionIdx(idx);
                          }}
                          onEditorReady={(ed) => {
                            if (!activeEditor && idx === 0) {
                              setActiveEditor(ed);
                              setActiveSectionIdx(0);
                            }
                          }}
                          onToggleBulletList={() => {
                            if (sec.type === "highlight") {
                              updateSection(idx, "type", "text");
                            } else {
                              const existingItems = Array.isArray(sec.items) && sec.items.length > 0
                                ? sec.items
                                : ["", ""];
                              setForm((prev) => {
                                const next = [...prev.sections];
                                next[idx] = {
                                  ...next[idx],
                                  type: "highlight",
                                  calloutHeading: next[idx].calloutHeading || "Why Choose Oracle Eye Hospital?",
                                  items: existingItems,
                                };
                                return { ...prev, sections: next };
                              });
                            }
                          }}
                          onToggleOrderedList={() => {
                            if (sec.type === "numbered") {
                              updateSection(idx, "type", "text");
                            } else {
                              const existingItems = Array.isArray(sec.items) && sec.items.length > 0
                                ? sec.items
                                : ["", ""];
                              setForm((prev) => {
                                const next = [...prev.sections];
                                next[idx] = {
                                  ...next[idx],
                                  type: "numbered",
                                  items: existingItems,
                                };
                                return { ...prev, sections: next };
                              });
                            }
                          }}
                        />
                      </div>

                      {/* Repeatable Items List (for checklist, numbered, highlight) */}
                      {(sec.type === "checklist" ||
                        sec.type === "numbered" ||
                        sec.type === "highlight") && (
                          <div
                            style={{
                              background: "#f8fafc",
                              padding: 12,
                              borderRadius: 6,
                              border: "1px dashed #cbd5e1",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                marginBottom: 8,
                              }}
                            >
                              <label style={{ fontSize: 13, fontWeight: 600, color: "#334155" }}>
                                {sec.type === "numbered"
                                  ? "Numbered Step Items"
                                  : sec.type === "checklist"
                                    ? "Checklist Items"
                                    : "Highlight Bullet Points"}
                              </label>
                              <button
                                type="button"
                                onClick={() => addSectionItem(idx)}
                                style={{
                                  background: "#0d9488",
                                  color: "#fff",
                                  border: "none",
                                  borderRadius: 4,
                                  padding: "3px 8px",
                                  fontSize: 11,
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                }}
                              >
                                <Plus size={11} /> Add Item
                              </button>
                            </div>

                            <div style={{ display: "grid", gap: 6 }}>
                              {(sec.items || []).map((item, itemIdx) => (
                                <div
                                  key={itemIdx}
                                  style={{ display: "flex", alignItems: "center", gap: 8 }}
                                >
                                  <span style={{ fontSize: 12, color: "#64748b", width: 20 }}>
                                    {sec.type === "numbered" ? `${itemIdx + 1}.` : "•"}
                                  </span>
                                  <div style={{ flex: 1 }}>
                                    <input
                                      type="text"
                                      value={item || ""}
                                      onChange={(e) => updateSectionItem(idx, itemIdx, e.target.value)}
                                      placeholder={`Item #${itemIdx + 1} (e.g. Carry all reports, scans, and medicines)`}
                                      style={{
                                        width: "100%",
                                        padding: "8px 12px",
                                        border: "1px solid #cbd5e1",
                                        borderRadius: 6,
                                        fontSize: 13,
                                        background: "#fff",
                                        outline: "none",
                                        transition: "border-color 0.15s ease",
                                      }}
                                      onFocus={(e) => (e.target.style.borderColor = "#0d9488")}
                                      onBlur={(e) => (e.target.style.borderColor = "#cbd5e1")}
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => removeSectionItem(idx, itemIdx)}
                                    style={{
                                      background: "#fee2e2",
                                      border: "none",
                                      color: "#dc2626",
                                      padding: "6px",
                                      borderRadius: 4,
                                      cursor: "pointer",
                                    }}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              ))}
                              {(!sec.items || sec.items.length === 0) && (
                                <div style={{ fontSize: 12, color: "#94a3b8", fontStyle: "italic" }}>
                                  No items added yet. Click &quot;Add Item&quot; to add bullet points or steps.
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                    </div>
                  </div>
                ))}

                {/* Add Section at Bottom of List */}
                <button
                  type="button"
                  onClick={addSection}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    width: "100%",
                    padding: "13px",
                    background: "#f0fdfa",
                    border: "2px dashed #0d9488",
                    borderRadius: 8,
                    color: "#0d9488",
                    fontWeight: 700,
                    fontSize: 14,
                    cursor: "pointer",
                    marginTop: 8,
                    transition: "all 0.15s ease",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "#ccfbf1")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "#f0fdfa")}
                >
                  <Plus size={16} strokeWidth={2.5} /> Add Another Content Section
                </button>
              </div>



            </div>
          )}



          {/* ======================================================== */}
          {/* TAB 3 (Part 2): FAQS (inside Content tab) */}
          {/* ======================================================== */}
          {activeTab === "content" && (
            <div style={{ marginTop: 36, paddingTop: 24, borderTop: "1px solid #e5e7eb" }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 16,
                }}
              >
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, color: "#111827", fontWeight: 700 }}>
                    Frequently Asked Questions (FAQs)
                  </h3>
                  <p style={{ margin: "4px 0 0 0", fontSize: 12, color: "#6b7280" }}>
                    Accordion FAQs displayed on the page and automatically formatted for Google FAQPage schema.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addFaq}
                  className="adt-btn-save"
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <Plus size={15} /> Add FAQ
                </button>
              </div>

              <div style={{ display: "grid", gap: 14 }}>
                {form.faqs.map((faq, idx) => (
                  <div
                    key={idx}
                    style={{
                      border: "1px solid #e5e7eb",
                      borderRadius: 8,
                      background: "#ffffff",
                      padding: 14,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: 10,
                      }}
                    >
                      <span
                        style={{
                          fontWeight: 600,
                          fontSize: 12,
                          color: "#0d9488",
                          background: "#f0fdfa",
                          padding: "2px 8px",
                          borderRadius: 4,
                        }}
                      >
                        Q#{idx + 1}
                      </span>
                      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <button
                          type="button"
                          onClick={() => moveFaq(idx, -1)}
                          disabled={idx === 0}
                          style={{
                            background: "none",
                            border: "1px solid #cbd5e1",
                            borderRadius: 4,
                            padding: 3,
                            cursor: idx === 0 ? "not-allowed" : "pointer",
                            opacity: idx === 0 ? 0.4 : 1,
                          }}
                        >
                          <ChevronUp size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveFaq(idx, 1)}
                          disabled={idx === form.faqs.length - 1}
                          style={{
                            background: "none",
                            border: "1px solid #cbd5e1",
                            borderRadius: 4,
                            padding: 3,
                            cursor: idx === form.faqs.length - 1 ? "not-allowed" : "pointer",
                            opacity: idx === form.faqs.length - 1 ? 0.4 : 1,
                          }}
                        >
                          <ChevronDown size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFaq(idx)}
                          style={{
                            background: "#fee2e2",
                            border: "none",
                            color: "#dc2626",
                            padding: 4,
                            borderRadius: 4,
                            cursor: "pointer",
                            marginLeft: 4,
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    <div style={{ display: "grid", gap: 10 }}>
                      <div className="adt-field">
                        <label>Question</label>
                        <input
                          type="text"
                          placeholder="e.g. Is cataract surgery covered under health insurance in Moradabad?"
                          value={faq.question}
                          onChange={(e) => updateFaq(idx, "question", e.target.value)}
                        />
                      </div>
                      <div className="adt-field">
                        <label>Answer</label>
                        <RichHtmlEditor
                          value={faq.answer || ""}
                          onChange={(html) => updateFaq(idx, "answer", html)}
                          placeholder="Provide a clear, clinical, patient-friendly answer..."
                          minHeight={100}
                          onEditorFocus={(ed) => setActiveEditor(ed)}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* TAB 4: SPECIALIST EYE SURGEONS (OPTIONAL) */}
          {/* ======================================================== */}
          {activeTab === "doctors" && (
            <div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 16,
                  paddingBottom: 14,
                  borderBottom: "1px solid #e5e7eb",
                  flexWrap: "wrap",
                  gap: 12,
                }}
              >
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <h3 style={{ margin: 0, fontSize: 16, color: "#111827", fontWeight: 700 }}>
                      Specialist Eye Surgeons
                    </h3>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        padding: "2px 8px",
                        background: "#f1f5f9",
                        color: "#475569",
                        borderRadius: 12,
                        border: "1px solid #cbd5e1",
                      }}
                    >
                      Optional
                    </span>
                  </div>
                  <p style={{ margin: "4px 0 0 0", fontSize: 13, color: "#6b7280" }}>
                    Select the doctors featured in the &quot;Meet Our Specialists&quot; section on this page. If none are selected, doctors will be omitted or defaults will show.
                  </p>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <button
                    type="button"
                    onClick={() => setDoctorModalOpen(true)}
                    className="adt-btn-save"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      background: "#0d9488",
                      fontSize: 13,
                      padding: "7px 14px",
                    }}
                  >
                    <Plus size={15} /> Add New Doctor
                  </button>

                  {form.doctorIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, doctorIds: [] }))}
                      style={{
                        background: "transparent",
                        border: "1px solid #cbd5e1",
                        borderRadius: 6,
                        padding: "7px 12px",
                        fontSize: 12,
                        color: "#64748b",
                        cursor: "pointer",
                      }}
                    >
                      Clear Selection ({form.doctorIds.length})
                    </button>
                  )}
                </div>
              </div>

              {localDoctors.length === 0 ? (
                <div
                  style={{
                    padding: 30,
                    background: "#f9fafb",
                    borderRadius: 8,
                    textAlign: "center",
                    color: "#64748b",
                    fontSize: 13,
                  }}
                >
                  <p style={{ marginBottom: 14 }}>No doctors found in the database yet.</p>
                  <button
                    type="button"
                    onClick={() => setDoctorModalOpen(true)}
                    className="adt-btn-save"
                    style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                  >
                    <Plus size={15} /> Add First Doctor
                  </button>
                </div>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                  {localDoctors.map((doc) => {
                    const isChecked = form.doctorIds.includes(doc.id);
                    return (
                      <div
                        key={doc.id}
                        onClick={() => toggleDoctor(doc.id)}
                        style={{
                          padding: 12,
                          borderRadius: 8,
                          border: isChecked ? "2px solid #0d9488" : "1px solid #e5e7eb",
                          background: isChecked ? "#f0fdfa" : "#ffffff",
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          gap: 12,
                          transition: "all 0.15s ease",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => { }} // handled by parent div
                          style={{ width: 18, height: 18, cursor: "pointer" }}
                        />
                        {doc.image ? (
                          <img
                            src={doc.image}
                            alt={doc.name || "Doctor"}
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = "/Assets/img/team/1.png";
                            }}
                            style={{
                              width: 44,
                              height: 44,
                              borderRadius: "50%",
                              objectFit: "cover",
                              border: "1px solid #cbd5e1",
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              width: 44,
                              height: 44,
                              borderRadius: "50%",
                              background: "#e2e8f0",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: 12,
                              fontWeight: 600,
                              color: "#475569",
                            }}
                          >
                            DR
                          </div>
                        )}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, color: "#0f172a", fontSize: 14 }}>
                            {doc.name}
                          </div>
                          <div style={{ fontSize: 12, color: "#0d9488", fontWeight: 500 }}>
                            {doc.role || "Ophthalmologist"}
                          </div>
                          {doc.qualification && (
                            <div style={{ fontSize: 11, color: "#64748b" }}>
                              {doc.qualification}
                            </div>
                          )}
                          {doc.badgeText && (
                            <span
                              style={{
                                display: "inline-block",
                                marginTop: 3,
                                fontSize: 10,
                                background: "#ecfdf5",
                                color: "#047857",
                                padding: "1px 6px",
                                borderRadius: 4,
                                fontWeight: 600,
                              }}
                            >
                              {doc.badgeText}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ======================================================== */}
          {/* TAB 5: RELATED SERVICES & INTERNAL LINKING (OPTIONAL) */}
          {/* ======================================================== */}
          {activeTab === "related" && (
            <div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 16,
                  paddingBottom: 14,
                  borderBottom: "1px solid #e5e7eb",
                  flexWrap: "wrap",
                  gap: 12,
                }}
              >
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <h3 style={{ margin: 0, fontSize: 16, color: "#111827", fontWeight: 700 }}>
                      Related Services &amp; Internal Linking
                    </h3>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        padding: "2px 8px",
                        background: "#f1f5f9",
                        color: "#475569",
                        borderRadius: 12,
                        border: "1px solid #cbd5e1",
                      }}
                    >
                      Optional
                    </span>
                  </div>
                  <p style={{ margin: "4px 0 0 0", fontSize: 13, color: "#6b7280" }}>
                    Select other published SEO landing pages to showcase in the &quot;Related Specialities&quot; grid at the bottom.
                  </p>
                </div>
                {form.relatedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, relatedIds: [] }))}
                    style={{
                      background: "transparent",
                      border: "1px solid #cbd5e1",
                      borderRadius: 6,
                      padding: "5px 10px",
                      fontSize: 12,
                      color: "#64748b",
                      cursor: "pointer",
                    }}
                  >
                    Clear Selection ({form.relatedIds.length})
                  </button>
                )}
              </div>

              {/* Search Bar + Add Custom Link Button */}
              <div style={{ marginBottom: 16 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <div
                    style={{
                      position: "relative",
                      flex: "1 1 320px",
                      maxWidth: 440,
                      display: "flex",
                      alignItems: "center",
                    }}
                  >
                    <Search
                      size={16}
                      style={{
                        position: "absolute",
                        left: 12,
                        color: "#94a3b8",
                        pointerEvents: "none",
                      }}
                    />
                    <input
                      type="text"
                      value={relatedSearch}
                      onChange={(e) => {
                        setRelatedSearch(e.target.value);
                        setRelatedPageNumber(1);
                      }}
                      placeholder="Search landing pages by title or slug..."
                      style={{
                        width: "100%",
                        padding: "9px 36px 9px 36px",
                        borderRadius: 7,
                        border: "1px solid #cbd5e1",
                        fontSize: 13,
                        outline: "none",
                        boxSizing: "border-box",
                      }}
                    />
                    {relatedSearch && (
                      <button
                        type="button"
                        onClick={() => {
                          setRelatedSearch("");
                          setRelatedPageNumber(1);
                        }}
                        style={{
                          position: "absolute",
                          right: 8,
                          background: "transparent",
                          border: "none",
                          color: "#94a3b8",
                          cursor: "pointer",
                          padding: 4,
                          display: "inline-flex",
                        }}
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={addCustomLink}
                    className="adt-btn-save"
                    style={{
                      background: "#0d9488",
                      fontSize: 12.5,
                      padding: "8px 14px",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      flexShrink: 0,
                    }}
                  >
                    <Plus size={14} /> Add Custom Link
                  </button>
                </div>

                {relatedSearch && (
                  <div style={{ fontSize: 12, color: "#64748b", marginTop: 6 }}>
                    Showing {filteredRelatedPages.length} matching result(s)
                  </div>
                )}
              </div>

              {/* Active / In-Use Custom Related Links shown at the start when added */}
              {Array.isArray(form.customLinks) && form.customLinks.length > 0 && (
                <div
                  style={{
                    marginBottom: 20,
                    padding: 14,
                    background: "#f8fafc",
                    borderRadius: 8,
                    border: "1px solid #cbd5e1",
                  }}
                >
                  <div style={{ marginBottom: 10 }}>
                    <h4 style={{ margin: 0, fontSize: 14, color: "#0f172a", fontWeight: 700 }}>
                      Custom Related Links ({form.customLinks.length})
                    </h4>
                    <p style={{ margin: "2px 0 0 0", fontSize: 12, color: "#64748b" }}>
                      Custom links appear alongside selected related pages in the &quot;Related Specialities&quot; grid.
                    </p>
                  </div>

                  <div style={{ display: "grid", gap: 10 }}>
                    {form.customLinks.map((link, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "1fr 1.5fr auto",
                          gap: 10,
                          alignItems: "center",
                          padding: "10px 12px",
                          background: "#ffffff",
                          borderRadius: 8,
                          border: "1px solid #e2e8f0",
                        }}
                      >
                        <div>
                          <input
                            type="text"
                            placeholder="Title (e.g. Eye Checkup Packages)"
                            value={link.title || ""}
                            onChange={(e) => updateCustomLink(idx, "title", e.target.value)}
                            style={{
                              width: "100%",
                              padding: "7px 10px",
                              fontSize: 13,
                              border: "1px solid #cbd5e1",
                              borderRadius: 6,
                              boxSizing: "border-box",
                            }}
                          />
                        </div>
                        <div>
                          <input
                            type="text"
                            placeholder="https://www.oracleeyehospital.com/"
                            value={link.url || ""}
                            onChange={(e) => updateCustomLink(idx, "url", e.target.value)}
                            style={{
                              width: "100%",
                              padding: "7px 10px",
                              fontSize: 13,
                              border: "1px solid #cbd5e1",
                              borderRadius: 6,
                              boxSizing: "border-box",
                            }}
                          />
                        </div>
                        <div>
                          <button
                            type="button"
                            onClick={() => removeCustomLink(idx)}
                            title="Remove custom link"
                            style={{
                              background: "#fee2e2",
                              border: "1px solid #fecaca",
                              color: "#dc2626",
                              padding: "7px 10px",
                              borderRadius: 6,
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {loadingAllPages && loadedAllPages.length === 0 ? (
                <div
                  style={{
                    padding: 30,
                    background: "#f8fafc",
                    borderRadius: 8,
                    border: "1px solid #e2e8f0",
                    textAlign: "center",
                    color: "#475569",
                    fontSize: 13,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 10,
                  }}
                >
                  <Loader2 size={18} className="adt-spin" color="#0d9488" />
                  <span>Loading published SEO pages...</span>
                </div>
              ) : allPagesError && loadedAllPages.length === 0 ? (
                <div
                  style={{
                    padding: 24,
                    background: "#fef2f2",
                    borderRadius: 8,
                    border: "1px solid #fecaca",
                    textAlign: "center",
                    color: "#991b1b",
                    fontSize: 13,
                  }}
                >
                  <p style={{ margin: "0 0 10px 0" }}>{allPagesError}</p>
                  <button
                    type="button"
                    onClick={() => ensureRelatedPagesLoaded({ force: true })}
                    style={{
                      padding: "6px 14px",
                      background: "#ffffff",
                      border: "1px solid #fca5a5",
                      borderRadius: 6,
                      color: "#b91c1c",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Retry Loading Pages
                  </button>
                </div>
              ) : availableRelatedPages.length === 0 ? (
                <div
                  style={{
                    padding: 30,
                    background: "#f9fafb",
                    borderRadius: 8,
                    textAlign: "center",
                    color: "#6b7280",
                    fontSize: 13,
                  }}
                >
                  No other SEO pages are published yet. As you add more pages (e.g. LASIK, Glaucoma), they will appear here for cross-linking.
                </div>
              ) : filteredRelatedPages.length === 0 ? (
                <div
                  style={{
                    padding: 24,
                    background: "#f9fafb",
                    borderRadius: 8,
                    textAlign: "center",
                    color: "#6b7280",
                    fontSize: 13,
                  }}
                >
                  No SEO pages matched &quot;{relatedSearch}&quot;.
                </div>
              ) : (
                <>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    {paginatedRelatedPages.map((page) => {
                      const isChecked = form.relatedIds.includes(page.id);
                      return (
                        <div
                          key={page.id}
                          onClick={() => toggleRelated(page.id)}
                          style={{
                            padding: 12,
                            borderRadius: 8,
                            border: isChecked ? "2px solid #0d9488" : "1px solid #e5e7eb",
                            background: isChecked ? "#f0fdfa" : "#ffffff",
                            cursor: "pointer",
                            display: "flex",
                            alignItems: "center",
                            gap: 12,
                            transition: "all 0.15s ease",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => { }}
                            style={{ width: 18, height: 18 }}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 14, color: "#0f172a" }}>
                              {page.h1Title}
                            </div>
                            <code style={{ fontSize: 11, color: "#0d9488" }}>
                              /{page.slug}
                            </code>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Pagination Controls (20 per page) */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginTop: 18,
                      paddingTop: 12,
                      borderTop: "1px solid #f1f5f9",
                      fontSize: 13,
                      color: "#64748b",
                      flexWrap: "wrap",
                      gap: 10,
                    }}
                  >
                    <span>
                      Page <strong>{currentRelatedPage}</strong> of <strong>{totalRelatedPages}</strong> ({filteredRelatedPages.length} total pages)
                    </span>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <button
                        type="button"
                        onClick={() => setRelatedPageNumber((p) => Math.max(1, p - 1))}
                        disabled={currentRelatedPage <= 1}
                        style={{
                          padding: "6px 14px",
                          borderRadius: 6,
                          border: "1px solid #cbd5e1",
                          background: currentRelatedPage <= 1 ? "#f8fafc" : "#ffffff",
                          color: currentRelatedPage <= 1 ? "#94a3b8" : "#334155",
                          cursor: currentRelatedPage <= 1 ? "not-allowed" : "pointer",
                          fontWeight: 500,
                          fontSize: 12,
                        }}
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        onClick={() => setRelatedPageNumber((p) => Math.min(totalRelatedPages, p + 1))}
                        disabled={currentRelatedPage >= totalRelatedPages}
                        style={{
                          padding: "6px 14px",
                          borderRadius: 6,
                          border: "1px solid #cbd5e1",
                          background: currentRelatedPage >= totalRelatedPages ? "#f8fafc" : "#ffffff",
                          color: currentRelatedPage >= totalRelatedPages ? "#94a3b8" : "#334155",
                          cursor: currentRelatedPage >= totalRelatedPages ? "not-allowed" : "pointer",
                          fontWeight: 500,
                          fontSize: 12,
                        }}
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </>
              )}

              {/* ── Custom Links Empty Hint (when no custom links added yet) ── */}
              {(!Array.isArray(form.customLinks) || form.customLinks.length === 0) && (
                <div
                  style={{
                    marginTop: 28,
                    paddingTop: 20,
                    borderTop: "2px dashed #e2e8f0",
                  }}
                >
                  <div style={{ marginBottom: 10 }}>
                    <h4 style={{ margin: 0, fontSize: 15, color: "#111827", fontWeight: 700 }}>
                      Custom Related Links
                    </h4>
                    <p style={{ margin: "3px 0 0 0", fontSize: 12.5, color: "#64748b" }}>
                      Add external or custom internal links with a custom title and URL. These appear alongside related pages in the &quot;Related Specialities&quot; grid.
                    </p>
                  </div>
                  <div
                    style={{
                      padding: 16,
                      background: "#f8fafc",
                      borderRadius: 6,
                      border: "1px solid #e2e8f0",
                      fontSize: 12.5,
                      color: "#64748b",
                      textAlign: "center",
                    }}
                  >
                    No custom links added yet. Click &quot;Add Custom Link&quot; next to the search bar to add links.
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ======================================================== */}
          {/* TAB 6: SCHEMA & JSON-LD (Strictly Database-driven) */}
          {/* ======================================================== */}
          {activeTab === "schema" && (
            <div style={{ display: "grid", gap: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
                <div>
                  <h3 style={{ margin: "0 0 6px 0", fontSize: 16, color: "#111827", fontWeight: 700 }}>
                    Upload Schema
                  </h3>
                </div>

                {/* Google Rich Results Test Link */}
                <a
                  href="https://search.google.com/test/rich-results"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "7px 12px",
                    background: "#f8fafc",
                    border: "1px solid #cbd5e1",
                    borderRadius: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    color: "#0369a1",
                    textDecoration: "none",
                  }}
                >
                  <ExternalLink size={14} /> Test in Google Rich Results
                </a>
              </div>

              {/* Status or Last Updated Time Banner */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "10px 14px",
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  borderRadius: 8,
                  fontSize: 12.5,
                  color: "#475569",
                  flexWrap: "wrap",
                  gap: 10,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <Clock size={15} color="#0d9488" />
                  <span>
                    <strong>Last Updated:</strong>{" "}
                    {schemaUpdatedAt
                      ? new Date(schemaUpdatedAt).toLocaleString("en-IN", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })
                      : "Not set yet (new / no schema)"}
                  </span>
                </div>

                {isEditing && (
                  <button
                    type="button"
                    onClick={handleSaveSchemaOnly}
                    disabled={savingSchemaOnly}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      background: "#0d9488",
                      color: "#ffffff",
                      border: "none",
                      padding: "6px 14px",
                      borderRadius: 6,
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: savingSchemaOnly ? "wait" : "pointer",
                    }}
                  >
                    {savingSchemaOnly ? (
                      <>
                        <Loader2 size={13} className="adt-spin" /> Saving Schema…
                      </>
                    ) : (
                      <>
                        <Save size={13} /> Save Schema Only
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* Action Buttons Toolbar */}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                {/* Validate Button */}
                <button
                  type="button"
                  onClick={() => {
                    const text = (form.customSchema || "").trim();
                    if (!text) {
                      setSchemaStatusMsg({ type: "info", text: "Schema is currently empty (no schema will be rendered)." });
                      toast("Schema is empty", "info");
                      return;
                    }
                    try {
                      let cleanText = text;
                      if (cleanText.startsWith("<script") && cleanText.endsWith("</script>")) {
                        cleanText = cleanText.replace(/<script[^>]*>/i, "").replace(/<\/script>$/i, "").trim();
                      }
                      const parsed = JSON.parse(cleanText);
                      if (typeof parsed !== "object" || parsed === null) {
                        setSchemaStatusMsg({ type: "error", text: "Invalid: Root must be a JSON object or array of objects." });
                        return;
                      }
                      const items = Array.isArray(parsed) ? parsed : [parsed];
                      for (let i = 0; i < items.length; i++) {
                        const it = items[i];
                        if (!it || typeof it !== "object" || Array.isArray(it)) {
                          setSchemaStatusMsg({ type: "error", text: `Item #${i + 1} is not a valid JSON object.` });
                          return;
                        }
                        if (!it["@type"] && (!Array.isArray(it["@graph"]) || it["@graph"].length === 0)) {
                          setSchemaStatusMsg({ type: "error", text: `Item #${i + 1} is missing "@type" or "@graph".` });
                          return;
                        }
                      }
                      const hasRating = /\b(aggregateRating|review)\b/i.test(cleanText);
                      if (hasRating) {
                        setSchemaStatusMsg({
                          type: "warning",
                          text: 'Valid JSON, but contains "aggregateRating" or "review". Google strictly monitors fake review markup.',
                        });
                        toast('Warning: contains "aggregateRating" / "review"', "warning");
                      } else {
                        setSchemaStatusMsg({
                          type: "success",
                          text: `Valid JSON-LD schema with ${items.length} top-level object(s). Ready to save!`,
                        });
                        toast("Valid JSON Schema!", "success");
                      }
                    } catch (err) {
                      setSchemaStatusMsg({ type: "error", text: `Syntax Error: ${err.message}` });
                      toast("Invalid JSON syntax: " + err.message, "error");
                    }
                  }}
                  style={{
                    padding: "7px 14px",
                    background: "#0284c7",
                    border: "none",
                    color: "#ffffff",
                    borderRadius: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <CheckCircle2 size={14} /> Validate JSON
                </button>

                {/* Format Button */}
                <button
                  type="button"
                  onClick={() => {
                    const text = (form.customSchema || "").trim();
                    if (!text) return;
                    try {
                      let cleanText = text;
                      if (cleanText.startsWith("<script") && cleanText.endsWith("</script>")) {
                        cleanText = cleanText.replace(/<script[^>]*>/i, "").replace(/<\/script>$/i, "").trim();
                      }
                      const parsed = JSON.parse(cleanText);
                      const formatted = JSON.stringify(parsed, null, 2);
                      setForm((prev) => ({ ...prev, customSchema: formatted }));
                      setSchemaStatusMsg({ type: "success", text: "JSON-LD formatted successfully!" });
                      toast("JSON formatted!", "success");
                    } catch (err) {
                      setSchemaStatusMsg({ type: "error", text: `Cannot format invalid JSON: ${err.message}` });
                      toast("Invalid JSON: " + err.message, "error");
                    }
                  }}
                  style={{
                    padding: "7px 14px",
                    background: "#f1f5f9",
                    border: "1px solid #cbd5e1",
                    color: "#334155",
                    borderRadius: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Format JSON
                </button>

                {/* Clear Schema Button */}
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm("Are you sure you want to clear the Schema? This page will render NO structured data.")) {
                      setForm((prev) => ({ ...prev, customSchema: "" }));
                      setSchemaStatusMsg({ type: "info", text: "Schema cleared. Click Save to apply changes." });
                      toast("Schema cleared", "info");
                    }
                  }}
                  style={{
                    padding: "7px 14px",
                    background: "#fee2e2",
                    border: "1px solid #fecaca",
                    color: "#b91c1c",
                    borderRadius: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                    marginLeft: "auto",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <Trash2 size={14} /> Clear Schema
                </button>
              </div>

              {/* Status Message Alert */}
              {schemaStatusMsg.text && (
                <div
                  style={{
                    padding: "10px 14px",
                    borderRadius: 6,
                    fontSize: 13,
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    background:
                      schemaStatusMsg.type === "success"
                        ? "#f0fdf4"
                        : schemaStatusMsg.type === "warning"
                          ? "#fffbeb"
                          : schemaStatusMsg.type === "error"
                            ? "#fef2f2"
                            : "#f8fafc",
                    border: `1px solid ${schemaStatusMsg.type === "success"
                      ? "#bbf7d0"
                      : schemaStatusMsg.type === "warning"
                        ? "#fde68a"
                        : schemaStatusMsg.type === "error"
                          ? "#fecaca"
                          : "#e2e8f0"
                      }`,
                    color:
                      schemaStatusMsg.type === "success"
                        ? "#15803d"
                        : schemaStatusMsg.type === "warning"
                          ? "#b45309"
                          : schemaStatusMsg.type === "error"
                            ? "#b91c1c"
                            : "#475569",
                  }}
                >
                  {schemaStatusMsg.type === "success" ? (
                    <CheckCircle2 size={16} />
                  ) : schemaStatusMsg.type === "warning" ? (
                    <AlertCircle size={16} />
                  ) : schemaStatusMsg.type === "error" ? (
                    <AlertCircle size={16} />
                  ) : (
                    <Code size={16} />
                  )}
                  <span>{schemaStatusMsg.text}</span>
                </div>
              )}

              {/* Monospace Textarea */}
              <div className="adt-field">
                <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontWeight: 600, color: "#1e293b", fontSize: 13 }}>
                    JSON-LD Code (Pure JSON object or array)
                  </span>
                  <span style={{ fontSize: 11, color: "#64748b" }}>
                    e.g. <code>[{`{"@context": "https://schema.org", "@type": "..."}`}]</code>
                  </span>
                </label>
                <textarea
                  rows={18}
                  value={form.customSchema}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, customSchema: e.target.value }));
                    if (schemaStatusMsg.text) setSchemaStatusMsg({ type: "", text: "" });
                  }}
                  placeholder={`[\n  {\n    "@context": "https://schema.org",\n    "@type": "MedicalProcedure",\n    "name": "${form.h1Title || "LASIK Eye Surgery"}",\n    "url": "https://www.oracleeyehospital.com/${form.slug || ""}"\n  }\n]`}
                  style={{
                    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Courier New', monospace",
                    fontSize: 13,
                    lineHeight: 1.55,
                    background: "#0f172a",
                    color: "#38bdf8",
                    padding: "16px",
                    borderRadius: 8,
                    border: "1px solid #334155",
                    outline: "none",
                    boxShadow: "inset 0 2px 4px rgba(0,0,0,0.3)",
                    whiteSpace: "pre",
                    overflowWrap: "normal",
                    overflowX: "auto",
                  }}
                />
              </div>

              {/* Informational Guidance Note */}
              <div
                style={{
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  borderRadius: 8,
                  padding: 12,
                  fontSize: 12,
                  color: "#475569",
                  lineHeight: 1.5,
                }}
              >
                <strong>Database-Exclusive Schema:</strong> In accordance with strict production guidelines, all hardcoded and code-level schema generators have been completely removed. The page source will only render <code>&lt;script type=&quot;application/ld+json&quot;&gt;</code> if schema is present in the database for this page.
              </div>
            </div>
          )}
          <div
            className="adt-form-actions"
            style={{
              marginTop: 30,
              paddingTop: 20,
              borderTop: "1px solid #e5e7eb",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <div>
              <Link
                href={backHref}
                onMouseEnter={() => router.prefetch(backHref)}
                className="adt-btn-cancel-form"
                style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}
              >
                Cancel
              </Link>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {/* Previous Tab button for multi-step navigation */}
              {!isFirstTab && (
                <button
                  type="button"
                  onClick={goToPrevTab}
                  className="adt-btn-cancel-form"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "9px 16px",
                    fontWeight: 600,
                  }}
                >
                  <ArrowLeft size={16} /> Previous
                </button>
              )}

              {/* When creating a new page and NOT on the last tab: Show "Next" button */}
              {!isEditing && !isLastTab ? (
                <button
                  type="button"
                  onClick={goToNextTab}
                  className="adt-btn-save"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "9px 20px",
                    background: "#2563eb",
                    border: "1px solid #2563eb",
                    color: "#ffffff",
                    fontWeight: 600,
                    borderRadius: 6,
                    cursor: "pointer",
                  }}
                >
                  <span>Next</span> <ArrowRight size={16} />
                </button>
              ) : (
                /* When on the last tab (or when editing an existing page): Show Publish/Update button */
                <button
                  type="submit"
                  disabled={saving}
                  className="adt-btn-save"
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  {saving ? (
                    <>
                      <Loader2 size={16} className="adt-spin" /> Saving…
                    </>
                  ) : (
                    <>
                      <Save size={16} /> {isEditing ? "Update SEO Page" : "Publish SEO Page"}
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>

      {/* Reusable Template Live Preview Modal */}
      {showPreview && (
        <SeoPagePreviewModal
          isOpen={showPreview}
          onClose={() => setShowPreview(false)}
          pageData={form}
          doctorsList={localDoctors}
          allPages={loadedAllPages}
        />
      )}

      {/* ── Add New Doctor Modal (Complete Fields) ── */}
      {doctorModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setDoctorModalOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 999999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            backgroundColor: "rgba(15, 23, 42, 0.65)",
            backdropFilter: "blur(4px)",
            WebkitBackdropFilter: "blur(4px)",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 600,
              maxHeight: "92vh",
              display: "flex",
              flexDirection: "column",
              background: "#ffffff",
              borderRadius: 14,
              boxShadow: "0 25px 50px -12px rgba(15, 23, 42, 0.35)",
              overflow: "hidden",
              border: "1px solid #e2e8f0",
              animation: "modalFadeIn 0.18s ease-out",
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "16px 22px",
                borderBottom: "1px solid #f1f5f9",
                background: "#f8fafc",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 34,
                    height: 34,
                    borderRadius: 8,
                    background: "#ecfdf5",
                    color: "#059669",
                  }}
                >
                  <Stethoscope size={18} />
                </span>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#0f172a" }}>
                    Add Specialist Doctor
                  </h3>
                  <p style={{ margin: 0, fontSize: 12, color: "#64748b" }}>
                    Enter complete profile details. The doctor will be saved and selected automatically.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDoctorModalOpen(false)}
                style={{
                  background: "transparent",
                  border: 0,
                  color: "#94a3b8",
                  cursor: "pointer",
                  padding: 4,
                  borderRadius: 6,
                  display: "inline-flex",
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Form Body */}
            <form
              onSubmit={handleCreateDoctor}
              style={{
                padding: "20px 22px",
                overflowY: "auto",
                flex: 1,
                display: "grid",
                gap: 16,
              }}
            >
              {/* Name (Required) */}
              <div className="adt-field">
                <label style={{ fontSize: 13, fontWeight: 600, color: "#334155" }}>
                  Doctor Name <span style={{ color: "#ef4444" }}>*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g. Dr. A. K. Sharma"
                  value={newDoctor.name}
                  onChange={(e) => setNewDoctor((prev) => ({ ...prev, name: e.target.value }))}
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: 7,
                    border: "1px solid #cbd5e1",
                    fontSize: 13,
                    boxSizing: "border-box",
                  }}
                />
              </div>

              {/* Role & Qualification (2 cols) */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                <div className="adt-field">
                  <label style={{ fontSize: 13, fontWeight: 600, color: "#334155" }}>
                    Specialty / Role
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Senior Phaco Surgeon"
                    value={newDoctor.role}
                    onChange={(e) => setNewDoctor((prev) => ({ ...prev, role: e.target.value }))}
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      borderRadius: 7,
                      border: "1px solid #cbd5e1",
                      fontSize: 13,
                      boxSizing: "border-box",
                    }}
                  />
                </div>

                <div className="adt-field">
                  <label style={{ fontSize: 13, fontWeight: 600, color: "#334155" }}>
                    Qualifications
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. MBBS, MS, FICO (UK)"
                    value={newDoctor.qualification}
                    onChange={(e) =>
                      setNewDoctor((prev) => ({ ...prev, qualification: e.target.value }))
                    }
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      borderRadius: 7,
                      border: "1px solid #cbd5e1",
                      fontSize: 13,
                      boxSizing: "border-box",
                    }}
                  />
                </div>
              </div>

              {/* Doctor Photo Upload */}
              <div className="adt-field">
                <label style={{ fontSize: 13, fontWeight: 600, color: "#334155" }}>
                  Doctor Photo
                </label>
                <ImageUpload
                  value={newDoctor.image}
                  onChange={(url) => setNewDoctor((prev) => ({ ...prev, image: url }))}
                />
              </div>

              {/* Badge Text & Profile URL (2 cols) */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                <div className="adt-field">
                  <label style={{ fontSize: 13, fontWeight: 600, color: "#334155" }}>
                    Badge Text (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 15+ Yrs Exp / Chief Surgeon"
                    value={newDoctor.badgeText}
                    onChange={(e) => setNewDoctor((prev) => ({ ...prev, badgeText: e.target.value }))}
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      borderRadius: 7,
                      border: "1px solid #cbd5e1",
                      fontSize: 13,
                      boxSizing: "border-box",
                    }}
                  />
                </div>

                <div className="adt-field">
                  <label style={{ fontSize: 13, fontWeight: 600, color: "#334155" }}>
                    Profile Link / Page Href
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. /doctors or /about"
                    value={newDoctor.profileHref}
                    onChange={(e) =>
                      setNewDoctor((prev) => ({ ...prev, profileHref: e.target.value }))
                    }
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      borderRadius: 7,
                      border: "1px solid #cbd5e1",
                      fontSize: 13,
                      boxSizing: "border-box",
                    }}
                  />
                </div>
              </div>

              {/* Bio / Description */}
              <div className="adt-field">
                <label style={{ fontSize: 13, fontWeight: 600, color: "#334155" }}>
                  Bio / Clinical Summary
                </label>
                <textarea
                  rows={3}
                  placeholder="Brief clinical background, surgical experience, awards..."
                  value={newDoctor.bio}
                  onChange={(e) => setNewDoctor((prev) => ({ ...prev, bio: e.target.value }))}
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: 7,
                    border: "1px solid #cbd5e1",
                    fontSize: 13,
                    fontFamily: "inherit",
                    resize: "vertical",
                    boxSizing: "border-box",
                  }}
                />
              </div>

              {/* Modal Actions */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: 10,
                  paddingTop: 12,
                  borderTop: "1px solid #f1f5f9",
                }}
              >
                <button
                  type="button"
                  onClick={() => setDoctorModalOpen(false)}
                  style={{
                    padding: "8px 16px",
                    borderRadius: 7,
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
                <button
                  type="submit"
                  disabled={savingDoctor || !newDoctor.name.trim()}
                  style={{
                    padding: "8px 18px",
                    borderRadius: 7,
                    border: "1px solid #0d9488",
                    background: "#0d9488",
                    color: "#ffffff",
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: savingDoctor ? "wait" : "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  {savingDoctor ? (
                    <>
                      <Loader2 size={15} className="adt-spin" /> Saving…
                    </>
                  ) : (
                    <>
                      <Plus size={15} /> Save &amp; Select Doctor
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Floating Vertical Toolbar pinned permanently on right during editing */}
      {activeTab === "content" && (
        <FloatingVerticalToolbar
          activeEditor={activeEditor}
          onToggleExternalBullets={handleToggleExternalBullets}
          onToggleExternalNumbered={handleToggleExternalNumbered}
          visible
        />
      )}
    </div>
  );
}
