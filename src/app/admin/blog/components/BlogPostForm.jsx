"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  ArrowLeft,
  ArrowRight,
  Save,
  Loader2,
  RefreshCw,
  ExternalLink,
  AlertCircle,
  FileText,
  Sparkles,
  Layers,
  ShieldCheck,
  Eye,
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  List,
  Phone,
  Copy,
  Download,
  Code,
} from "lucide-react";
import ImageUpload from "../../components/ImageUpload";
import { toast } from "../../components/Toast";
import {
  DEFAULT_BLOG_AUTHOR,
  DEFAULT_BLOG_CATEGORY,
  DEFAULT_BLOG_ICON,
  DEFAULT_REVIEWED_BY,
  buildDefaultBlogContent,
  compileBlogBodyHtml,
  createEmptySection,
  createKeyTakeawaysSection,
  estimateReadTime,
  formatBlogContentJsx,
  formatBlogDate,
  formatDefaultMetaTitle,
  getBlogCanonicalUrl,
  hydrateBlogContentFromPost,
  slugifyBlog,
  toAbsoluteImageUrl,
} from "@/lib/blogContent";
import "../../admin.css";
import "../../components/datatable.css";

const RichHtmlEditor = dynamic(() => import("../../seo-pages/components/RichHtmlEditor"), {
  ssr: false,
  loading: () => (
    <div
      className="adt-skeleton"
      style={{ height: 150, borderRadius: 6, border: "1px solid #e2e8f0" }}
    />
  ),
});

const FloatingVerticalToolbar = dynamic(
  () => import("../../seo-pages/components/FloatingVerticalToolbar"),
  { ssr: false }
);

const BlogPreviewModal = dynamic(() => import("./BlogPreviewModal"), {
  ssr: false,
});

function buildInitialBlogState(initialData) {
  if (initialData && initialData.id) {
    const hydrated = hydrateBlogContentFromPost(initialData);
    return {
      ...hydrated,
      heroBadge: initialData.heroBadge || "",
      published: initialData.published ?? true,
    };
  }
  return {
    ...buildDefaultBlogContent({
      date: formatBlogDate(),
      category: DEFAULT_BLOG_CATEGORY,
      author: DEFAULT_BLOG_AUTHOR,
    }),
    heroBadge: "",
    published: true,
  };
}

