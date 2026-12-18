"use client";

import { useState, useEffect } from "react";
import { X, Monitor, Smartphone, Tablet } from "lucide-react";
import BlogDetailClient from "@/app/blog/BlogDetailClient";

export default function BlogPreviewModal({ isOpen, onClose, blogData }) {
  const [deviceMode, setDeviceMode] = useState("desktop");

  useEffect(() => {
    if (!isOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen]);

  if (!isOpen || !blogData) return null;

  const containerWidth =
    deviceMode === "mobile"
      ? "375px"
      : deviceMode === "tablet"
      ? "768px"
      : "100%";

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(15, 23, 42, 0.75)",
        backdropFilter: "blur(4px)",
        zIndex: 99999,
        display: "flex",
        flexDirection: "column",
        height: "100dvh",
        maxHeight: "100dvh",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 24px",
          background: "#0f172a",
          borderBottom: "1px solid #1e293b",
          color: "#ffffff",
          flexShrink: 0,
          zIndex: 10,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span
            style={{
              padding: "4px 10px",
              background: "#0d9488",
              color: "#ffffff",
              fontSize: 12,
              fontWeight: 700,
              borderRadius: 4,
              letterSpacing: "0.5px",
            }}
          >
            LIVE BLOG PREVIEW
          </span>
          <span style={{ fontSize: 14, color: "#94a3b8" }}>
            Target URL:{" "}
            <code style={{ color: "#38bdf8", background: "#1e293b", padding: "2px 6px", borderRadius: 4 }}>
              /blog/{blogData.slug || "blog-slug"}
            </code>
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6, background: "#1e293b", padding: 4, borderRadius: 6 }}>
          <button
            type="button"
            onClick={() => setDeviceMode("desktop")}
            style={{
              padding: "6px 12px",
              background: deviceMode === "desktop" ? "#0d9488" : "transparent",
              color: "#ffffff",
              border: "none",
              borderRadius: 4,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: 6,
              fontSize: 13,
            }}
          >
            <Monitor size={15} />
            <span>Desktop</span>
          </button>

          <button
            type="button"
            onClick={() => setDeviceMode("tablet")}
            style={{
              padding: "6px 12px",
              background: deviceMode === "tablet" ? "#0d9488" : "transparent",
              color: "#ffffff",
              border: "none",
              borderRadius: 4,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: 6,
              fontSize: 13,
            }}
          >
            <Tablet size={15} />
            <span>Tablet (768px)</span>
          </button>

          <button
            type="button"
            onClick={() => setDeviceMode("mobile")}
            style={{
              padding: "6px 12px",
              background: deviceMode === "mobile" ? "#0d9488" : "transparent",
              color: "#ffffff",
              border: "none",
              borderRadius: 4,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: 6,
              fontSize: 13,
            }}
          >
            <Smartphone size={15} />
            <span>Mobile (375px)</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          style={{
            background: "#334155",
            color: "#ffffff",
            border: "none",
            borderRadius: 6,
            padding: "8px 14px",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <X size={16} />
          <span>Exit Preview</span>
        </button>
      </div>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          height: "calc(100dvh - 57px)",
          overflowY: "auto",
          overflowX: "hidden",
          overscrollBehavior: "contain",
          WebkitOverflowScrolling: "touch",
          background: "#090d16",
          display: "flex",
          justifyContent: "center",
          alignItems: "flex-start",
          padding: deviceMode === "desktop" ? "16px 20px 48px" : "24px 16px 48px",
        }}
      >
        <div
          className={`seo-live-preview-root preview-mode-${deviceMode}`}
          style={{
            width: containerWidth,
            maxWidth: deviceMode === "desktop" ? "1240px" : "100%",
            minHeight: "100%",
            background: "#ffffff",
            boxShadow: deviceMode === "desktop" ? "0 10px 30px rgba(0, 0, 0, 0.35)" : "0 25px 50px -12px rgba(0, 0, 0, 0.7)",
            borderRadius: deviceMode === "desktop" ? 8 : 12,
            overflowX: "hidden",
            overflowY: "visible",
            transition: "width 0.3s ease",
            boxSizing: "border-box",
            margin: "0 auto",
          }}
        >
          <BlogDetailClient
            post={{
              id: blogData.id || "preview",
              slug: blogData.slug || "preview-blog",
              title: blogData.title || "Untitled Blog Post",
              subtitle: blogData.subtitle || "",
              excerpt: blogData.content || blogData.subtitle || "",
              image: blogData.image || "/Assets/img/services/Cataract-Service.png",
              heroBadge: blogData.heroBadge || blogData.category || "Eye Care",
              category: blogData.category || "Eye Care",
              author: blogData.author || "Dr. Girjesh Kain",
              publishedDate: blogData.date || "",
              readTime: blogData.readTime || "4 min read",
              tags: blogData.tags || [],
              fullContent: blogData.fullContent || null,
              faqs: blogData.faqs || [],
              type: "BLOG",
            }}
            blocks={[]}
            defaultDoctor={blogData.author || "Dr. Girjesh Kain"}
            relatedPosts={[]}
          />
        </div>
      </div>
    </div>
  );
}
