"use client";
import { useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Plus, X, Loader2, RefreshCw, Eye, Download, UploadCloud, Edit2, Trash2, Copy, Check } from "lucide-react";
import DataTable from "./DataTable";
import ConfirmModal from "./ConfirmModal";
import ImageUpload from "./ImageUpload";
import { toast } from "./Toast";
import { normalizeCanonicalUrl } from "@/lib/siteUrl";
import "../admin.css";
import "./datatable.css";

const BlogImportModal = dynamic(() => import("../blog/components/BlogImportModal"), {
  ssr: false,
});

const EMPTY_FORM = {
  title: "",
  slug: "",
  excerpt: "",
  body: "",
  image: "",
  heroBadge: "",
  published: true,
};

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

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

export default function PostManager({ type, rows = [], serverPagination }) {
  const router = useRouter();
  const isNews = type === "NEWS";
  const singularLabel = isNews ? "News" : "Blog Post";
  const pluralLabel = isNews ? "News & Events" : "Blog Posts";

  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState(null); // null = add mode
  const [form, setForm] = useState(EMPTY_FORM);
  const [slugCustomized, setSlugCustomized] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [formError, setFormError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [togglingId, setTogglingId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  async function handleCopyBlogUrl(row) {
    const cleanSlug = String(row.slug || "").trim().replace(/^\/+/, "");
    const liveUrl = normalizeCanonicalUrl(`/blog/${cleanSlug}`);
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
      setCopiedId(row.id);
      toast(`Copied: ${liveUrl}`, "success");
      setTimeout(() => {
        setCopiedId((prev) => (prev === row.id ? null : prev));
      }, 1600);
    } else {
      toast("Could not copy URL.", "error");
    }
  }

  async function handleQuickToggleStatus(row) {
    if (isNews || togglingId === row.id) return;
    const nextPublished = !row.published;
    setTogglingId(row.id);
    try {
      const res = await fetch(`/api/admin/posts/${row.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ published: nextPublished }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(data.error || "Failed to update status.", "error");
      } else {
        toast(
          nextPublished
            ? "Blog published & updated in sitemap!"
            : "Blog moved to Draft & removed from sitemap.",
          "success"
        );
        router.refresh();
      }
    } catch {
      toast("Network error updating status.", "error");
    } finally {
      setTogglingId(null);
    }
  }

  // ── Open Add Modal ──────────────────────────────────────────────
  function openAdd() {
    if (!isNews) {
      router.push("/admin/blog/new");
      return;
    }
    setEditTarget(null);
    setForm(EMPTY_FORM);
    setEditLoading(false);
    setLoadError("");
    setSlugCustomized(false);
    setFormError("");
    setModalOpen(true);
  }

  // ── Open Edit Modal / Page ──────────────────────────────────────
  async function openEdit(row) {
    if (!isNews) {
      router.push(`/admin/blog/${row.id}/edit`);
      return;
    }
    setEditTarget(row);
    setForm({
      title: row.title || "",
      slug: row.slug || "",
      excerpt: "",
      body: "",
      image: row.image || "",
      heroBadge: row.heroBadge || "",
      published: row.published ?? true,
    });
    setSlugCustomized(true); // Don't auto-overwrite existing slug when editing title
    setLoadError("");
    setFormError("");
    setModalOpen(true);
    setEditLoading(true);

    try {
      const res = await fetch(`/api/admin/posts/${row.id}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to load post.");

      setForm({
        title: data.title || "",
        slug: data.slug || "",
        excerpt: data.excerpt || "",
        body: data.body || "",
        image: data.image || "",
        heroBadge: data.heroBadge || "",
        published: data.published ?? true,
      });
    } catch (error) {
      const msg = error.message || "Failed to load post.";
      setLoadError(msg);
      setFormError(msg);
    } finally {
      setEditLoading(false);
    }
  }

  // ── Handle Title Change (Auto-generate slug if not customized) ──
  function handleTitleChange(e) {
    const newTitle = e.target.value;
    setForm((prev) => ({
      ...prev,
      title: newTitle,
      slug: !slugCustomized ? slugify(newTitle) : prev.slug,
    }));
  }

  // ── Handle Slug Manual Change ───────────────────────────────────
  function handleSlugChange(e) {
    setSlugCustomized(true);
    setForm((prev) => ({ ...prev, slug: slugify(e.target.value) }));
  }

  // ── Regenerate Slug from Title ──────────────────────────────────
  function regenerateSlug() {
    const newSlug = slugify(form.title);
    setForm((prev) => ({ ...prev, slug: newSlug }));
    setSlugCustomized(false);
  }

  // ── Save (Add / Edit) ───────────────────────────────────────────
  async function handleSave(e) {
    e.preventDefault();
    if (editLoading || (editTarget && loadError)) return;
    setSaving(true);
    setFormError("");

    const isEditing = Boolean(editTarget);
    const url = isEditing ? `/api/admin/posts/${editTarget.id}` : "/api/admin/posts";
    const method = isEditing ? "PUT" : "POST";

    const payload = {
      title: form.title.trim(),
      slug: form.slug.trim(),
      excerpt: form.excerpt.trim(),
      body: form.body.trim(),
      image: form.image || null,
      heroBadge: form.heroBadge.trim(),
      published: Boolean(form.published),
      type,
    };

    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setFormError(data.error || "Failed to save post. Please check details.");
      } else {
        setModalOpen(false);
        toast(isEditing ? `${singularLabel} updated!` : `${singularLabel} added!`, "success");
        router.refresh();
      }
    } catch {
      setFormError("Network error. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  // ── Delete Post ─────────────────────────────────────────────────
  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);

    try {
      const res = await fetch(`/api/admin/posts/${deleteTarget.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast(data.error || "Delete failed.", "error");
      } else {
        toast(`${singularLabel} deleted.`, "success");
        router.refresh();
      }
    } catch {
      toast("Network error.", "error");
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  }

  // ── Table Columns ───────────────────────────────────────────────
  const columns = [
    {
      key: "title",
      label: "Title",
      render: (r) => (
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {r.image ? (
            <img
              src={r.image}
              alt=""
              className="adt-thumb"
              style={{ width: 44, height: 34, flexShrink: 0 }}
            />
          ) : (
            <div
              className="adt-thumb-placeholder"
              style={{ width: 44, height: 34, flexShrink: 0 }}
            >
              No img
            </div>
          )}
          <span style={{ fontWeight: 500, color: "#111827" }}>{r.title}</span>
        </div>
      ),
    },
    {
      key: "slug",
      label: "Slug",
      render: (r) => (
        <code style={{ fontSize: 12, color: "#4b5563", background: "#f3f4f6", padding: "2px 6px", borderRadius: 4 }}>
          {r.slug}
        </code>
      ),
    },
    {
      key: "published",
      label: "Status",
      render: (r) =>
        isNews ? (
          <span className={`adt-badge ${r.published ? "adt-badge-active" : "adt-badge-inactive"}`}>
            {r.published ? "Published" : "Draft"}
          </span>
        ) : (
          <button
            type="button"
            onClick={() => handleQuickToggleStatus(r)}
            disabled={togglingId === r.id}
            title={r.published ? "Click to switch to Draft" : "Click to Publish & sync Sitemap"}
            className={`adt-badge ${r.published ? "adt-badge-active" : "adt-badge-inactive"}`}
            style={{
              border: "none",
              cursor: togglingId === r.id ? "wait" : "pointer",
              opacity: togglingId === r.id ? 0.6 : 1,
            }}
          >
            {r.published ? "Published" : "Draft"}
          </button>
        ),
    },
    {
      key: "createdAt",
      label: "Date",
      render: (r) => <span style={{ color: "#6b7280", fontSize: 13 }}>{formatDate(r.createdAt)}</span>,
    },
  ];

  return (
    <>
      {/* ── Header Card ── */}
      <div className="adt-header-card" style={{ flexWrap: "wrap", gap: 10 }}>
        <h2 className="adt-header-title">Manage {pluralLabel}</h2>
        {isNews ? (
          <button className="adt-btn-save" onClick={openAdd}>
            <Plus size={15} /> Add {singularLabel}
          </button>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <a
              href="/api/admin/posts/download-template"
              download="blog-template.docx"
              title="Download Blog Word Template (.docx)"
              style={{
                padding: "8px 14px",
                background: "#ffffff",
                border: "1px solid #cbd5e1",
                color: "#475569",
                borderRadius: 4,
                fontSize: 13,
                fontWeight: 500,
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <Download size={14} /> Download Template
            </a>

            <button
              type="button"
              onClick={() => setImportOpen(true)}
              title="Import Blog from .docx, .txt, or content.jsx"
              style={{
                padding: "8px 14px",
                background: "#ffffff",
                border: "1px solid #bae6fd",
                color: "#0284c7",
                borderRadius: 4,
                fontSize: 13,
                fontWeight: 500,
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                cursor: "pointer",
              }}
            >
              <UploadCloud size={14} /> Import Blog
            </button>

            <Link href="/admin/blog/new" prefetch={false} className="adt-btn-save">
              <Plus size={15} /> Add {singularLabel}
            </Link>
          </div>
        )}
      </div>

      {/* ── Table Card ── */}
      <div className="adt-content-card">
        <DataTable
          columns={columns}
          rows={rows}
          searchKeys={["title", "slug", "excerpt"]}
          serverPagination={serverPagination}
          onEdit={isNews ? openEdit : undefined}
          onDelete={isNews ? (row) => setDeleteTarget(row) : undefined}
          renderRowActions={
            !isNews
              ? (row) => (
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
                    <a
                      href={`/blog/${row.slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={row.published ? "View live blog post" : "Preview draft"}
                      aria-label="Preview blog post"
                      className="adt-action-btn adt-action-view"
                    >
                      <Eye size={15} color="#2563eb" strokeWidth={2} />
                    </a>
                    <Link
                      href={`/admin/blog/${row.id}/edit`}
                      prefetch={false}
                      title="Edit blog post"
                      aria-label="Edit blog post"
                      className="adt-action-btn adt-action-edit"
                    >
                      <Edit2 size={14} color="#b45309" strokeWidth={2} />
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleCopyBlogUrl(row)}
                      title={copiedId === row.id ? "Copied!" : "Copy blog URL"}
                      aria-label="Copy blog URL"
                      className={`adt-action-btn adt-action-copy ${copiedId === row.id ? "is-copied" : ""}`}
                    >
                      {copiedId === row.id ? (
                        <Check size={15} color="#15803d" strokeWidth={2.4} />
                      ) : (
                        <Copy size={14} color="#0f766e" strokeWidth={2} />
                      )}
                      {copiedId === row.id && <span className="adt-copied-badge">Copied!</span>}
                    </button>
                    <button
                      type="button"
                      title="Delete blog post"
                      aria-label="Delete blog post"
                      onClick={() => setDeleteTarget(row)}
                      className="adt-action-btn adt-action-delete"
                    >
                      <Trash2 size={15} color="#dc2626" strokeWidth={2} />
                    </button>
                  </div>
                )
              : undefined
          }
        />
      </div>

      {!isNews && importOpen && (
        <BlogImportModal isOpen={importOpen} onClose={() => setImportOpen(false)} />
      )}

      {/* ── Add / Edit Modal ── */}
      {modalOpen && (
        <div className="adt-modal-overlay" onClick={() => !saving && setModalOpen(false)}>
          <div
            className="adt-form-modal adt-form-modal-large"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="adt-form-modal-header">
              <h3>{editTarget ? `Edit ${singularLabel}` : `Add New ${singularLabel}`}</h3>
              <button
                className="adt-form-modal-close"
                onClick={() => !saving && setModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSave}>
              {formError && <div className="adt-form-error">{formError}</div>}
              {editLoading && <div className="adt-form-info">Loading post content…</div>}
              <fieldset
                disabled={editLoading}
                style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
              >

              {/* Featured Image */}
              <div style={{ marginBottom: 16 }}>
                <ImageUpload
                  label="Featured Image (Optional)"
                  currentUrl={form.image}
                  onUpload={(url) => setForm((prev) => ({ ...prev, image: url }))}
                />
              </div>

              {/* Title */}
              <div className="adt-field" style={{ marginBottom: 16 }}>
                <label>Title *</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  placeholder={`Enter ${singularLabel.toLowerCase()} title`}
                  value={form.title}
                  onChange={handleTitleChange}
                />
              </div>

              {/* Slug with Regenerate button */}
              <div className="adt-field" style={{ marginBottom: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <label>Slug (URL) *</label>
                  {form.title && (
                    <button
                      type="button"
                      onClick={regenerateSlug}
                      style={{
                        background: "none",
                        border: "none",
                        color: "#4482ff",
                        cursor: "pointer",
                        fontSize: 11,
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

              {/* Excerpt */}
              <div className="adt-field" style={{ marginBottom: 16 }}>
                <label>Excerpt / Summary *</label>
                <textarea
                  rows={3}
                  required
                  placeholder="Short brief or summary for preview cards..."
                  value={form.excerpt}
                  onChange={(e) => setForm((prev) => ({ ...prev, excerpt: e.target.value }))}
                />
              </div>

              <div className="adt-field" style={{ marginBottom: 16 }}>
                <label>Hero Badge Pill Text (Optional)</label>
                <input
                  type="text"
                  maxLength={255}
                  placeholder="e.g. Eye Care Tips"
                  value={form.heroBadge}
                  onChange={(e) => setForm((prev) => ({ ...prev, heroBadge: e.target.value }))}
                />
              </div>

              {/* Body */}
              <div className="adt-field" style={{ marginBottom: 16 }}>
                <label>Body Content *</label>
                <textarea
                  rows={8}
                  required
                  placeholder={"Full post content.\nUse ## Heading for a main heading and ### Subheading for a subheading.\nOr enter **Heading** on its own line. Use - item or 1. item for lists."}
                  value={form.body}
                  onChange={(e) => setForm((prev) => ({ ...prev, body: e.target.value }))}
                />
              </div>

              {/* Published Toggle */}
              <div className="adt-toggle-wrap" style={{ padding: "8px 0 16px 0" }}>
                <label className="adt-toggle">
                  <input
                    type="checkbox"
                    checked={form.published}
                    onChange={(e) => setForm((prev) => ({ ...prev, published: e.target.checked }))}
                  />
                  <span className="adt-toggle-slider"></span>
                </label>
                <span>{form.published ? "Published (Visible publicly)" : "Draft (Hidden publicly)"}</span>
              </div>

              {/* Actions */}
              <div className="adt-form-actions">
                <button type="submit" className="adt-btn-save" disabled={saving || editLoading}>
                  {saving ? (
                    <>
                      <Loader2 size={14} className="adt-spin" /> Saving…
                    </>
                  ) : (
                    `Save ${singularLabel}`
                  )}
                </button>
                <button
                  type="button"
                  className="adt-btn-cancel-form"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </button>
              </div>
              </fieldset>
            </form>
          </div>
        </div>
      )}

      {/* ── Delete Confirm Modal ── */}
      {deleteTarget && (
        <ConfirmModal
          message={`Delete "${deleteTarget.title}"? This cannot be undone.`}
          onConfirm={handleDelete}
          onCancel={() => !deleting && setDeleteTarget(null)}
        />
      )}
    </>
  );
}
