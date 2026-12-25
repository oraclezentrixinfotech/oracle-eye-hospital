import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { prisma } from "@/lib/prisma";
import { SITE_URL, normalizeCanonicalUrl } from "@/lib/siteUrl";
import { SEO_PAGES as CODE_SEO_PAGES } from "@/app/(seo_pages)/_lib/pages";
import { getExcludedSitemapUrls, getCustomSitemapEntries } from "@/lib/sitemapDb";
import { runWithPostSchemaRetry } from "@/lib/postSchema";

export const dynamic = "force-dynamic";

// Fallback core pages
const DEFAULT_STATIC_PAGES = [
  { path: "", changefreq: "daily", priority: "1.0" },
  { path: "/services", changefreq: "weekly", priority: "0.8" },
  { path: "/contact-us", changefreq: "monthly", priority: "0.5" },
];

function escapeXml(unsafe) {
  if (!unsafe) return "";
  return String(unsafe)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatDate(date) {
  if (!date) return new Date().toISOString().split("T")[0];
  try {
    const d = new Date(date);
    if (isNaN(d.getTime())) return new Date().toISOString().split("T")[0];
    return d.toISOString().split("T")[0];
  } catch {
    return new Date().toISOString().split("T")[0];
  }
}

/**
 * Extracts <url>...</url> entries from public/sitemap.xml (or fallback to public/sitemap-custom.xml)
 */
function parseCustomSitemapXml() {
  const entries = [];
  try {
    const primaryPath = path.join(process.cwd(), "public", "sitemap.xml");
    const fallbackPath = path.join(process.cwd(), "public", "sitemap-custom.xml");
    const filePath = fs.existsSync(primaryPath)
      ? primaryPath
      : fs.existsSync(fallbackPath)
      ? fallbackPath
      : null;

    if (!filePath) return entries;

    const content = fs.readFileSync(filePath, "utf8");
    const urlRegex = /<url>([\s\S]*?)<\/url>/gi;
    let match;

    while ((match = urlRegex.exec(content)) !== null) {
      const block = match[1];
      const locMatch = /<loc>([\s\S]*?)<\/loc>/i.exec(block);
      const lastmodMatch = /<lastmod>([\s\S]*?)<\/lastmod>/i.exec(block);
      const changefreqMatch = /<changefreq>([\s\S]*?)<\/changefreq>/i.exec(block);
      const priorityMatch = /<priority>([\s\S]*?)<\/priority>/i.exec(block);

      if (locMatch && locMatch[1]) {
        const rawLoc = locMatch[1].trim();
        const loc = normalizeCanonicalUrl(rawLoc);

        if (loc) {
          entries.push({
            loc,
            lastmod: lastmodMatch ? lastmodMatch[1].trim() : formatDate(new Date()),
            changefreq: changefreqMatch ? changefreqMatch[1].trim() : "weekly",
            priority: priorityMatch ? priorityMatch[1].trim() : "0.9",
          });
        }
      }
    }
  } catch (err) {
    console.warn("Could not parse sitemap.xml:", err?.message || err);
  }
  return entries;
}

export async function GET() {
  try {
    const urls = [];
    const seenLocs = new Set();
    const [excludedSet, dbCustom, dbSeoPages, dbBlogPosts] = await Promise.all([
      getExcludedSitemapUrls(),
      getCustomSitemapEntries(),
      prisma.seoPage.findMany({
        where: { status: "published", noindex: false },
        select: {
          slug: true,
          canonicalUrl: true,
          updatedAt: true,
          createdAt: true,
        },
        orderBy: { updatedAt: "desc" },
      }).catch((dbErr) => {
        console.warn("DB SEO pages query note in sitemap:", dbErr?.message || dbErr);
        return [];
      }),
      runWithPostSchemaRetry(
        () =>
          prisma.post.findMany({
            where: { type: "BLOG", published: true },
            select: {
              slug: true,
              metaTags: true,
              updatedAt: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
          }),
        () =>
          prisma.post.findMany({
            where: { type: "BLOG", published: true },
            select: {
              slug: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
          })
      ).catch((dbErr) => {
        console.warn("DB Blog posts query note in sitemap:", dbErr?.message || dbErr);
        return [];
      }),
    ]);

    // 1. Read entries from public/sitemap.xml (Custom & static URLs managed via Admin/code)
    const customEntries = parseCustomSitemapXml();

    if (customEntries.length > 0) {
      for (const item of customEntries) {
        if (!excludedSet.has(item.loc.toLowerCase()) && !seenLocs.has(item.loc)) {
          seenLocs.add(item.loc);
          urls.push(`  <url>
    <loc>${escapeXml(item.loc)}</loc>
    <lastmod>${escapeXml(item.lastmod)}</lastmod>
    <changefreq>${escapeXml(item.changefreq)}</changefreq>
    <priority>${escapeXml(item.priority)}</priority>
  </url>`);
        }
      }
    } else {
      for (const page of DEFAULT_STATIC_PAGES) {
        const fullUrl = normalizeCanonicalUrl(page.path);
        if (!excludedSet.has(fullUrl.toLowerCase()) && !seenLocs.has(fullUrl)) {
          seenLocs.add(fullUrl);
          urls.push(`  <url>
    <loc>${escapeXml(fullUrl)}</loc>
    <lastmod>${formatDate(new Date())}</lastmod>
    <changefreq>${page.changefreq}</changefreq>
    <priority>${page.priority}</priority>
  </url>`);
        }
      }
    }

    // 1b. Additional custom sitemap entries from database
    for (const item of dbCustom) {
      if (!excludedSet.has(item.loc.toLowerCase()) && !seenLocs.has(item.loc)) {
        seenLocs.add(item.loc);
        urls.push(`  <url>
    <loc>${escapeXml(item.loc)}</loc>
    <lastmod>${escapeXml(item.lastmod)}</lastmod>
    <changefreq>${escapeXml(item.changefreq)}</changefreq>
    <priority>${escapeXml(item.priority)}</priority>
  </url>`);
      }
    }

    // 2. Read registered code SEO pages from src/app/(seo_pages)/_lib/pages.js
    if (Array.isArray(CODE_SEO_PAGES)) {
      for (const codePage of CODE_SEO_PAGES) {
        if (!codePage?.slug) continue;
        const fullUrl = normalizeCanonicalUrl(codePage.slug);

        if (!excludedSet.has(fullUrl.toLowerCase()) && !seenLocs.has(fullUrl)) {
          seenLocs.add(fullUrl);
          const lastmod = formatDate(codePage.lastModified || new Date());
          urls.push(`  <url>
    <loc>${escapeXml(fullUrl)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${codePage.changeFrequency || "weekly"}</changefreq>
    <priority>${codePage.priority ? Number(codePage.priority).toFixed(1) : "0.9"}</priority>
  </url>`);
        }
      }
    }

    // 3. Dynamic SEO pages from Database (Admin created/managed)
    for (const page of dbSeoPages) {
      if (!page.slug) continue;
      const fullUrl = normalizeCanonicalUrl(page.canonicalUrl || page.slug);

      if (!excludedSet.has(fullUrl.toLowerCase()) && !seenLocs.has(fullUrl)) {
        seenLocs.add(fullUrl);
        const lastmod = formatDate(page.updatedAt || page.createdAt);
        urls.push(`  <url>
    <loc>${escapeXml(fullUrl)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
  </url>`);
      }
    }

    // 4. Published Blog Posts from Database (Admin created/managed)
    for (const post of dbBlogPosts) {
      if (!post.slug) continue;
      const cleanSlug = String(post.slug).trim().replace(/^\/+/, "");
      const customCanonical = post.metaTags?.alternates?.canonical;
      const fullUrl = normalizeCanonicalUrl(customCanonical || `/blog/${cleanSlug}`);

      if (!excludedSet.has(fullUrl.toLowerCase()) && !seenLocs.has(fullUrl)) {
        seenLocs.add(fullUrl);
        const lastmod = formatDate(post.updatedAt || post.createdAt);
        urls.push(`  <url>
    <loc>${escapeXml(fullUrl)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>`);
      }
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>`.trim();

    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=120",
      },
    });
  } catch (err) {
    console.error("GET /api/sitemap error:", err?.message || err);
    return new NextResponse("Failed to generate sitemap. Please try again later.", {
      status: 500,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
      },
    });
  }
}

