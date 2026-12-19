"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Calendar,
  ArrowRight,
  ListOrdered,
  ChevronDown,
} from "lucide-react";
import AppointmentForm from "@/components/AppointmentForm";
import { sanitizeHtml } from "@/lib/sanitizeHtml";
import "../(seo_pages)/_components/seo-landing.css";
import "./blog.css";

function slugifySectionHeading(text, fallback) {
  const s = String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return s || fallback;
}

export default function BlogDetailClient({
  post,
  blocks = [],
  defaultDoctor = "Dr Girjesh Kain",
  relatedPosts = [],
}) {
  const [openFaqIndex, setOpenFaqIndex] = useState(0);
  const [tocOpen, setTocOpen] = useState(true);

  const heroImage = post.image || "/Assets/img/services/Cataract-Service.png";
  const heroDescription = (post.subtitle || post.excerpt || "").trim();
  const heroBadgeText = post.heroBadge || post.category || "";
  const isNews = post.type === "NEWS";
  const viewAllHref = isNews ? "/news" : "/blog";
  const visibleRelatedPosts = relatedPosts.slice(0, 4);

  const structured =
    post.fullContent &&
    typeof post.fullContent === "object" &&
    (Boolean(post.fullContent.introduction) ||
      (Array.isArray(post.fullContent.sections) && post.fullContent.sections.length > 0))
      ? post.fullContent
      : null;

  const groupedSections = [];
  const faqItems = [];

  if (Array.isArray(post.faqs) && post.faqs.length > 0) {
    for (const f of post.faqs) {
      const q = String(f?.question || f?.q || "").trim();
      const a = String(f?.answer || f?.a || "").trim();
      if (q && a) faqItems.push({ q, a });
    }
  }

  if (structured) {
    if (structured.introduction && String(structured.introduction).trim()) {
      groupedSections.push({
        id: "article-introduction",
        heading: null,
        headingLevel: 2,
        contentBlocks: [
          {
            type: "html",
            html: sanitizeHtml(String(structured.introduction).trim()),
          },
        ],
      });
    }

    const usedIds = new Set(["article-introduction"]);
    const faqHeadingRegex = /^(?:Frequently Asked Questions(?:\s*\([^)]*\))?(?:\s+(?:About|on|for)\s+.+)?|Patient FAQs|General FAQs|FAQs?)$/i;

    (structured.sections || []).forEach((sec, sIdx) => {
      if (sec.heading && faqHeadingRegex.test(String(sec.heading).trim())) {
        if (faqItems.length === 0) {
          let pendingQ = "";
          for (const blk of sec.content || []) {
            if (blk.type === "paragraph" && blk.text) {
              const plain = String(blk.text).replace(/<[^>]+>/g, "").trim();
              const qMatch = plain.match(/^(?:\d+\.\s*)?(?:Q\d*|Question\s*\d*)\s*[:.-]\s*(.+)$/i);
              if (qMatch || (plain.endsWith("?") && plain.length < 260)) {
                pendingQ = (qMatch ? qMatch[1] : plain).trim();
              } else if (pendingQ) {
                const ans = String(blk.text).replace(/^(?:A\d*|Answer\s*\d*)\s*[:.-]\s*/i, "").trim();
                faqItems.push({ q: pendingQ, a: ans });
                pendingQ = "";
              }
            }
          }
        }
        return;
      }

      const baseId = slugifySectionHeading(sec.heading, `section-${sIdx + 1}`);
      let id = baseId;
      let suffix = 2;
      while (usedIds.has(id)) {
        id = `${baseId}-${suffix++}`;
      }
      usedIds.add(id);

      const contentBlocks = [];
      for (const blk of sec.content || []) {
        if (blk.type === "bullets" && Array.isArray(blk.items) && blk.items.length > 0) {
          contentBlocks.push({
            type: "ul_html",
            items: blk.items
              .map((item) => sanitizeHtml(String(item || "").trim()))
              .filter(Boolean),
          });
        } else if (blk.text && String(blk.text).trim()) {
          contentBlocks.push({
            type: "html",
            html: sanitizeHtml(String(blk.text).trim()),
          });
        }
      }

      if (sec.heading || contentBlocks.length > 0) {
        groupedSections.push({
          id,
          heading: sec.heading || null,
          headingLevel: 2,
          contentBlocks,
        });
      }
    });
  } else {
    // Legacy body blocks path
    let currentGroup = { id: "article-overview", heading: null, headingLevel: 2, contentBlocks: [] };

    for (const block of blocks) {
      if (block.type === "faq") {
        if (Array.isArray(block.faq)) {
          faqItems.push(...block.faq);
        }
        continue;
      }

      if (/^h[1-6]$/.test(block.type)) {
        if (currentGroup.heading || currentGroup.contentBlocks.length > 0) {
          groupedSections.push(currentGroup);
        }
        const headingLevel = Number(block.type.slice(1));
        currentGroup = {
          id: block.id || `section-${groupedSections.length + 1}`,
          heading: block.text,
          headingLevel: headingLevel,
          contentBlocks: [],
        };
        continue;
      }

      currentGroup.contentBlocks.push(block);
    }

    if (currentGroup.heading || currentGroup.contentBlocks.length > 0) {
      groupedSections.push(currentGroup);
    }
  }

  const tocItems = groupedSections
    .filter((sec) => sec.heading && String(sec.heading).trim())
    .map((sec) => ({ id: sec.id, heading: String(sec.heading).trim() }));

  const reviewedBy = structured?.reviewedBy;
  const hasReviewedBy =
    reviewedBy &&
    (reviewedBy.hospital || reviewedBy.department || reviewedBy.phone || reviewedBy.address);

  return (
    <div className="seo-content-wrapper" style={{ backgroundColor: "#f8fafc" }}>
      {/* ============================================================ */}
      {/* 1. HERO BANNER (White bg, Title, Description & Image only)   */}
      {/* ============================================================ */}
      <section className="seo-hero-section oeh-blog-hero">
        <div className="container">
          <div className="row align-items-center">
            <div className="col-lg-7 mb-0">
              {/* Mobile Hero Image */}
              <div className="d-block d-lg-none my-3">
                <div className="seo-hero-media">
                  <img
                    src={heroImage}
                    alt={post.title}
                    style={{
                      width: "100%",
                      height: "auto",
                      maxHeight: "320px",
                      objectFit: "contain",
                      objectPosition: "center",
                    }}
                  />
                </div>
              </div>

              <div className="oeh-blog-hero-copy">
                {heroBadgeText && (
                  <span className="seo-badge-pill oeh-blog-hero-badge">{heroBadgeText}</span>
                )}
                <h1 className="seo-hero-h1">{post.title}</h1>

                {heroDescription && (
                  <p className="seo-hero-intro mb-0">{heroDescription}</p>
                )}
              </div>
            </div>

            {/* Desktop Hero Image */}
            <div className="col-lg-5 d-none d-lg-block">
              <div className="seo-hero-media">
                <img
                  src={heroImage}
                  alt={post.title}
                  style={{
                    width: "100%",
                    height: "auto",
                    maxHeight: "360px",
                    objectFit: "contain",
                    objectPosition: "center",
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/* 2. TWO-COLUMN MAIN CONTENT WITH STICKY SIDEBAR               */}
      {/* ============================================================ */}
      <section className="seo-section py-5">
        <div className="container">
          <div className="row g-4 g-lg-5 seo-content-row">
            {/* Left Column: Article Content */}
            <div className="col-lg-8">
              <article className="seo-article-container">
                {groupedSections.map((sec, idx) => {
                  const HeadingTag = `h${sec.headingLevel || 2}`;
                  const headingClass = `seo-article-h${sec.headingLevel || 2}`;
                  const headerOnly = sec.contentBlocks.length === 0;

                  return (
                    <div
                      key={sec.id || idx}
                      className={`seo-article-block ${headerOnly ? "seo-block-header-only" : ""}`}
                      id={sec.id}
                    >
                      {sec.heading && (
                        <HeadingTag className={headingClass}>{sec.heading}</HeadingTag>
                      )}

                      {sec.contentBlocks.map((blk, bIdx) => {
                        if (blk.type === "html" && blk.html) {
                          return (
                            <div
                              key={bIdx}
                              className="seo-article-p oeh-blog-rich-html"
                              dangerouslySetInnerHTML={{ __html: blk.html }}
                            />
                          );
                        }

                        if (blk.type === "p") {
                          return (
                            <p key={bIdx} className="seo-article-p">
                              {blk.text}
                            </p>
                          );
                        }

                        if (blk.type === "ul_html" && Array.isArray(blk.items)) {
                          return (
                            <ul key={bIdx} className="seo-article-list">
                              {blk.items.map((itemHtml, itemIdx) => (
                                <li
                                  key={itemIdx}
                                  dangerouslySetInnerHTML={{ __html: itemHtml }}
                                />
                              ))}
                            </ul>
                          );
                        }

                        if (blk.type === "ul" && Array.isArray(blk.items)) {
                          return (
                            <ul key={bIdx} className="seo-article-list">
                              {blk.items.map((item, itemIdx) => (
                                <li key={itemIdx}>{item}</li>
                              ))}
                            </ul>
                          );
                        }

                        if (blk.type === "ol" && Array.isArray(blk.items)) {
                          return (
                            <div
                              key={bIdx}
                              style={{ display: "grid", gap: 12, marginTop: 14, marginBottom: 18 }}
                            >
                              {blk.items.map((step, stepIdx) => (
                                <div
                                  key={stepIdx}
                                  style={{
                                    display: "flex",
                                    alignItems: "flex-start",
                                    gap: 12,
                                    background: "#ffffff",
                                    padding: 14,
                                    borderRadius: 8,
                                    border: "1px solid #e2e8f0",
                                  }}
                                >
                                  <div
                                    style={{
                                      width: 28,
                                      height: 28,
                                      borderRadius: "50%",
                                      background: "#e8a33d",
                                      color: "#ffffff",
                                      fontWeight: 700,
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      fontSize: 13,
                                      flexShrink: 0,
                                    }}
                                  >
                                    {stepIdx + 1}
                                  </div>
                                  <div style={{ fontSize: 14.5, lineHeight: 1.65, color: "#334155" }}>
                                    {step}
                                  </div>
                                </div>
                              ))}
                            </div>
                          );
                        }

                        return null;
                      })}
                    </div>
                  );
                })}

                {hasReviewedBy && (
                  <div className="seo-article-callout" style={{ marginTop: 22 }}>
                    <h4>
                      Medically Reviewed By{" "}
                      {reviewedBy.department ? `${reviewedBy.department}, ` : ""}
                      {reviewedBy.hospital || "Oracle Eye Hospital"}
                    </h4>
                    <p style={{ margin: 0 }}>
                      {reviewedBy.address && (
                        <>
                          {reviewedBy.address}
                          <br />
                        </>
                      )}
                      {reviewedBy.phone && (
                        <>
                          <strong>Helpline:</strong>{" "}
                          <a href={`tel:${reviewedBy.phone.replace(/\s+/g, "")}`}>
                            {reviewedBy.phone}
                          </a>
                          {reviewedBy.website ? " • " : ""}
                        </>
                      )}
                      {reviewedBy.website && (
                        <a
                          href={reviewedBy.website}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {reviewedBy.website}
                        </a>
                      )}
                    </p>
                  </div>
                )}
              </article>
            </div>

            {/* Right Column: Sticky Sidebar (Book an Appointment + TOC) */}
            <div className="col-lg-4 seo-sidebar-col">
              <aside className="seo-sticky-appointment-card" id="sidebar-appointment">
                <div className="seo-sidebar-box seo-sidebar-form-box" style={{ marginBottom: "14px" }}>
                  <h4>
                    <Calendar size={18} color="#e8a33d" />
                    <span>Book an Appointment</span>
                  </h4>
                  <AppointmentForm
                    initialService={post.title}
                    initialDoctor={defaultDoctor}
                  />
                </div>

                {tocItems.length > 0 && (
                  <div className="seo-sidebar-box seo-sidebar-toc-box">
                    <div
                      className="seo-sidebar-toc-header"
                      onClick={() => setTocOpen(!tocOpen)}
                      role="button"
                      tabIndex={0}
                      aria-expanded={tocOpen}
                    >
                      <h4>
                        <ListOrdered size={16} color="#137c8b" />
                        <span>Table of Contents</span>
                      </h4>
                      <span className="seo-sidebar-toc-toggle">
                        {tocOpen ? "Hide" : "Show"}
                        <ChevronDown
                          size={13}
                          style={{
                            transform: tocOpen ? "rotate(180deg)" : "rotate(0deg)",
                            transition: "transform 0.2s ease",
                          }}
                        />
                      </span>
                    </div>

                    {tocOpen && (
                      <div className="seo-sidebar-toc-content">
                        <ul className="seo-sidebar-toc-list">
                          {tocItems.map((item, idx) => (
                            <li key={idx}>
                              <a href={`#${item.id}`} title={item.heading}>
                                • {item.heading}
                              </a>
                            </li>
                          ))}
                          {faqItems.length > 0 && (
                            <li>
                              <a href="#faq-section" title="Frequently Asked Questions">
                                • FAQs
                              </a>
                            </li>
                          )}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </aside>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/* 3. INTERACTIVE FAQ ACCORDION (Matches SEO Page)              */}
      {/* ============================================================ */}
      {faqItems.length > 0 && (
        <section
          className="seo-section"
          style={{ backgroundColor: "#f8fafc" }}
          id="faq-section"
        >
          <div className="container">
            <div className="seo-section-title-wrap text-center">
              <span className="seo-badge-pill">Patient Questions</span>
              <h2 className="seo-section-h2">
                Frequently Asked Questions About {post.title}
              </h2>
              <p className="seo-section-desc">
                Clear answers to help you make an informed decision for yourself and your family.
              </p>
            </div>

            <div className="row justify-content-center">
              <div className="col-lg-9">
                {faqItems.map((faq, index) => {
                  const isOpen = openFaqIndex === index;
                  return (
                    <div key={index} className="seo-faq-item">
                      <button
                        type="button"
                        onClick={() => setOpenFaqIndex(isOpen ? -1 : index)}
                        className="seo-faq-btn"
                        aria-expanded={isOpen}
                      >
                        <span className="pe-3">{faq.q}</span>
                        <ChevronDown
                          size={18}
                          style={{
                            transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
                            transition: "transform 0.2s ease",
                            color: "#137c8b",
                            minWidth: "18px",
                          }}
                        />
                      </button>
                      {isOpen && (
                        <div
                          className="seo-faq-body"
                          dangerouslySetInnerHTML={{ __html: sanitizeHtml(faq.a || "") }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ============================================================ */}
      {/* 4. MORE BLOGS / ARTICLES (Max 4 + View All option)           */}
      {/* ============================================================ */}
      {visibleRelatedPosts.length > 0 && (
        <section className="seo-section" style={{ backgroundColor: "#ffffff" }}>
          <div className="container">
            <div className="seo-section-title-wrap text-center">
              <span className="seo-badge-pill">More Eye Care Updates</span>
              <h2 className="seo-section-h2">
                Explore More Articles from Oracle Eye Hospital
              </h2>
            </div>

            <div className="row g-3 g-lg-4 justify-content-center">
              {visibleRelatedPosts.map((item) => {
                const dateText = item.createdAt
                  ? new Date(item.createdAt).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })
                  : "";
                return (
                  <div key={item.id} className="col-md-6 col-lg-3">
                    <Link href={`/blog/${item.slug}`} className="oeh-blog-grid-card">
                      <div className="oeh-blog-grid-media">
                        <img
                          src={item.image || "/Assets/img/services/Cataract-Service.png"}
                          alt={item.title}
                        />
                      </div>
                      <div className="oeh-blog-grid-body">
                        <div className="oeh-blog-grid-meta">
                          {dateText && (
                            <span className="oeh-blog-grid-date">
                              <Calendar size={12} />
                              <span>{dateText}</span>
                            </span>
                          )}
                          <span className="oeh-blog-grid-tag">
                            {isNews ? "News" : "Eye Care"}
                          </span>
                        </div>
                        <h3 className="oeh-blog-grid-title">{item.title}</h3>
                        <p className="oeh-blog-grid-excerpt">
                          {item.excerpt || "Read full eye health guidance from our specialists."}
                        </p>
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

            <div className="oeh-view-all-wrap">
              <Link href={viewAllHref} className="oeh-view-all-btn">
                <span>View All {isNews ? "News & Events" : "Blogs"}</span>
                <ArrowRight size={16} />
              </Link>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