export default function BlogPostForm({ initialData = null }) {
  const router = useRouter();
  const isEditing = Boolean(initialData && initialData.id);

  const [activeTab, setActiveTab] = useState("seo");
  const [form, setForm] = useState(() => buildInitialBlogState(initialData));

  const [slugLocked, setSlugLocked] = useState(isEditing);
  const [metaTitleLocked, setMetaTitleLocked] = useState(
    Boolean(isEditing && initialData?.metaTags?.title)
  );
  const [metaDescLocked, setMetaDescLocked] = useState(
    Boolean(isEditing && initialData?.metaTags?.description)
  );
  const [remoteSlugDuplicate, setRemoteSlugDuplicate] = useState(false);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [showCodePreview, setShowCodePreview] = useState(false);
  const [activeEditor, setActiveEditor] = useState(null);
  const [sourceMode, setSourceMode] = useState(false);

  const DRAFT_KEY =
    isEditing && initialData?.id
      ? `blog_post_edit_draft_${initialData.id}`
      : "blog_post_new_draft_v2";
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);

  // Restore auto-saved draft on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(DRAFT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          const { _activeTab, ...rest } = parsed;
          setForm((prev) => ({ ...prev, ...rest }));
          if (rest.slug) setSlugLocked(true);
          if (_activeTab) setActiveTab(_activeTab);
          setHasRestoredDraft(true);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [DRAFT_KEY]);

  // Debounced auto-save to localStorage
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({ ...form, _activeTab: activeTab })
        );
      } catch {
        // ignore storage errors
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [form, activeTab, DRAFT_KEY]);

  // Remote slug duplicate check
  useEffect(() => {
    const trimmedSlug = String(form.slug || "").trim().toLowerCase();
    if (!trimmedSlug) {
      setRemoteSlugDuplicate(false);
      return undefined;
    }
    if (
      isEditing &&
      trimmedSlug === String(initialData?.slug || "").trim().toLowerCase()
    ) {
      setRemoteSlugDuplicate(false);
      return undefined;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ slug: trimmedSlug });
        if (initialData?.id) params.set("excludeId", String(initialData.id));
        const res = await fetch(`/api/admin/posts/check-slug?${params.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => ({}));
        setRemoteSlugDuplicate(Boolean(data.exists));
      } catch {
        // ignore abort
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [form.slug, isEditing, initialData?.id, initialData?.slug]);

  function handleDiscardDraft() {
    if (
      window.confirm(
        isEditing
          ? "Discard unsaved changes and reload original blog post?"
          : "Discard this auto-saved draft and reset to default?"
      )
    ) {
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {}
      setForm(buildInitialBlogState(initialData));
      setSlugLocked(isEditing);
      setHasRestoredDraft(false);
      toast("Draft discarded.", "info");
    }
  }

  function syncMetaWithValues(nextForm, { syncTitle = false, syncDesc = false, syncSlug = false } = {}) {
    const canonical = getBlogCanonicalUrl(nextForm.slug);
    const metaTitle = syncTitle && !metaTitleLocked
      ? formatDefaultMetaTitle(nextForm.title)
      : nextForm.metaTags?.title || "";
    const metaDescription = syncDesc && !metaDescLocked
      ? nextForm.content || nextForm.subtitle || ""
      : nextForm.metaTags?.description || "";
    const absImg = toAbsoluteImageUrl(nextForm.image);

    return {
      ...nextForm,
      metaTags: {
        ...nextForm.metaTags,
        title: metaTitle,
        description: metaDescription,
        alternates: {
          canonical: syncSlug ? canonical : nextForm.metaTags?.alternates?.canonical || canonical,
        },
        openGraph: {
          ...nextForm.metaTags?.openGraph,
          type: nextForm.metaTags?.openGraph?.type || "article",
          url: syncSlug ? canonical : nextForm.metaTags?.openGraph?.url || canonical,
          title: metaTitle,
          description: metaDescription,
          images: [
            {
              url: nextForm.metaTags?.openGraph?.images?.[0]?.url || absImg,
              width: 1200,
              height: 630,
              alt: nextForm.metaTags?.openGraph?.images?.[0]?.alt || nextForm.title || "Oracle Eye Hospital Blog",
            },
          ],
        },
        twitter: {
          ...nextForm.metaTags?.twitter,
          card: nextForm.metaTags?.twitter?.card || "summary_large_image",
          title: metaTitle,
          description: metaDescription,
          images: [nextForm.metaTags?.twitter?.images?.[0] || absImg],
        },
        icons: {
          icon: nextForm.metaTags?.icons?.icon || DEFAULT_BLOG_ICON,
        },
      },
    };
  }

  function handleTitleChange(e) {
    const newTitle = e.target.value;
    setForm((prev) => {
      const nextSlug = !slugLocked ? slugifyBlog(newTitle) : prev.slug;
      return syncMetaWithValues(
        { ...prev, title: newTitle, slug: nextSlug },
        { syncTitle: true, syncSlug: !slugLocked }
      );
    });
  }

  function handleSlugChange(e) {
    setSlugLocked(true);
    const nextSlug = slugifyBlog(e.target.value);
    setForm((prev) =>
      syncMetaWithValues({ ...prev, slug: nextSlug }, { syncSlug: true })
    );
  }

  function syncSlugWithTitle() {
    setSlugLocked(false);
    setForm((prev) => {
      const nextSlug = slugifyBlog(prev.title);
      return syncMetaWithValues({ ...prev, slug: nextSlug }, { syncSlug: true });
    });
  }

  function handleExcerptChange(val) {
    setForm((prev) =>
      syncMetaWithValues({ ...prev, content: val }, { syncDesc: true })
    );
  }

  function handleImageUpload(url) {
    const absImg = toAbsoluteImageUrl(url);
    setForm((prev) => ({
      ...prev,
      image: url,
      metaTags: {
        ...prev.metaTags,
        openGraph: {
          ...prev.metaTags?.openGraph,
          images: [
            {
              url: absImg,
              width: 1200,
              height: 630,
              alt: prev.title || "Oracle Eye Hospital Blog",
            },
          ],
        },
        twitter: {
          ...prev.metaTags?.twitter,
          images: [absImg],
        },
      },
    }));
  }

  function updateMetaTagField(field, value) {
    if (field === "title") setMetaTitleLocked(true);
    if (field === "description") setMetaDescLocked(true);

    setForm((prev) => {
      const nextMeta = { ...prev.metaTags, [field]: value };
      if (field === "title") {
        nextMeta.openGraph = { ...nextMeta.openGraph, title: value };
        nextMeta.twitter = { ...nextMeta.twitter, title: value };
      }
      if (field === "description") {
        nextMeta.openGraph = { ...nextMeta.openGraph, description: value };
        nextMeta.twitter = { ...nextMeta.twitter, description: value };
      }
      return { ...prev, metaTags: nextMeta };
    });
  }

  function updateReviewedBy(field, value) {
    setForm((prev) => ({
      ...prev,
      fullContent: {
        ...prev.fullContent,
        reviewedBy: {
          ...prev.fullContent?.reviewedBy,
          [field]: value,
        },
      },
    }));
  }

  // Sections management
  function addSection(isKeyTakeaways = false) {
    setForm((prev) => ({
      ...prev,
      fullContent: {
        ...prev.fullContent,
        sections: [
          ...(prev.fullContent?.sections || []),
          isKeyTakeaways ? createKeyTakeawaysSection([""]) : createEmptySection("", false),
        ],
      },
    }));
  }

  function updateSectionHeading(secIdx, heading) {
    setForm((prev) => {
      const sections = [...(prev.fullContent?.sections || [])];
      sections[secIdx] = { ...sections[secIdx], heading };
      return { ...prev, fullContent: { ...prev.fullContent, sections } };
    });
  }

  function moveSection(secIdx, dir) {
    setForm((prev) => {
      const sections = [...(prev.fullContent?.sections || [])];
      const target = secIdx + dir;
      if (target < 0 || target >= sections.length) return prev;
      [sections[secIdx], sections[target]] = [sections[target], sections[secIdx]];
      return { ...prev, fullContent: { ...prev.fullContent, sections } };
    });
  }

  function removeSection(secIdx) {
    setForm((prev) => ({
      ...prev,
      fullContent: {
        ...prev.fullContent,
        sections: (prev.fullContent?.sections || []).filter((_, i) => i !== secIdx),
      },
    }));
  }

  function addContentBlock(secIdx, type, presetText = "") {
    setForm((prev) => {
      const sections = [...(prev.fullContent?.sections || [])];
      const blocks = [...(sections[secIdx]?.content || [])];
      if (type === "bullets") {
        blocks.push({ type: "bullets", items: [""] });
      } else {
        blocks.push({ type: "paragraph", text: presetText });
      }
      sections[secIdx] = { ...sections[secIdx], content: blocks };
      return { ...prev, fullContent: { ...prev.fullContent, sections } };
    });
  }

  function updateParagraphBlock(secIdx, blkIdx, text) {
    setForm((prev) => {
      const sections = [...(prev.fullContent?.sections || [])];
      const blocks = [...(sections[secIdx]?.content || [])];
      blocks[blkIdx] = { ...blocks[blkIdx], type: "paragraph", text };
      sections[secIdx] = { ...sections[secIdx], content: blocks };
      return { ...prev, fullContent: { ...prev.fullContent, sections } };
    });
  }

  function moveContentBlock(secIdx, blkIdx, dir) {
    setForm((prev) => {
      const sections = [...(prev.fullContent?.sections || [])];
      const blocks = [...(sections[secIdx]?.content || [])];
      const target = blkIdx + dir;
      if (target < 0 || target >= blocks.length) return prev;
      [blocks[blkIdx], blocks[target]] = [blocks[target], blocks[blkIdx]];
      sections[secIdx] = { ...sections[secIdx], content: blocks };
      return { ...prev, fullContent: { ...prev.fullContent, sections } };
    });
  }

  function removeContentBlock(secIdx, blkIdx) {
    setForm((prev) => {
      const sections = [...(prev.fullContent?.sections || [])];
      const blocks = (sections[secIdx]?.content || []).filter((_, i) => i !== blkIdx);
      sections[secIdx] = { ...sections[secIdx], content: blocks };
      return { ...prev, fullContent: { ...prev.fullContent, sections } };
    });
  }

  function addBulletItem(secIdx, blkIdx) {
    setForm((prev) => {
      const sections = [...(prev.fullContent?.sections || [])];
      const blocks = [...(sections[secIdx]?.content || [])];
      const items = [...(blocks[blkIdx]?.items || []), ""];
      blocks[blkIdx] = { ...blocks[blkIdx], items };
      sections[secIdx] = { ...sections[secIdx], content: blocks };
      return { ...prev, fullContent: { ...prev.fullContent, sections } };
    });
  }

  function updateBulletItem(secIdx, blkIdx, itemIdx, value) {
    setForm((prev) => {
      const sections = [...(prev.fullContent?.sections || [])];
      const blocks = [...(sections[secIdx]?.content || [])];
      const items = [...(blocks[blkIdx]?.items || [])];
      items[itemIdx] = value;
      blocks[blkIdx] = { ...blocks[blkIdx], items };
      sections[secIdx] = { ...sections[secIdx], content: blocks };
      return { ...prev, fullContent: { ...prev.fullContent, sections } };
    });
  }

  function removeBulletItem(secIdx, blkIdx, itemIdx) {
    setForm((prev) => {
      const sections = [...(prev.fullContent?.sections || [])];
      const blocks = [...(sections[secIdx]?.content || [])];
      const items = (blocks[blkIdx]?.items || []).filter((_, i) => i !== itemIdx);
      blocks[blkIdx] = { ...blocks[blkIdx], items };
      sections[secIdx] = { ...sections[secIdx], content: blocks };
      return { ...prev, fullContent: { ...prev.fullContent, sections } };
    });
  }

  // FAQs management
  function addFaq() {
    setForm((prev) => ({
      ...prev,
      faqs: [...(prev.faqs || []), { question: "", answer: "" }],
    }));
  }

  function updateFaq(idx, field, value) {
    setForm((prev) => {
      const faqs = [...(prev.faqs || [])];
      faqs[idx] = { ...faqs[idx], [field]: value };
      return { ...prev, faqs };
    });
  }

  function moveFaq(idx, dir) {
    setForm((prev) => {
      const faqs = [...(prev.faqs || [])];
      const target = idx + dir;
      if (target < 0 || target >= faqs.length) return prev;
      [faqs[idx], faqs[target]] = [faqs[target], faqs[idx]];
      return { ...prev, faqs };
    });
  }

  function removeFaq(idx) {
    setForm((prev) => ({
      ...prev,
      faqs: (prev.faqs || []).filter((_, i) => i !== idx),
    }));
  }

  // Tab navigation
  const TABS_ORDER = ["seo", "details", "content", "faqs"];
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

  const generatedJsxText = useMemo(() => formatBlogContentJsx(form), [form]);

  function handleCopyContentJsx() {
    navigator.clipboard
      ?.writeText(generatedJsxText)
      .then(() => toast("content.jsx copied to clipboard!", "success"))
      .catch(() => toast("Could not copy automatically.", "error"));
  }

  function handleDownloadContentJsx() {
    const blob = new Blob([generatedJsxText], { type: "text/javascript;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${form.slug || "blog"}-content.jsx`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleSave(e) {
    if (e) e.preventDefault();
    setFormError("");

    const title = String(form.title || "").trim();
    const slug = slugifyBlog(form.slug || title);
    const excerpt = String(form.content || form.subtitle || form.fullContent?.introduction || "").trim();
    const compiledBody = compileBlogBodyHtml(form.fullContent);

    if (title.length < 2) {
      setFormError("Blog Title is required (minimum 2 characters).");
      setActiveTab("details");
      return;
    }
    if (!slug) {
      setFormError("A valid URL slug is required.");
      setActiveTab("seo");
      return;
    }
    if (remoteSlugDuplicate) {
      setFormError(`The slug "${slug}" is already in use. Please choose a unique slug.`);
      setActiveTab("seo");
      return;
    }
    if (!excerpt) {
      setFormError("Excerpt / Summary is required.");
      setActiveTab("details");
      return;
    }
    if (!compiledBody) {
      setFormError("Please add an introduction or at least one content section.");
      setActiveTab("content");
      return;
    }

    setSaving(true);
    const url = isEditing ? `/api/admin/posts/${initialData.id}` : "/api/admin/posts";
    const method = isEditing ? "PUT" : "POST";

    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "BLOG",
          title,
          slug,
          subtitle: form.subtitle,
          category: form.category,
          heroBadge: String(form.heroBadge || "").trim(),
          author: form.author,
          date: form.date,
          readTime: form.readTime || estimateReadTime(form.fullContent),
          image: form.image || null,
          excerpt,
          content: excerpt,
          body: compiledBody,
          tags: Array.isArray(form.tags) ? form.tags.filter((t) => String(t).trim()) : [],
          fullContent: form.fullContent,
          faqs: form.faqs,
          metaTags: form.metaTags,
          published: Boolean(form.published),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || "Failed to save blog post. Please check details.";
        setFormError(msg);
        toast(msg, "error");
        return;
      }

      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {}

      toast(
        isEditing
          ? form.published
            ? "Blog post updated & synced to sitemap!"
            : "Blog post updated!"
          : form.published
          ? "Blog post published & added to sitemap!"
          : "Blog post saved as draft!",
        "success"
      );
      router.push("/admin/blog");
      router.refresh();
    } catch {
      const msg = "Network error. Please try again.";
      setFormError(msg);
      toast(msg, "error");
    } finally {
      setSaving(false);
    }
  }

  const metaTitleLen = (form.metaTags?.title || "").length;
  const metaDescLen = (form.metaTags?.description || "").length;

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", paddingBottom: 70 }}>
      {/* Top Action Bar (SEO-Page style) */}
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
            href="/admin/blog"
            prefetch={false}
            title="Back to Blog Posts"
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
            }}
          >
            <ArrowLeft size={14} />
            <span>Back</span>
          </Link>

          <div style={{ minWidth: 0, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <h2
                style={{
                  margin: 0,
                  fontSize: 15,
                  fontWeight: 700,
                  color: "#0f172a",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  maxWidth: 400,
                  lineHeight: 1.3,
                }}
                title={form.title || "Blog Post"}
              >
                {isEditing ? `Edit Blog: ${form.title || "Blog Post"}` : "Add New Blog Post"}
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
              }}
            >
              <span>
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
                  /blog/{form.slug || "[slug]"}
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
                    }}
                  >
                    Discard Draft
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Controls */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => setForm((prev) => ({ ...prev, published: !prev.published }))}
            style={{
              height: 32,
              padding: "0 10px",
              fontSize: 11.5,
              fontWeight: 600,
              cursor: "pointer",
              borderRadius: 6,
              border: form.published ? "1px solid #a7f3d0" : "1px solid #fecaca",
              background: form.published ? "#ecfdf5" : "#fef2f2",
              color: form.published ? "#059669" : "#dc2626",
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              whiteSpace: "nowrap",
            }}
            title={form.published ? "Click to switch to Draft" : "Click to Publish"}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: "50%",
                background: form.published ? "#10b981" : "#ef4444",
              }}
            />
            {form.published ? "Published" : "Draft"}
          </button>

          {isEditing && form.slug && (
            <a
              href={`/blog/${form.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              title="View live blog post"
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
              }}
            >
              <ExternalLink size={13} />
              <span>View Live</span>
            </a>
          )}

          <button
            type="button"
            onClick={() => setShowPreview(true)}
            title="Preview Blog Page"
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
            }}
          >
            <Eye size={13} />
            <span>Preview</span>
          </button>

          {!isEditing && !isLastTab ? (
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
              }}
            >
              <span>Next</span> <ArrowRight size={13} />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              style={{
                height: 32,
                padding: "0 14px",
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
              }}
            >
              {saving ? (
                <>
                  <Loader2 size={13} className="adt-spin" />
                  <span>Saving…</span>
                </>
              ) : (
                <>
                  <Save size={13} />
                  <span>{isEditing ? "Update Blog" : "Publish Blog"}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {formError && (
        <div
          style={{
            padding: "12px 16px",
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            borderRadius: 8,
            marginBottom: 16,
            display: "flex",
            alignItems: "center",
            gap: 10,
            fontSize: 13.5,
          }}
        >
          <AlertCircle size={18} />
          <span>{formError}</span>
        </div>
      )}

      {/* Tabs Navigation (identical to SEO Page Form) */}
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
          { id: "seo", label: "1. SEO & Meta Tags", icon: Sparkles },
          { id: "details", label: "2. Blog Details & Hero", icon: Layers },
          { id: "content", label: "3. Content & Sections", icon: FileText },
          { id: "faqs", label: "4. FAQs & Reviewed By", icon: ShieldCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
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

      {/* Form Card */}
      <div
        className="adt-content-card"
        style={{
          borderRadius: "0 0 8px 8px",
          borderTop: "1px solid #e5e7eb",
          padding: 24,
        }}
      >
        <form onSubmit={handleSave}>
          {/* ============================================================ */}
          {/* TAB 1: SEO & META TAGS                                       */}
          {/* ============================================================ */}
          {activeTab === "seo" && (
            <div style={{ display: "grid", gap: 18 }}>
              <h3 style={{ margin: "0 0 6px 0", fontSize: 16, color: "#111827", fontWeight: 700 }}>
                Search Engine Optimization, Open Graph &amp; Twitter Meta Tags
              </h3>

              {/* Slug */}
              <div className="adt-field">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <label>URL Slug * (under /blog/)</label>
                  {slugLocked && (
                    <button
                      type="button"
                      onClick={syncSlugWithTitle}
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
                  <span style={{ fontSize: 13, color: "#6b7280", whiteSpace: "nowrap" }}>/blog/</span>
                  <input
                    type="text"
                    required
                    placeholder="e.g. laser-vs-traditional-cataract-surgery"
                    value={form.slug}
                    onChange={handleSlugChange}
                    style={{
                      flex: 1,
                      borderColor: remoteSlugDuplicate ? "#dc2626" : undefined,
                    }}
                  />
                </div>
                {remoteSlugDuplicate && (
                  <div style={{ fontSize: 12, color: "#dc2626", marginTop: 5, fontWeight: 600 }}>
                    The slug &quot;{form.slug}&quot; is already in use. Please choose a unique slug.
                  </div>
                )}
              </div>

              {/* Meta Title */}
              <div className="adt-field">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <label>Meta Title (metaTags.title)</label>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color:
                        metaTitleLen > 60
                          ? "#d97706"
                          : metaTitleLen >= 45
                          ? "#0d9488"
                          : "#6b7280",
                    }}
                  >
                    {metaTitleLen}/60 characters
                  </span>
                </div>
                <input
                  type="text"
                  placeholder="e.g. Laser vs Traditional Cataract Surgery | Oracle Eye Hospital"
                  value={form.metaTags?.title || ""}
                  onChange={(e) => updateMetaTagField("title", e.target.value)}
                />
              </div>

              {/* Meta Description */}
              <div className="adt-field">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <label>Meta Description (metaTags.description)</label>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color:
                        metaDescLen > 160
                          ? "#d97706"
                          : metaDescLen >= 120
                          ? "#0d9488"
                          : "#6b7280",
                    }}
                  >
                    {metaDescLen}/160 characters
                  </span>
                </div>
                <textarea
                  rows={3}
                  placeholder="Concise summary for Google search snippets and social shares..."
                  value={form.metaTags?.description || ""}
                  onChange={(e) => updateMetaTagField("description", e.target.value)}
                />
              </div>

              {/* Keywords & Canonical */}
              <div className="oeh-blog-2col">
                <div className="adt-field">
                  <label>Keywords (metaTags.keywords)</label>
                  <input
                    type="text"
                    placeholder="cataract surgery, eye care moradabad, oracle eye hospital"
                    value={form.metaTags?.keywords || ""}
                    onChange={(e) => updateMetaTagField("keywords", e.target.value)}
                  />
                </div>

                <div className="adt-field">
                  <label>Canonical URL (metaTags.alternates.canonical)</label>
                  <input
                    type="url"
                    placeholder={`https://www.oracleeyehospital.com/blog/${form.slug || ""}`}
                    value={form.metaTags?.alternates?.canonical || ""}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        metaTags: {
                          ...prev.metaTags,
                          alternates: { canonical: e.target.value },
                          openGraph: {
                            ...prev.metaTags?.openGraph,
                            url: e.target.value,
                          },
                        },
                      }))
                    }
                  />
                </div>
              </div>

              {/* OpenGraph & Twitter Defaults */}
              <div
                style={{
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  borderRadius: 8,
                  padding: 16,
                  display: "grid",
                  gap: 14,
                }}
              >
                <div style={{ fontSize: 13.5, fontWeight: 700, color: "#0f172a" }}>
                  Open Graph &amp; Twitter Card (Auto-synced defaults)
                </div>

                <div className="oeh-blog-2col">
                  <div className="adt-field">
                    <label>OpenGraph Type</label>
                    <input
                      type="text"
                      value={form.metaTags?.openGraph?.type || "article"}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          metaTags: {
                            ...prev.metaTags,
                            openGraph: { ...prev.metaTags?.openGraph, type: e.target.value },
                          },
                        }))
                      }
                    />
                  </div>

                  <div className="adt-field">
                    <label>Twitter Card</label>
                    <input
                      type="text"
                      value={form.metaTags?.twitter?.card || "summary_large_image"}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          metaTags: {
                            ...prev.metaTags,
                            twitter: { ...prev.metaTags?.twitter, card: e.target.value },
                          },
                        }))
                      }
                    />
                  </div>
                </div>

                <div className="oeh-blog-2col">
                  <div className="adt-field">
                    <label>OG Image URL (1200×630)</label>
                    <input
                      type="text"
                      placeholder="Auto-filled from Featured Image"
                      value={form.metaTags?.openGraph?.images?.[0]?.url || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setForm((prev) => ({
                          ...prev,
                          metaTags: {
                            ...prev.metaTags,
                            openGraph: {
                              ...prev.metaTags?.openGraph,
                              images: [
                                {
                                  url: val,
                                  width: 1200,
                                  height: 630,
                                  alt: prev.metaTags?.openGraph?.images?.[0]?.alt || prev.title || "",
                                },
                              ],
                            },
                            twitter: {
                              ...prev.metaTags?.twitter,
                              images: [val],
                            },
                          },
                        }));
                      }}
                    />
                  </div>

                  <div className="adt-field">
                    <label>Favicon / Icon (metaTags.icons.icon)</label>
                    <input
                      type="text"
                      value={form.metaTags?.icons?.icon || DEFAULT_BLOG_ICON}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          metaTags: {
                            ...prev.metaTags,
                            icons: { icon: e.target.value },
                          },
                        }))
                      }
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================ */}
          {/* TAB 2: BLOG DETAILS & HERO                                   */}
          {/* ============================================================ */}
          {activeTab === "details" && (
            <div style={{ display: "grid", gap: 18 }}>
              <h3 style={{ margin: "0 0 6px 0", fontSize: 16, color: "#111827", fontWeight: 700 }}>
                Blog Details, Author Info &amp; Featured Image
              </h3>

              <div className="oeh-blog-meta-grid">
                <div style={{ display: "grid", gap: 16 }}>
                  <div className="adt-field">
                    <label>Blog Title *</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      placeholder="Enter blog post title"
                      value={form.title}
                      onChange={handleTitleChange}
                      style={{ fontSize: 15, fontWeight: 600 }}
                    />
                  </div>

                  <div className="adt-field">
                    <label>Subtitle (subtitle)</label>
                    <input
                      type="text"
                      placeholder="Optional secondary headline or sub-summary"
                      value={form.subtitle || ""}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, subtitle: e.target.value }))
                      }
                    />
                  </div>

                  <div className="oeh-blog-2col">
                    <div className="adt-field">
                      <label>Category</label>
                      <input
                        type="text"
                        placeholder="Eye Care"
                        value={form.category || ""}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, category: e.target.value }))
                        }
                      />
                    </div>

                    <div className="adt-field">
                      <label>Hero Badge Pill Text (Optional)</label>
                      <input
                        type="text"
                        maxLength={255}
                        placeholder="e.g. Eye Care Tips"
                        value={form.heroBadge || ""}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, heroBadge: e.target.value }))
                        }
                      />
                    </div>
                  </div>

                  <div className="oeh-blog-3col">
                    <div className="adt-field">
                      <label>Author</label>
                      <input
                        type="text"
                        placeholder="Dr. Girjesh Kain"
                        value={form.author || ""}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, author: e.target.value }))
                        }
                      />
                    </div>

                    <div className="adt-field">
                      <label>Date</label>
                      <input
                        type="text"
                        placeholder="18 Dec 2026"
                        value={form.date || ""}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, date: e.target.value }))
                        }
                      />
                    </div>

                    <div className="adt-field">
                      <label>Read Time</label>
                      <input
                        type="text"
                        placeholder="4 min read"
                        value={form.readTime || ""}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, readTime: e.target.value }))
                        }
                      />
                    </div>
                  </div>

                  <div className="adt-field">
                    <label>Tags (comma-separated)</label>
                    <input
                      type="text"
                      placeholder="Eye Care, Cataract Surgery, Oracle Eye Hospital"
                      value={Array.isArray(form.tags) ? form.tags.join(", ") : ""}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          tags: e.target.value
                            .split(",")
                            .map((t) => t.trimStart()),
                        }))
                      }
                    />
                  </div>

                  <div className="adt-field">
                    <label>Excerpt / Summary * (content)</label>
                    <textarea
                      rows={3}
                      required
                      placeholder="Short brief or summary for blog cards and hero description..."
                      value={form.content || ""}
                      onChange={(e) => handleExcerptChange(e.target.value)}
                    />
                  </div>
                </div>

                {/* Right Column: Featured Image & Visibility */}
                <div style={{ display: "grid", gap: 16 }}>
                  <ImageUpload
                    label="Featured Image (Optional)"
                    currentUrl={form.image}
                    onUpload={handleImageUpload}
                  />

                  <div
                    style={{
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      borderRadius: 8,
                      padding: "12px 14px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: "#0f172a" }}>
                        Visibility Status
                      </div>
                      <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 2 }}>
                        {form.published
                          ? "Published (Visible on /blog & Sitemap)"
                          : "Draft (Hidden from /blog & Sitemap)"}
                      </div>
                    </div>
                    <label className="adt-toggle" style={{ flexShrink: 0 }}>
                      <input
                        type="checkbox"
                        checked={form.published}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, published: e.target.checked }))
                        }
                      />
                      <span className="adt-toggle-slider"></span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================ */}
          {/* TAB 3: CONTENT & SECTIONS (fullContent.introduction/sections)*/}
          {/* ============================================================ */}
          {activeTab === "content" && (
            <div style={{ display: "grid", gap: 22 }}>
              {/* Introduction */}
              <div
                style={{
                  border: "1px solid #e2e8f0",
                  borderRadius: 8,
                  padding: 16,
                  background: "#ffffff",
                }}
              >
                <div className="adt-field">
                  <label style={{ fontSize: 14, fontWeight: 700, color: "#0f172a" }}>
                    Introduction (fullContent.introduction)
                  </label>
                  <p style={{ margin: "0 0 8px 0", fontSize: 12, color: "#64748b" }}>
                    Opening clinical introduction displayed at the top of the blog article.
                  </p>
                  <RichHtmlEditor
                    value={form.fullContent?.introduction || ""}
                    onChange={(html) =>
                      setForm((prev) => ({
                        ...prev,
                        fullContent: { ...prev.fullContent, introduction: html },
                      }))
                    }
                    placeholder="Write the opening introduction for your blog article..."
                    minHeight={130}
                    hideToolbar={true}
                    sourceMode={sourceMode}
                    onSourceModeChange={setSourceMode}
                    onEditorFocus={(ed) => setActiveEditor(ed)}
                    onEditorReady={(ed) => setActiveEditor((prev) => prev || ed)}
                  />
                </div>
              </div>

              {/* Sections Header */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 10,
                }}
              >
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, color: "#111827", fontWeight: 700 }}>
                    Article Sections (fullContent.sections)
                  </h3>
                  <p style={{ margin: "4px 0 0 0", fontSize: 12, color: "#6b7280" }}>
                    Each section heading automatically generates a Table of Contents anchor link.
                  </p>
                </div>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => addSection(true)}
                    style={{
                      padding: "7px 12px",
                      background: "#f0fdfa",
                      border: "1px solid #99f6e4",
                      color: "#0f766e",
                      borderRadius: 6,
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                    }}
                  >
                    <Plus size={14} /> Add Key Takeaways
                  </button>
                  <button
                    type="button"
                    onClick={() => addSection(false)}
                    className="adt-btn-save"
                    style={{ background: "#0d9488", display: "inline-flex", alignItems: "center", gap: 6 }}
                  >
                    <Plus size={15} /> Add Section
                  </button>
                </div>
              </div>

              {/* Sections List */}
              <div style={{ display: "grid", gap: 18 }}>
                {(form.fullContent?.sections || []).map((sec, secIdx) => (
                  <div
                    key={secIdx}
                    style={{
                      border: "1px solid #e2e8f0",
                      borderRadius: 8,
                      background: "#ffffff",
                      overflow: "hidden",
                    }}
                  >
                    {/* Section Toolbar */}
                    <div
                      style={{
                        padding: "10px 16px",
                        background: "#f8fafc",
                        borderBottom: "1px solid #e2e8f0",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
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
                          #{secIdx + 1}
                        </span>
                        <span style={{ fontWeight: 600, color: "#1e293b", fontSize: 14 }}>
                          {sec.heading || "Untitled Section"}
                        </span>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <button
                          type="button"
                          onClick={() => moveSection(secIdx, -1)}
                          disabled={secIdx === 0}
                          title="Move section up"
                          style={{
                            background: "none",
                            border: "1px solid #cbd5e1",
                            borderRadius: 4,
                            padding: 4,
                            cursor: secIdx === 0 ? "not-allowed" : "pointer",
                            opacity: secIdx === 0 ? 0.4 : 1,
                          }}
                        >
                          <ChevronUp size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSection(secIdx, 1)}
                          disabled={secIdx === (form.fullContent?.sections?.length || 1) - 1}
                          title="Move section down"
                          style={{
                            background: "none",
                            border: "1px solid #cbd5e1",
                            borderRadius: 4,
                            padding: 4,
                            cursor:
                              secIdx === (form.fullContent?.sections?.length || 1) - 1
                                ? "not-allowed"
                                : "pointer",
                            opacity:
                              secIdx === (form.fullContent?.sections?.length || 1) - 1 ? 0.4 : 1,
                          }}
                        >
                          <ChevronDown size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeSection(secIdx)}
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
                      <div className="adt-field">
                        <label>Section Heading *</label>
                        <input
                          type="text"
                          placeholder="e.g. What Causes Cataracts? or Key Takeaways"
                          value={sec.heading || ""}
                          onChange={(e) => updateSectionHeading(secIdx, e.target.value)}
                        />
                      </div>

                      {/* Content Blocks inside Section */}
                      <div style={{ display: "grid", gap: 12 }}>
                        {(sec.content || []).map((blk, blkIdx) => (
                          <div
                            key={blkIdx}
                            style={{
                              border: "1px solid #e2e8f0",
                              borderRadius: 6,
                              padding: 12,
                              background: "#f8fafc",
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
                              <span
                                style={{
                                  fontSize: 11,
                                  fontWeight: 700,
                                  textTransform: "uppercase",
                                  color: blk.type === "bullets" ? "#0f766e" : "#475569",
                                  background: blk.type === "bullets" ? "#ccfbf1" : "#e2e8f0",
                                  padding: "2px 8px",
                                  borderRadius: 4,
                                }}
                              >
                                {blk.type === "bullets" ? "Bullets Block" : "Paragraph Block"}
                              </span>

                              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                                <button
                                  type="button"
                                  onClick={() => moveContentBlock(secIdx, blkIdx, -1)}
                                  disabled={blkIdx === 0}
                                  style={{
                                    background: "#fff",
                                    border: "1px solid #cbd5e1",
                                    borderRadius: 4,
                                    padding: 3,
                                    cursor: blkIdx === 0 ? "not-allowed" : "pointer",
                                    opacity: blkIdx === 0 ? 0.4 : 1,
                                  }}
                                >
                                  <ChevronUp size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveContentBlock(secIdx, blkIdx, 1)}
                                  disabled={blkIdx === (sec.content?.length || 1) - 1}
                                  style={{
                                    background: "#fff",
                                    border: "1px solid #cbd5e1",
                                    borderRadius: 4,
                                    padding: 3,
                                    cursor:
                                      blkIdx === (sec.content?.length || 1) - 1
                                        ? "not-allowed"
                                        : "pointer",
                                    opacity:
                                      blkIdx === (sec.content?.length || 1) - 1 ? 0.4 : 1,
                                  }}
                                >
                                  <ChevronDown size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeContentBlock(secIdx, blkIdx)}
                                  style={{
                                    background: "#fee2e2",
                                    border: "none",
                                    color: "#dc2626",
                                    borderRadius: 4,
                                    padding: 4,
                                    cursor: "pointer",
                                    marginLeft: 4,
                                  }}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>

                            {blk.type === "bullets" ? (
                              <div style={{ display: "grid", gap: 8 }}>
                                {(blk.items || []).map((item, itemIdx) => (
                                  <div
                                    key={itemIdx}
                                    style={{ display: "flex", alignItems: "center", gap: 8 }}
                                  >
                                    <span style={{ color: "#0d9488", fontWeight: 700 }}>•</span>
                                    <input
                                      type="text"
                                      value={item || ""}
                                      placeholder={`Bullet item #${itemIdx + 1}`}
                                      onChange={(e) =>
                                        updateBulletItem(secIdx, blkIdx, itemIdx, e.target.value)
                                      }
                                      style={{
                                        flex: 1,
                                        padding: "7px 10px",
                                        border: "1px solid #cbd5e1",
                                        borderRadius: 5,
                                        fontSize: 13,
                                        background: "#fff",
                                      }}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => removeBulletItem(secIdx, blkIdx, itemIdx)}
                                      style={{
                                        background: "#fee2e2",
                                        border: "none",
                                        color: "#dc2626",
                                        padding: 6,
                                        borderRadius: 4,
                                        cursor: "pointer",
                                      }}
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                ))}
                                <div>
                                  <button
                                    type="button"
                                    onClick={() => addBulletItem(secIdx, blkIdx)}
                                    style={{
                                      background: "#0d9488",
                                      color: "#fff",
                                      border: "none",
                                      borderRadius: 4,
                                      padding: "4px 10px",
                                      fontSize: 11.5,
                                      fontWeight: 600,
                                      cursor: "pointer",
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 4,
                                    }}
                                  >
                                    <Plus size={12} /> Add Bullet
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <RichHtmlEditor
                                value={blk.text || ""}
                                onChange={(html) => updateParagraphBlock(secIdx, blkIdx, html)}
                                placeholder="Write paragraph text (supports bold, links, phone links)..."
                                minHeight={100}
                                hideToolbar={true}
                                sourceMode={sourceMode}
                                onSourceModeChange={setSourceMode}
                                onEditorFocus={(ed) => setActiveEditor(ed)}
                              />
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Quick-add Block Buttons */}
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        <button
                          type="button"
                          onClick={() => addContentBlock(secIdx, "paragraph", "")}
                          style={{
                            padding: "5px 10px",
                            background: "#ffffff",
                            border: "1px solid #cbd5e1",
                            borderRadius: 5,
                            fontSize: 12,
                            fontWeight: 600,
                            color: "#334155",
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                          }}
                        >
                          <Plus size={13} /> Add Paragraph
                        </button>
                        <button
                          type="button"
                          onClick={() => addContentBlock(secIdx, "bullets")}
                          style={{
                            padding: "5px 10px",
                            background: "#ffffff",
                            border: "1px solid #cbd5e1",
                            borderRadius: 5,
                            fontSize: 12,
                            fontWeight: 600,
                            color: "#0f766e",
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                          }}
                        >
                          <List size={13} /> Add Bullets
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            addContentBlock(
                              secIdx,
                              "paragraph",
                              `<p><strong>Book an Appointment:</strong> <a href="tel:${DEFAULT_REVIEWED_BY.phone.replace(
                                /\s+/g,
                                ""
                              )}" style="color:#2563eb;">${DEFAULT_REVIEWED_BY.phone}</a></p>`
                            )
                          }
                          style={{
                            padding: "5px 10px",
                            background: "#eff6ff",
                            border: "1px solid #bfdbfe",
                            borderRadius: 5,
                            fontSize: 12,
                            fontWeight: 600,
                            color: "#1d4ed8",
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                          }}
                        >
                          <Phone size={12} /> Add Appointment CTA
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <FloatingVerticalToolbar
                activeEditor={activeEditor}
                orientation="horizontal"
                visible={true}
                sticky={true}
                stickyBottom={10}
                sourceMode={sourceMode}
                onToggleSource={() => setSourceMode((v) => !v)}
              />
            </div>
          )}

          {/* ============================================================ */}
          {/* TAB 4: FAQS & REVIEWED BY                                    */}
          {/* ============================================================ */}
          {activeTab === "faqs" && (
            <div style={{ display: "grid", gap: 26 }}>
              {/* FAQs */}
              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 14,
                  }}
                >
                  <div>
                    <h3 style={{ margin: 0, fontSize: 16, color: "#111827", fontWeight: 700 }}>
                      Frequently Asked Questions (faqs)
                    </h3>
                    <p style={{ margin: "4px 0 0 0", fontSize: 12, color: "#6b7280" }}>
                      Displayed as an interactive FAQ accordion at the bottom of the blog post.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addFaq}
                    className="adt-btn-save"
                    style={{ background: "#0d9488", display: "inline-flex", alignItems: "center", gap: 6 }}
                  >
                    <Plus size={15} /> Add FAQ
                  </button>
                </div>

                <div style={{ display: "grid", gap: 14 }}>
                  {(form.faqs || []).map((faq, idx) => (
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
                            disabled={idx === (form.faqs?.length || 1) - 1}
                            style={{
                              background: "none",
                              border: "1px solid #cbd5e1",
                              borderRadius: 4,
                              padding: 3,
                              cursor:
                                idx === (form.faqs?.length || 1) - 1 ? "not-allowed" : "pointer",
                              opacity: idx === (form.faqs?.length || 1) - 1 ? 0.4 : 1,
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
                            placeholder="e.g. Is cataract surgery covered under insurance?"
                            value={faq.question || ""}
                            onChange={(e) => updateFaq(idx, "question", e.target.value)}
                          />
                        </div>
                        <div className="adt-field">
                          <label>Answer</label>
                          <RichHtmlEditor
                            value={faq.answer || ""}
                            onChange={(html) => updateFaq(idx, "answer", html)}
                            placeholder="Provide a clear, patient-friendly answer..."
                            minHeight={95}
                            onEditorFocus={(ed) => setActiveEditor(ed)}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Reviewed By */}
              <div
                style={{
                  borderTop: "1px solid #e5e7eb",
                  paddingTop: 22,
                  display: "grid",
                  gap: 14,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 16, color: "#111827", fontWeight: 700 }}>
                      Medically Reviewed By (fullContent.reviewedBy)
                    </h3>
                    <p style={{ margin: "3px 0 0 0", fontSize: 12, color: "#6b7280" }}>
                      Pre-filled with Oracle Eye Hospital defaults. Edit if this post belongs to a specific department.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        fullContent: {
                          ...prev.fullContent,
                          reviewedBy: { ...DEFAULT_REVIEWED_BY },
                        },
                      }))
                    }
                    style={{
                      background: "#f8fafc",
                      border: "1px solid #cbd5e1",
                      borderRadius: 6,
                      padding: "5px 10px",
                      fontSize: 12,
                      fontWeight: 600,
                      color: "#334155",
                      cursor: "pointer",
                    }}
                  >
                    Reset Defaults
                  </button>
                </div>

                <div className="oeh-blog-2col">
                  <div className="adt-field">
                    <label>Department</label>
                    <input
                      type="text"
                      value={form.fullContent?.reviewedBy?.department || ""}
                      onChange={(e) => updateReviewedBy("department", e.target.value)}
                    />
                  </div>
                  <div className="adt-field">
                    <label>Hospital</label>
                    <input
                      type="text"
                      value={form.fullContent?.reviewedBy?.hospital || ""}
                      onChange={(e) => updateReviewedBy("hospital", e.target.value)}
                    />
                  </div>
                </div>

                <div className="adt-field">
                  <label>Address</label>
                  <input
                    type="text"
                    value={form.fullContent?.reviewedBy?.address || ""}
                    onChange={(e) => updateReviewedBy("address", e.target.value)}
                  />
                </div>

                <div className="oeh-blog-2col">
                  <div className="adt-field">
                    <label>Phone</label>
                    <input
                      type="text"
                      value={form.fullContent?.reviewedBy?.phone || ""}
                      onChange={(e) => updateReviewedBy("phone", e.target.value)}
                    />
                  </div>
                  <div className="adt-field">
                    <label>Website</label>
                    <input
                      type="url"
                      value={form.fullContent?.reviewedBy?.website || ""}
                      onChange={(e) => updateReviewedBy("website", e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* Content.jsx Export / Inspection */}
              <div
                style={{
                  borderTop: "1px solid #e5e7eb",
                  paddingTop: 18,
                  display: "grid",
                  gap: 10,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setShowCodePreview((v) => !v)}
                    style={{
                      background: "#f8fafc",
                      border: "1px solid #cbd5e1",
                      borderRadius: 6,
                      padding: "6px 12px",
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: "#334155",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <Code size={14} />
                    <span>{showCodePreview ? "Hide content.jsx Structure" : "Inspect content.jsx Structure"}</span>
                  </button>

                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      onClick={handleCopyContentJsx}
                      style={{
                        background: "#ffffff",
                        border: "1px solid #cbd5e1",
                        borderRadius: 6,
                        padding: "6px 12px",
                        fontSize: 12,
                        fontWeight: 600,
                        color: "#334155",
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                      }}
                    >
                      <Copy size={13} /> Copy content.jsx
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadContentJsx}
                      style={{
                        background: "#ffffff",
                        border: "1px solid #cbd5e1",
                        borderRadius: 6,
                        padding: "6px 12px",
                        fontSize: 12,
                        fontWeight: 600,
                        color: "#0f766e",
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                      }}
                    >
                      <Download size={13} /> Download content.jsx
                    </button>
                  </div>
                </div>

                {showCodePreview && (
                  <pre
                    style={{
                      margin: 0,
                      padding: 14,
                      background: "#0f172a",
                      color: "#38bdf8",
                      borderRadius: 8,
                      fontSize: 12,
                      lineHeight: 1.5,
                      maxHeight: 340,
                      overflow: "auto",
                    }}
                  >
                    {generatedJsxText}
                  </pre>
                )}
              </div>
            </div>
          )}

          {/* Bottom Actions (SEO-Page style) */}
          <div
            className="adt-form-actions"
            style={{
              marginTop: 28,
              paddingTop: 18,
              borderTop: "1px solid #e5e7eb",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
            }}
          >
            <Link
              href="/admin/blog"
              className="adt-btn-cancel-form"
              style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}
            >
              Cancel
            </Link>

            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {!isFirstTab && (
                <button
                  type="button"
                  onClick={goToPrevTab}
                  className="adt-btn-cancel-form"
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600 }}
                >
                  <ArrowLeft size={15} /> Previous
                </button>
              )}

              {!isEditing && !isLastTab ? (
                <button
                  type="button"
                  onClick={goToNextTab}
                  className="adt-btn-save"
                  style={{
                    background: "#2563eb",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    fontWeight: 600,
                  }}
                >
                  <span>Next</span> <ArrowRight size={15} />
                </button>
              ) : (
                <button
                  type="submit"
                  className="adt-btn-save"
                  disabled={saving}
                  style={{ background: "#0d9488", padding: "9px 22px", fontWeight: 600 }}
                >
                  {saving ? (
                    <>
                      <Loader2 size={14} className="adt-spin" /> Saving…
                    </>
                  ) : (
                    <>
                      <Save size={14} /> {isEditing ? "Update Blog Post" : "Publish Blog Post"}
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>

      {showPreview && (
        <BlogPreviewModal
          isOpen={showPreview}
          onClose={() => setShowPreview(false)}
          blogData={form}
        />
      )}

      <style jsx>{`
        .oeh-blog-meta-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.7fr) minmax(260px, 1fr);
          gap: 24px;
          align-items: start;
        }
        .oeh-blog-2col {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 14px;
        }
        .oeh-blog-3col {
          display: grid;
          grid-template-columns: 1fr 1fr 1fr;
          gap: 14px;
        }
        @media (max-width: 900px) {
          .oeh-blog-meta-grid,
          .oeh-blog-2col,
          .oeh-blog-3col {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </div>
  );
}
