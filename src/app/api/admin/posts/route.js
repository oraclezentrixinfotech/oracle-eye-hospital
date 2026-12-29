import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdmin, unauthorized } from "@/lib/auth";
import { clean, cleanMultiline, slugify } from "@/lib/validate";
import { revalidatePath } from "next/cache";
import {
  BASE_POST_SELECT,
  FULL_POST_SELECT,
  normalizePostBody,
  postDatabaseError,
  runWithPostSchemaRetry,
  withLegacyPostDefaults,
} from "@/lib/postSchema";
import {
  compileBlogBodyHtml,
  getBlogCanonicalUrl,
  normalizeBlogStructuredFields,
} from "@/lib/blogContent";
import { syncPageToSitemapFile, removePageFromSitemapFile } from "@/lib/sitemapSync";
import {
  addExcludedSitemapUrl,
  removeExcludedSitemapUrl,
  getCustomSitemapEntries,
  saveCustomSitemapEntries,
} from "@/lib/sitemapDb";
import { autoClassifyPublishedPage } from "@/lib/topicClustersService";

async function syncBlogPostToSitemap(post) {
  if (!post || post.type !== "BLOG") return;
  const canonicalUrl = getBlogCanonicalUrl(
    post.slug,
    post.metaTags?.alternates?.canonical
  );
  const pathSlug = `blog/${post.slug}`;

  try {
    if (post.published) {
      await removeExcludedSitemapUrl(canonicalUrl);
      await removeExcludedSitemapUrl(pathSlug);
      syncPageToSitemapFile({
        slug: pathSlug,
        canonicalUrl,
        updatedAt: post.updatedAt || post.createdAt || new Date(),
        priority: "0.8",
        changefreq: "weekly",
      });
    } else {
      await addExcludedSitemapUrl(canonicalUrl);
      await addExcludedSitemapUrl(pathSlug);
      removePageFromSitemapFile(canonicalUrl);
      removePageFromSitemapFile(pathSlug);

      const dbCustom = await getCustomSitemapEntries();
      const nextCustom = dbCustom.filter(
        (e) => e.loc.toLowerCase() !== canonicalUrl.toLowerCase()
      );
      if (nextCustom.length !== dbCustom.length) {
        await saveCustomSitemapEntries(nextCustom);
      }
    }
  } catch (err) {
    console.warn("[admin/posts] Sitemap sync warning:", err?.message || err);
  }
}

export async function GET(req) {
  if (!isAdmin()) return unauthorized();

  const { searchParams } = new URL(req.url);
  const typeParam = searchParams.get("type");
  const where = typeParam === "NEWS" || typeParam === "BLOG" ? { type: typeParam } : {};

  try {
    const posts = await runWithPostSchemaRetry(
      () =>
        prisma.post.findMany({
          where,
          orderBy: { createdAt: "desc" },
          select: FULL_POST_SELECT,
        }),
      async () => {
        const rows = await prisma.post.findMany({
          where,
          orderBy: { createdAt: "desc" },
          select: BASE_POST_SELECT,
        });
        return rows.map(withLegacyPostDefaults);
      }
    );
    return NextResponse.json(posts);
  } catch (error) {
    return postDatabaseError(error, "load posts");
  }
}

export async function POST(req) {
  if (!isAdmin()) return unauthorized();

  const b = await req.json().catch(() => ({}));
  const title = clean(b.title, 200);
  const type = b.type === "NEWS" ? "NEWS" : b.type === "BLOG" ? "BLOG" : null;
  const rawSlug = clean(b.slug, 120);
  const slug = slugify(rawSlug || title);
  const image = b.image && typeof b.image === "string" ? clean(b.image, 500) : null;
  const heroBadge = clean(b.heroBadge, 255) || null;
  const published = b.published === undefined ? true : Boolean(b.published);

  if (!type) {
    return NextResponse.json({ error: "Invalid post type. Must be NEWS or BLOG." }, { status: 400 });
  }

  if (!title || title.length < 2) {
    return NextResponse.json({ error: "Title is required (minimum 2 characters)." }, { status: 400 });
  }

  if (!slug) {
    return NextResponse.json({ error: "A valid slug is required." }, { status: 400 });
  }

  let existing;
  try {
    existing = await prisma.post.findUnique({
      where: { slug },
      select: { id: true },
    });
  } catch (error) {
    return postDatabaseError(error, "check the post slug");
  }

  if (existing) {
    return NextResponse.json(
      { error: `The slug "${slug}" is already in use. Please enter a different slug.` },
      { status: 409 }
    );
  }

  const rawExcerpt = b.excerpt || b.content || b.subtitle || b?.fullContent?.introduction || "";
  const excerpt = cleanMultiline(rawExcerpt, 1000);

  let structuredFields = null;
  let body = normalizePostBody(b.body);

  if (type === "BLOG") {
    const hasStructuredInput =
      b.fullContent !== undefined ||
      b.metaTags !== undefined ||
      b.faqs !== undefined ||
      b.subtitle !== undefined ||
      b.category !== undefined ||
      b.author !== undefined ||
      b.tags !== undefined;

    if (hasStructuredInput) {
      structuredFields = normalizeBlogStructuredFields(
        { ...b, title, slug, image },
        slug,
        title,
        excerpt,
        image
      );
      if (!body) {
        body = normalizePostBody(compileBlogBodyHtml(structuredFields.fullContent, ""));
      }
    }
  }

  if (!excerpt) {
    return NextResponse.json({ error: "Excerpt / summary is required." }, { status: 400 });
  }

  if (!body) {
    return NextResponse.json({ error: "Body content or article sections are required." }, { status: 400 });
  }

  let post;
  try {
    const extendedData = structuredFields
      ? {
          subtitle: structuredFields.subtitle || null,
          category: structuredFields.category || null,
          author: structuredFields.author || null,
          publishedDate: structuredFields.publishedDate || null,
          readTime: structuredFields.readTime || null,
          tags: structuredFields.tags,
          fullContent: structuredFields.fullContent,
          faqs: structuredFields.faqs,
          metaTags: structuredFields.metaTags,
        }
      : {};

    post = await runWithPostSchemaRetry(
      () =>
        prisma.post.create({
          data: {
            title,
            slug,
            excerpt,
            body,
            type,
            image,
            heroBadge,
            published,
            ...extendedData,
          },
          select: FULL_POST_SELECT,
        }),
      async () => {
        const created = await prisma.post.create({
          data: { title, slug, excerpt, body, type, image, published },
          select: BASE_POST_SELECT,
        });
        return withLegacyPostDefaults(created);
      }
    );
  } catch (error) {
    return postDatabaseError(error, "save the post");
  }

  if (type === "NEWS") {
    revalidatePath("/news");
    revalidatePath("/admin/news");
  } else {
    await syncBlogPostToSitemap(post);
    if (post.published) {
      await autoClassifyPublishedPage({
        slug: `blog/${post.slug}`,
        path: `/blog/${post.slug}`,
        title: post.title,
        pageType: "blog",
        sourceType: "blog",
        keywords: Array.isArray(post.tags) ? post.tags.join(", ") : "",
        headingsText: post.subtitle || "",
        bodySnippet: post.excerpt || "",
      });
    }
    revalidatePath("/blog");
    revalidatePath(`/blog/${slug}`);
    revalidatePath("/admin/blog");
    revalidatePath("/admin/sitemap");
    revalidatePath("/sitemap.xml");
    revalidatePath("/api/sitemap");
  }

  return NextResponse.json(post, { status: 201 });
}
