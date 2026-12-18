"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  UploadCloud,
  FileText,
  AlertTriangle,
  AlertCircle,
  Loader2,
  X,
  Download,
  Send,
  Save,
  Edit2,
} from "lucide-react";
import { parseBlogDocumentText, slugifyBlog } from "@/lib/blogContent";
import { toast } from "../../components/Toast";

export default function BlogImportModal({ isOpen, onClose }) {
  const router = useRouter();
  const fileInputRef = useRef(null);

  const [inputMode, setInputMode] = useState("upload"); // "upload" | "paste"
  const [selectedFile, setSelectedFile] = useState(null);
  const [pastedText, setPastedText] = useState("");
  const [processing, setProcessing] = useState(false);
  const [savingAction, setSavingAction] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [parsedData, setParsedData] = useState(null);
  const [slugConflict, setSlugConflict] = useState(null);

  if (!isOpen) return null;

  function handleFileSelect(file) {
    if (!file) return;
    const ext = file.name.toLowerCase().split(".").pop();
    if (!["docx", "txt", "json", "jsx", "js", "md"].includes(ext)) {
      setErrorMsg(`Unsupported format .${ext}. Upload .docx, .txt, .json, or .jsx.`);
      return;
    }
    setSelectedFile(file);
    setErrorMsg("");
  }

  async function handleProcessUpload() {
    if (!selectedFile) {
      setErrorMsg("Please select a file to import.");
      return;
    }
    setProcessing(true);
    setErrorMsg("");

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch("/api/admin/posts/import-document", {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || "Failed to parse blog document.");
        return;
      }

      setParsedData(data.parsedData);
      setSlugConflict(data.slugConflict || null);
    } catch (err) {
      setErrorMsg("Network error: " + (err?.message || "Failed"));
    } finally {
      setProcessing(false);
    }
  }

  async function handleProcessPaste() {
    if (!pastedText.trim()) {
      setErrorMsg("Please paste blog template text or content.jsx code.");
      return;
    }
    setProcessing(true);
    setErrorMsg("");
    try {
      const parsed = parseBlogDocumentText(pastedText);
      if (!parsed) {
        setErrorMsg("Could not parse blog fields. Check format and try again.");
        return;
      }
      setParsedData(parsed);

      if (parsed.slug) {
        const res = await fetch(`/api/admin/posts/check-slug?slug=${encodeURIComponent(parsed.slug)}`);
        const check = await res.json().catch(() => ({}));
        if (check.exists) {
          setSlugConflict({
            exists: true,
            existingSlug: check.slug,
            existingTitle: check.existingTitle,
          });
        } else {
          setSlugConflict(null);
        }
      }
    } finally {
      setProcessing(false);
    }
  }

  function handleAutoFixSlug() {
    if (!parsedData) return;
    const nextSlug = `${parsedData.slug || slugifyBlog(parsedData.title)}-${Date.now().toString().slice(-4)}`;
    setParsedData((prev) => ({
      ...prev,
      slug: nextSlug,
      metaTags: {
        ...prev.metaTags,
        alternates: { canonical: `https://www.oracleeyehospital.com/blog/${nextSlug}` },
        openGraph: {
          ...prev.metaTags?.openGraph,
          url: `https://www.oracleeyehospital.com/blog/${nextSlug}`,
        },
      },
    }));
    setSlugConflict(null);
  }

  async function handleCommit(published, { redirectToEdit = false } = {}) {
    if (!parsedData) return;
    if (!parsedData.title?.trim() || !parsedData.slug?.trim()) {
      setErrorMsg("Title and Slug are required.");
      return;
    }

    setSavingAction(redirectToEdit ? "edit" : published ? "publish" : "draft");
    setErrorMsg("");

    try {
      const res = await fetch("/api/admin/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "BLOG",
          title: parsedData.title,
          slug: parsedData.slug,
          subtitle: parsedData.subtitle,
          category: parsedData.category,
          heroBadge: parsedData.heroBadge || parsedData.category,
          author: parsedData.author,
          date: parsedData.date,
          readTime: parsedData.readTime,
          image: parsedData.image || null,
          excerpt: parsedData.content || parsedData.subtitle || parsedData.fullContent?.introduction || parsedData.title,
          content: parsedData.content,
          tags: parsedData.tags,
          fullContent: parsedData.fullContent,
          faqs: parsedData.faqs,
          metaTags: parsedData.metaTags,
          published,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to save imported blog.");
        return;
      }

      toast(
        redirectToEdit
          ? "Draft saved — opening blog editor."
          : published
          ? "Blog published & added to sitemap!"
          : "Blog saved as draft.",
        "success"
      );

      onClose();
      if (redirectToEdit && data.id) {
        try {
          localStorage.removeItem(`blog_post_edit_draft_${data.id}`);
        } catch {}
        router.push(`/admin/blog/${data.id}/edit`);
      } else {
        router.refresh();
      }
    } catch {
      setErrorMsg("Network error saving blog post.");
    } finally {
      setSavingAction("");
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(15, 23, 42, 0.75)",
        backdropFilter: "blur(6px)",
        zIndex: 9999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
    >
      <div
        style={{
          background: "#ffffff",
          borderRadius: 14,
          width: "100%",
          maxWidth: parsedData ? 860 : 680,
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 25px 50px -12px rgba(0,0,0,0.25)",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "16px 22px",
            background: "#0f172a",
            color: "#ffffff",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                background: "#0d9488",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <UploadCloud size={18} color="#ffffff" />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#ffffff" }}>
                Import Blog Document / content.jsx
              </h3>
              <p style={{ margin: 0, fontSize: 12, color: "#94a3b8" }}>
                Upload .docx, .txt, .json, or content.jsx to auto-fill the structured blog format
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", padding: 4 }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: "auto", padding: 22 }}>
          {errorMsg && (
            <div
              style={{
                padding: "10px 14px",
                background: "#fef2f2",
                border: "1px solid #fecaca",
                borderRadius: 8,
                color: "#991b1b",
                fontSize: 13,
                display: "flex",
                alignItems: "center",
                gap: 8,
                marginBottom: 16,
              }}
            >
              <AlertCircle size={17} />
              <span>{errorMsg}</span>
            </div>
          )}

          {!parsedData ? (
            <>
              <div style={{ display: "flex", gap: 10, marginBottom: 16 }}>
                <button
                  type="button"
                  onClick={() => {
                    setInputMode("upload");
                    setErrorMsg("");
                  }}
                  style={{
                    flex: 1,
                    padding: "10px 14px",
                    borderRadius: 8,
                    border: inputMode === "upload" ? "2px solid #0d9488" : "1px solid #e2e8f0",
                    background: inputMode === "upload" ? "#f0fdfa" : "#ffffff",
                    color: inputMode === "upload" ? "#0f766e" : "#475569",
                    fontWeight: 600,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    fontSize: 13.5,
                  }}
                >
                  <UploadCloud size={17} />
                  <span>Upload File (.docx / .txt / .jsx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInputMode("paste");
                    setErrorMsg("");
                  }}
                  style={{
                    flex: 1,
                    padding: "10px 14px",
                    borderRadius: 8,
                    border: inputMode === "paste" ? "2px solid #0d9488" : "1px solid #e2e8f0",
                    background: inputMode === "paste" ? "#f0fdfa" : "#ffffff",
                    color: inputMode === "paste" ? "#0f766e" : "#475569",
                    fontWeight: 600,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    fontSize: 13.5,
                  }}
                >
                  <FileText size={17} />
                  <span>Paste Template / content.jsx</span>
                </button>
              </div>

              {inputMode === "upload" ? (
                <div>
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (e.dataTransfer.files?.[0]) handleFileSelect(e.dataTransfer.files[0]);
                    }}
                    style={{
                      border: "2px dashed #cbd5e1",
                      borderRadius: 12,
                      padding: "36px 20px",
                      textAlign: "center",
                      background: "#f8fafc",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".docx,.txt,.json,.jsx,.js,.md"
                      onChange={(e) => e.target.files?.[0] && handleFileSelect(e.target.files[0])}
                      style={{ display: "none" }}
                    />
                    <UploadCloud size={32} color="#0284c7" style={{ marginBottom: 10 }} />
                    {selectedFile ? (
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 15, color: "#0f172a" }}>{selectedFile.name}</div>
                        <div style={{ fontSize: 12.5, color: "#64748b", marginTop: 4 }}>
                          {(selectedFile.size / 1024).toFixed(1)} KB &bull; Click to replace
                        </div>
                      </div>
                    ) : (
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 14.5, color: "#1e293b" }}>
                          Drag &amp; drop blog document here, or <span style={{ color: "#0d9488", textDecoration: "underline" }}>browse</span>
                        </div>
                        <div style={{ fontSize: 12, color: "#64748b", marginTop: 6 }}>
                          Supports .docx, .txt, .json, and .jsx (content.jsx format)
                        </div>
                      </div>
                    )}
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "10px 14px",
                      background: "#f1f5f9",
                      borderRadius: 8,
                      marginTop: 14,
                      fontSize: 12.5,
                    }}
                  >
                    <span style={{ color: "#475569" }}>Need the Word blog template?</span>
                    <a
                      href="/api/admin/posts/download-template"
                      download="blog-template.docx"
                      style={{
                        color: "#0d9488",
                        fontWeight: 600,
                        textDecoration: "none",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                      }}
                    >
                      <Download size={14} /> Download blog-template.docx
                    </a>
                  </div>
                </div>
              ) : (
                <div>
                  <textarea
                    rows={12}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    placeholder="Paste `export const content = { ... }` or structured template text (TITLE:, SUBTITLE:, ## Section, Q:/A:)..."
                    style={{
                      width: "100%",
                      padding: 12,
                      borderRadius: 8,
                      border: "1px solid #cbd5e1",
                      fontSize: 13,
                      fontFamily: "monospace",
                      lineHeight: 1.5,
                    }}
                  />
                </div>
              )}
            </>
          ) : (
            <div style={{ display: "grid", gap: 14 }}>
              {slugConflict?.exists && (
                <div
                  style={{
                    padding: 12,
                    background: "#fffbeb",
                    border: "1px solid #fde68a",
                    borderRadius: 8,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#92400e" }}>
                    <AlertTriangle size={17} />
                    <span>
                      Slug <code>/blog/{slugConflict.existingSlug}</code> already exists (&quot;{slugConflict.existingTitle}&quot;).
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAutoFixSlug}
                    style={{
                      padding: "5px 10px",
                      background: "#ffffff",
                      border: "1px solid #f59e0b",
                      borderRadius: 6,
                      fontSize: 12,
                      fontWeight: 600,
                      color: "#b45309",
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Auto-generate Unique Slug
                  </button>
                </div>
              )}

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                  gap: 10,
                  padding: 14,
                  background: "#f8fafc",
                  borderRadius: 8,
                  border: "1px solid #e2e8f0",
                }}
              >
                <div>
                  <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>TITLE</div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: "#0f172a" }}>{parsedData.title || "—"}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>SLUG</div>
                  <code style={{ fontSize: 12, color: "#0f766e" }}>/blog/{parsedData.slug}</code>
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>SECTIONS</div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: "#0d9488" }}>
                    {parsedData.fullContent?.sections?.length || 0} Sections
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>FAQS</div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: "#0d9488" }}>
                    {parsedData.faqs?.length || 0} FAQs
                  </div>
                </div>
              </div>

              <div className="adt-field">
                <label>Title</label>
                <input
                  type="text"
                  value={parsedData.title}
                  onChange={(e) => setParsedData((p) => ({ ...p, title: e.target.value }))}
                />
              </div>

              <div className="adt-field">
                <label>Slug</label>
                <input
                  type="text"
                  value={parsedData.slug}
                  onChange={(e) => {
                    const s = slugifyBlog(e.target.value);
                    setParsedData((p) => ({ ...p, slug: s }));
                    setSlugConflict(null);
                  }}
                />
              </div>

              <div className="adt-field">
                <label>Meta Title</label>
                <input
                  type="text"
                  value={parsedData.metaTags?.title || ""}
                  onChange={(e) =>
                    setParsedData((p) => ({
                      ...p,
                      metaTags: { ...p.metaTags, title: e.target.value },
                    }))
                  }
                />
              </div>

              <div className="adt-field">
                <label>Meta Description / Excerpt</label>
                <textarea
                  rows={2}
                  value={parsedData.metaTags?.description || parsedData.content || ""}
                  onChange={(e) =>
                    setParsedData((p) => ({
                      ...p,
                      content: e.target.value,
                      metaTags: { ...p.metaTags, description: e.target.value },
                    }))
                  }
                />
              </div>

              <div className="adt-field">
                <label>Keywords</label>
                <input
                  type="text"
                  value={parsedData.metaTags?.keywords || ""}
                  onChange={(e) =>
                    setParsedData((p) => ({
                      ...p,
                      metaTags: { ...p.metaTags, keywords: e.target.value },
                    }))
                  }
                />
              </div>

              <div className="adt-field">
                <label>Introduction</label>
                <textarea
                  rows={3}
                  value={parsedData.fullContent?.introduction || ""}
                  onChange={(e) =>
                    setParsedData((p) => ({
                      ...p,
                      fullContent: { ...p.fullContent, introduction: e.target.value },
                    }))
                  }
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: "14px 22px",
            borderTop: "1px solid #e2e8f0",
            background: "#f8fafc",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <button
            type="button"
            onClick={() => {
              if (parsedData) {
                setParsedData(null);
                setErrorMsg("");
              } else {
                onClose();
              }
            }}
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
            {parsedData ? "Back" : "Cancel"}
          </button>

          {!parsedData ? (
            <button
              type="button"
              disabled={processing}
              onClick={inputMode === "upload" ? handleProcessUpload : handleProcessPaste}
              style={{
                padding: "8px 18px",
                borderRadius: 6,
                border: "none",
                background: "#0d9488",
                color: "#ffffff",
                fontSize: 13,
                fontWeight: 600,
                cursor: processing ? "wait" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              {processing ? <Loader2 size={14} className="adt-spin" /> : null}
              <span>{processing ? "Parsing..." : "Parse & Review"}</span>
            </button>
          ) : (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={Boolean(savingAction)}
                onClick={() => handleCommit(false, { redirectToEdit: true })}
                style={{
                  padding: "8px 14px",
                  borderRadius: 6,
                  border: "1px solid #0284c7",
                  background: "#ffffff",
                  color: "#0284c7",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <Edit2 size={14} /> Edit Full Blog
              </button>
              <button
                type="button"
                disabled={Boolean(savingAction)}
                onClick={() => handleCommit(false)}
                style={{
                  padding: "8px 14px",
                  borderRadius: 6,
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#334155",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <Save size={14} /> Save Draft
              </button>
              <button
                type="button"
                disabled={Boolean(savingAction)}
                onClick={() => handleCommit(true)}
                style={{
                  padding: "8px 16px",
                  borderRadius: 6,
                  border: "none",
                  background: "#0d9488",
                  color: "#ffffff",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                {savingAction === "publish" ? <Loader2 size={14} className="adt-spin" /> : <Send size={14} />}
                <span>Publish Blog</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
