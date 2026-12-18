"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Calendar, Clock, Phone, Search, X } from "lucide-react";
import { SITE } from "@/lib/content";
import "../(seo_pages)/_components/seo-landing.css";
import "./blog.css";

function formatDisplayDate(isoStr) {
  if (!isoStr) return "";
  try {
    return new Date(isoStr).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

function estimateReadMinutes(text) {
  const plain = String(text || "").replace(/<[^>]+>/g, " ");
  const words = plain
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 180));
}

const SPECIALTY_TOPICS = [
  { label: "Cataract Surgery", href: "/cataract-surgery-in-moradabad" },
  { label: "Dry Eye Clinic", href: "/dry-eye-clinic-in-moradabad" },
  { label: "Eye Specialists", href: "/eye-doctor-in-moradabad" },
  { label: "Best Eye Hospital", href: "/best-eye-hospital-in-moradabad" },
];

export default function BlogListClient({ posts = [] }) {
  const [query, setQuery] = useState("");
  const helpline = SITE.helpline || "+91 8006803111";
  const cleanPhone = helpline.replace(/\s+/g, "");

  const filteredPosts = posts.filter((p) => {
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return (
      String(p.title || "").toLowerCase().includes(q) ||
      String(p.excerpt || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="seo-content-wrapper" style={{ backgroundColor: "#f8fafc" }}>
      {/* White Hero Banner: Title, Description & Image only */}
      <section className="seo-hero-section oeh-blog-hero">
        <div className="container">
          <div className="row align-items-center">
            <div className="col-lg-7 mb-0">
              <div className="d-block d-lg-none my-3">
                <div className="seo-hero-media">
                  <img
                    src="/Assets/img/services/Cataract-Service.png"
                    alt="Eye Care Blog at Oracle Eye Hospital"
                    style={{
                      width: "100%",
                      height: "200px",
                      objectFit: "cover",
                      objectPosition: "center",
                    }}
                  />
                </div>
              </div>

              <div className="oeh-blog-hero-copy">
                <h1 className="seo-hero-h1">Eye Care Blog</h1>
                <p className="seo-hero-intro mb-0">
                  Practical eye health tips, surgical insights, and clinical guidance from our specialists at Oracle Eye Hospital, Moradabad.
                </p>
              </div>
            </div>

            <div className="col-lg-5 d-none d-lg-block">
              <div className="seo-hero-media">
                <img
                  src="/Assets/img/services/Cataract-Service.png"
                  alt="Eye Care Blog at Oracle Eye Hospital"
                  style={{
                    width: "100%",
                    height: "240px",
                    objectFit: "cover",
                    objectPosition: "center",
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content Area */}
      <section className="seo-section py-5">
        <div className="container">
          {/* Toolbar: Section Title, Article Count, Search */}
          <div className="oeh-blog-toolbar">
            <div className="oeh-blog-toolbar-left">
              <h2 className="oeh-blog-toolbar-title">Latest Eye Care Articles</h2>
              <span className="oeh-blog-count-pill">
                {filteredPosts.length} {filteredPosts.length === 1 ? "Article" : "Articles"}
              </span>
            </div>

            {posts.length > 0 && (
              <div className="oeh-blog-search-wrap">
                <Search size={16} className="oeh-blog-search-icon" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search articles..."
                  aria-label="Search blog articles"
                  className="oeh-blog-search-input"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="oeh-blog-search-clear"
                    aria-label="Clear search"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Blog Cards Grid */}
          {posts.length === 0 ? (
            <div className="oeh-blog-empty">
              No blog posts yet. Add one from the admin panel to share eye care articles.
            </div>
          ) : filteredPosts.length === 0 ? (
            <div className="oeh-blog-empty">
              No articles matched &ldquo;{query}&rdquo;. Try another keyword or{" "}
              <button
                type="button"
                onClick={() => setQuery("")}
                style={{
                  background: "none",
                  border: "none",
                  color: "#137c8b",
                  fontWeight: 700,
                  cursor: "pointer",
                  textDecoration: "underline",
                  padding: 0,
                }}
              >
                show all articles
              </button>
              .
            </div>
          ) : (
            <div className="row g-3 g-lg-4">
              {filteredPosts.map((p) => {
                const readLabel = p.readTime || `${estimateReadMinutes(p.body || p.excerpt)} min read`;
                const displayDate = p.publishedDate || formatDisplayDate(p.createdAt);
                const categoryLabel = p.category || "Eye Care";
                return (
                  <div key={p.id} className="col-md-6 col-lg-3">
                    <Link href={`/blog/${p.slug}`} className="oeh-blog-grid-card">
                      <div className="oeh-blog-grid-media">
                        <img
                          src={p.image || "/Assets/img/services/Cataract-Service.png"}
                          alt={p.title}
                        />
                        <span className="oeh-blog-read-badge">
                          <Clock size={12} />
                          <span>{readLabel}</span>
                        </span>
                      </div>
                      <div className="oeh-blog-grid-body">
                        <div className="oeh-blog-grid-meta">
                          <span className="oeh-blog-grid-date">
                            <Calendar size={12} />
                            <span>{displayDate}</span>
                          </span>
                          <span className="oeh-blog-grid-tag">{categoryLabel}</span>
                        </div>
                        <h3 className="oeh-blog-grid-title">{p.title}</h3>
                        {(p.excerpt || p.subtitle) && (
                          <p className="oeh-blog-grid-excerpt">{p.excerpt || p.subtitle}</p>
                        )}
                        <div className="oeh-blog-grid-footer">
                          <span className="oeh-blog-grid-link">Read Full Article</span>
                          <span className="oeh-blog-grid-arrow">
                            <ArrowRight size={15} />
                          </span>
                        </div>
                      </div>
                    </Link>
                  </div>
                );
              })}
            </div>
          )}

          {/* Bottom Clinical Consultation & Topics Strip */}
          <div className="oeh-blog-cta-banner">
            <div className="oeh-blog-cta-copy">
              <h3>Have Questions About Your Vision or Eye Health?</h3>
              <p>
                Consult our experienced ophthalmologists at Oracle Eye Hospital, Moradabad for accurate diagnosis and personalized eye care.
              </p>
              <div className="oeh-blog-topic-pills">
                {SPECIALTY_TOPICS.map((topic) => (
                  <Link key={topic.href} href={topic.href} className="oeh-blog-topic-pill">
                    {topic.label}
                  </Link>
                ))}
              </div>
            </div>

            <div className="oeh-blog-cta-actions">
              <Link href="/appointment" className="oeh-blog-cta-primary">
                <Calendar size={16} />
                <span>Book Appointment</span>
              </Link>
              <a href={`tel:${cleanPhone}`} className="oeh-blog-cta-secondary">
                <Phone size={15} color="#e8a33d" />
                <span>{helpline}</span>
              </a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
