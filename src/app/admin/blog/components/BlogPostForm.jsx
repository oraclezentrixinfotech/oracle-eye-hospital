"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Save,
  Loader2,
  RefreshCw,
  ExternalLink,
  AlertCircle,
  FileText,
} from "lucide-react";
import ImageUpload from "../../components/ImageUpload";
import RichHtmlEditor from "../../seo-pages/components/RichHtmlEditor";
import FloatingVerticalToolbar from "../../seo-pages/components/FloatingVerticalToolbar";
import { toast } from "../../components/Toast";
import "../../admin.css";
import "../../components/datatable.css";

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function initialBodyToHtml(rawBody) {
  const text = String(rawBody || "").trim();
  if (!text) return "";
  const looksLikeHtml = /<\/?(?:p|h[1-6]|ul|ol|li|strong|em|b|i|u|s|a|blockquote|pre|code|table|thead|tbody|tr|th|td|img|br|div|span)\b[^>]*>/i.test(
    text
  );
  if (looksLikeHtml) return text;

  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const out = [];
  let listType = null;

  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    const mdHeading = line.match(/^(#{1,6})\s+(.+)$/);
    if (mdHeading) {
      closeList();
      const lvl = Math.min(6, Math.max(2, mdHeading[1].length));
      out.push(`<h${lvl}>${escapeHtml(mdHeading[2].trim())}</h${lvl}>`);
      continue;
    }
    const boldHeading = line.match(/^(?:\*\*|__)(.+?)(?:\*\*|__)$/);
    if (boldHeading) {
      closeList();
      out.push(`<h2>${escapeHtml(boldHeading[1].trim())}</h2>`);
      continue;
    }
    const bullet = line.match(/^(?:[•\u2022]|[-*]\s+)\s*(.+)$/);
    if (bullet) {
      if (listType !== "ul") {
        closeList();
        listType = "ul";
        out.push("<ul>");
      }
      out.push(`<li><p>${escapeHtml(bullet[1])}</p></li>`);
      continue;
    }
    const num = line.match(/^\d+\.\s+(.+)$/);
    if (num) {
      if (listType !== "ol") {
        closeList();
        listType = "ol";
        out.push("<ol>");
      }
      out.push(`<li><p>${escapeHtml(num[1])}</p></li>`);
      continue;
    }
    closeList();
    out.push(`<p>${escapeHtml(line)}</p>`);
  }

  closeList();
  return out.join("");
}

function hasEditorContent(html) {
  const raw = String(html || "").trim();
  if (!raw) return false;
  if (/<(?:img|table)\b/i.test(raw)) return true;
  return raw.replace(/<[^>]+>/g, "").replace(/&nbsp;/gi, " ").trim().length > 0;
}

export default function BlogPostForm({ initialData = null }) {
  const router = useRouter();
  const isEditing = Boolean(initialData && initialData.id);

  const [form, setForm] = useState({
    title: initialData?.title || "",
    slug: initialData?.slug || "",
    excerpt: initialData?.excerpt || "",
    body: initialBodyToHtml(initialData?.body || ""),
    image: initialData?.image || "",
    heroBadge: initialData?.heroBadge || "",
    published: initialData?.published ?? true,
  });

  const [slugCustomized, setSlugCustomized] = useState(isEditing);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [activeEditor, setActiveEditor] = useState(null);
  const [sourceMode, setSourceMode] = useState(false);

  function handleTitleChange(e) {
    const newTitle = e.target.value;
    setForm((prev) => ({
      ...prev,
      title: newTitle,
      slug: !slugCustomized ? slugify(newTitle) : prev.slug,
    }));
  }

  function handleSlugChange(e) {
    setSlugCustomized(true);
    setForm((prev) => ({ ...prev, slug: slugify(e.target.value) }));
  }

  function regenerateSlug() {
    setForm((prev) => ({ ...prev, slug: slugify(prev.title) }));
    setSlugCustomized(false);
  }

  async function handleSave(e) {
    if (e) e.preventDefault();
    setFormError("");

    const title = form.title.trim();
    const slug = slugify(form.slug.trim() || title);
    const excerpt = form.excerpt.trim();
    const body = form.body.trim();

    if (title.length < 2) {
      setFormError("Title is required (minimum 2 characters).");
      return;
    }
    if (!slug) {
      setFormError("A valid slug is required.");
      return;
    }
    if (!excerpt) {
      setFormError("Excerpt / summary is required.");
      return;
    }
    if (!hasEditorContent(body)) {
      setFormError("Body content is required.");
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
          title,
          slug,
          excerpt,
          body,
          image: form.image || null,
          heroBadge: form.heroBadge.trim(),
          published: Boolean(form.published),
          type: "BLOG",
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || "Failed to save blog post. Please check details.";
        setFormError(msg);
        toast(msg, "error");
        return;
      }

      toast(isEditing ? "Blog post updated!" : "Blog post added!", "success");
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

  return (
    <div style={{ width: "100%", paddingBottom: 60 }}>
      {/* Top Action Bar */}
      <div
        className="adt-header-card"
        style={{
          position: "relative",
          zIndex: 20,
          marginBottom: 16,
          padding: "12px 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 8,
          boxShadow: "0 2px 8px rgba(0,0,0,0.04)",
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
            <h2
              style={{
                margin: 0,
                fontSize: 15,
                fontWeight: 700,
                color: "#0f172a",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                lineHeight: 1.3,
              }}
              title={form.title || "Blog Post"}
            >
              {isEditing ? `Edit Blog: ${form.title || "Blog Post"}` : "Add New Blog Post"}
            </h2>
            <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>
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
            </div>
          </div>
        </div>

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

          {isEditing && form.slug && form.published && (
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
              boxShadow: "0 1px 2px rgba(13, 148, 136, 0.2)",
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

      <form onSubmit={handleSave} style={{ display: "grid", gap: 20 }}>
        {/* Section 1: Blog Details & Featured Image */}
        <div
          className="adt-content-card"
          style={{ padding: 24, borderRadius: 10 }}
        >
          <div className="oeh-blog-meta-grid">
            {/* Left Column: Title, Slug, Hero Badge, Excerpt */}
            <div style={{ display: "grid", gap: 16 }}>
              <div className="adt-field">
                <label>Title *</label>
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

              <div className="oeh-blog-slug-grid">
                <div className="adt-field">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <label>Slug (URL) *</label>
                    {form.title && (
                      <button
                        type="button"
                        onClick={regenerateSlug}
                        style={{
                          background: "none",
                          border: "none",
                          color: "#0d9488",
                          cursor: "pointer",
                          fontSize: 11,
                          fontWeight: 600,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: 0,
                          marginBottom: 4,
                        }}
                        title="Sync slug with current title"
                      >
                        <RefreshCw size={11} /> Auto from title
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    required
                    placeholder="e.g. post-url-slug"
                    value={form.slug}
                    onChange={handleSlugChange}
                  />
                </div>

                <div className="adt-field">
                  <label>Hero Badge Pill Text (Optional)</label>
                  <input
                    type="text"
                    maxLength={255}
                    placeholder="e.g. Eye Care Tips"
                    value={form.heroBadge}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, heroBadge: e.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="adt-field">
                <label>Excerpt / Summary *</label>
                <textarea
                  rows={3}
                  required
                  placeholder="Short brief or summary for blog cards and meta description..."
                  value={form.excerpt}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, excerpt: e.target.value }))
                  }
                />
              </div>
            </div>

            {/* Right Column: Featured Image & Visibility */}
            <div style={{ display: "grid", gap: 16 }}>
              <ImageUpload
                label="Featured Image (Optional)"
                currentUrl={form.image}
                onUpload={(url) => setForm((prev) => ({ ...prev, image: url }))}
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
                      ? "Published (Visible publicly on /blog)"
                      : "Draft (Hidden from public website)"}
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

        {/* Section 2: Full-Width Body Content with Sticky Vertical Toolbox */}
        <div
          className="adt-content-card"
          style={{
            padding: 24,
            borderRadius: 10,
            overflow: "visible",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 14,
              paddingBottom: 12,
              borderBottom: "1px solid #e2e8f0",
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <FileText size={17} color="#0d9488" />
              <div>
                <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: "#0f172a" }}>
                  Body Content *
                </h3>
                <p style={{ margin: "2px 0 0 0", fontSize: 12, color: "#64748b" }}>
                  Use headings (H2–H6) to automatically build the article Table of Contents.
                </p>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column" }}>
            <RichHtmlEditor
              value={form.body}
              onChange={(html) => setForm((prev) => ({ ...prev, body: html }))}
              placeholder="Write your blog article here... Use headings, bullet lists, tables, images, and links."
              minHeight={460}
              hideToolbar={true}
              sourceMode={sourceMode}
              onSourceModeChange={setSourceMode}
              onEditorFocus={(ed) => setActiveEditor(ed)}
              onEditorReady={(ed) => setActiveEditor((prev) => prev || ed)}
            />

            {/* Horizontal Toolbox below Body Content (stays fixed at bottom while page body scrolls) */}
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

          {/* Bottom Actions */}
          <div
            className="adt-form-actions"
            style={{
              marginTop: 24,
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
            <button
              type="submit"
              className="adt-btn-save"
              disabled={saving}
              style={{
                background: "#0d9488",
                padding: "9px 22px",
                fontWeight: 600,
              }}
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
          </div>
        </div>
      </form>

      <style jsx>{`
        .oeh-blog-meta-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.7fr) minmax(260px, 1fr);
          gap: 24px;
          align-items: start;
        }
        .oeh-blog-slug-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 14px;
        }
        @media (max-width: 900px) {
          .oeh-blog-meta-grid,
          .oeh-blog-slug-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </div>
  );
}
