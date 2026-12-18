import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getPost } from "@/lib/posts";
import { parseBlogBody } from "@/lib/parseBlogBody";
import { isAdmin } from "@/lib/auth";
import {
  DEFAULT_BLOG_ICON,
  getBlogCanonicalUrl,
  toAbsoluteImageUrl,
} from "@/lib/blogContent";
import { normalizeCanonicalUrl } from "@/lib/siteUrl";
import BlogDetailClient from "../BlogDetailClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }) {
  const adminUser = isAdmin();
  const p = await getPost(params.slug, { includeDrafts: adminUser });
  if (!p) return {};

  const meta = p.metaTags && typeof p.metaTags === "object" ? p.metaTags : {};
  const title = meta.title || `${p.title} | Oracle Eye Hospital`;
  const description = meta.description || p.excerpt || p.subtitle || "";
  const canonical = getBlogCanonicalUrl(p.slug, meta?.alternates?.canonical);
  const ogImg =
    meta?.openGraph?.images?.[0]?.url ||
    toAbsoluteImageUrl(p.image);
  const ogTitle = meta?.openGraph?.title || title;
  const ogDesc = meta?.openGraph?.description || description;
  const twImg = meta?.twitter?.images?.[0] || ogImg;

  const iconUrl =
    meta?.icons?.icon && meta.icons.icon !== "/Assets/img/logo.png"
      ? meta.icons.icon
      : DEFAULT_BLOG_ICON;

  return {
    title,
    description,
    keywords: meta.keywords || undefined,
    alternates: {
      canonical,
    },
    openGraph: {
      type: meta?.openGraph?.type || "article",
      url: normalizeCanonicalUrl(meta?.openGraph?.url || canonical),
      title: ogTitle,
      description: ogDesc,
      images: [
        {
          url: ogImg,
          width: Number(meta?.openGraph?.images?.[0]?.width) || 1200,
          height: Number(meta?.openGraph?.images?.[0]?.height) || 630,
          alt: meta?.openGraph?.images?.[0]?.alt || p.title,
        },
      ],
    },
    twitter: {
      card: meta?.twitter?.card || "summary_large_image",
      title: meta?.twitter?.title || title,
      description: meta?.twitter?.description || description,
      images: [twImg],
    },
    icons: {
      icon: iconUrl,
      shortcut: iconUrl,
      apple: iconUrl,
    },
  };
}

export default async function BlogPost({ params }) {
  const adminUser = isAdmin();
  const p = await getPost(params.slug, { includeDrafts: adminUser });
  if (!p) notFound();

  let defaultDoctor = p.author || "Dr Girjesh Kain";
  let relatedPosts = [];

  try {
    const [firstDoctor, fetchedRelated] = await Promise.all([
      prisma.doctor.findFirst({
        where: { active: true },
        orderBy: { sortOrder: "asc" },
        select: { name: true },
      }),
      prisma.post.findMany({
        where: {
          type: p.type,
          published: true,
          NOT: { id: p.id },
        },
        orderBy: { createdAt: "desc" },
        take: 4,
        select: { id: true, slug: true, title: true, excerpt: true, image: true, createdAt: true },
      }),
    ]);
    if (!p.author && firstDoctor?.name) defaultDoctor = firstDoctor.name;
    relatedPosts = (fetchedRelated || []).map((rp) => ({
      ...rp,
      createdAt: rp.createdAt ? rp.createdAt.toISOString() : null,
    }));
  } catch (err) {
    console.error("BlogPost DB load error:", err?.message || err);
  }

  const hasStructuredContent =
    p.fullContent &&
    typeof p.fullContent === "object" &&
    (Boolean(p.fullContent.introduction) ||
      (Array.isArray(p.fullContent.sections) && p.fullContent.sections.length > 0));

  const blocks = hasStructuredContent ? [] : parseBlogBody(p.body);

  return (
    <BlogDetailClient
      post={{
        id: p.id,
        slug: p.slug,
        title: p.title,
        subtitle: p.subtitle || "",
        category: p.category || "",
        author: p.author || "",
        publishedDate: p.publishedDate || "",
        readTime: p.readTime || "",
        excerpt: p.excerpt,
        image: p.image,
        heroBadge: p.heroBadge,
        tags: Array.isArray(p.tags) ? p.tags : [],
        fullContent: p.fullContent || null,
        faqs: Array.isArray(p.faqs) ? p.faqs : [],
        metaTags: p.metaTags || null,
        type: p.type,
        body: p.body,
        createdAt: p.createdAt ? p.createdAt.toISOString() : null,
      }}
      blocks={blocks}
      defaultDoctor={defaultDoctor}
      relatedPosts={relatedPosts}
    />
  );
}
