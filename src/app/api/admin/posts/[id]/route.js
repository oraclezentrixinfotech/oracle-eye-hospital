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

async function excludeBlogUrlFromSitemap(slug, customCanonical = "") {
  if (!slug) return;
  const canonicalUrl = getBlogCanonicalUrl(slug, customCanonical);
  const pathSlug = `blog/${slug}`;

  try {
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
  } catch (err) {
    console.warn("[admin/posts] Sitemap exclusion warning:", err?.message || err);
  }
}

async function syncBlogPostToSitemap(post, previousPost = null) {
  if (!post || post.type !== "BLOG") return;

  if (previousPost && previousPost.slug && previousPost.slug !== post.slug) {
    await excludeBlogUrlFromSitemap(
      previousPost.slug,
      previousPost.metaTags?.alternates?.canonical
    );
  }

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
      await excludeBlogUrlFromSitemap(post.slug, canonicalUrl);
    }
  } catch (err) {
    console.warn("[admin/posts] Sitemap sync warning:", err?.message || err);
  }
}

export async function GET(_req, { params }) {
  if (!isAdmin()) return unauthorized();

  const id = params?.id;
  if (!id) return NextResponse.json({ error: "Post ID is required." }, { status: 400 });

  try {
    const post = await runWithPostSchemaRetry(
      () =>
        prisma.post.findUnique({
          where: { id },
          select: FULL_POST_SELECT,
        }),
      async () => {
        const row = await prisma.post.findUnique({
          where: { id },
          select: BASE_POST_SELECT,
        });
        return withLegacyPostDefaults(row);
      }
    );
    if (!post) return NextResponse.json({ error: "Post not found." }, { status: 404 });

    return NextResponse.json(post);
  } catch (error) {
    return postDatabaseError(error, "load the post");
  }
}

export async function PUT(req, { params }) {
  if (!isAdmin()) return unauthorized();

  const id = params?.id;
  if (!id) return NextResponse.json({ error: "Post ID is required." }, { status: 400 });

  let existingPost;
  try {
    existingPost = await runWithPostSchemaRetry(
      () =>
        prisma.post.findUnique({
          where: { id },
          select: FULL_POST_SELECT,
        }),
      async () => {
        const row = await prisma.post.findUnique({
          where: { id },
          select: BASE_POST_SELECT,
        });
        return withLegacyPostDefaults(row);
      }
    );
  } catch (error) {
    return postDatabaseError(error, "find the post");
  }

  if (!existingPost) {
    return NextResponse.json({ error: "Post not found." }, { status: 404 });
  }

  const b = await req.json().catch(() => ({}));
  const title = clean(b.title, 200);
  const type = b.type === "NEWS" ? "NEWS" : b.type === "BLOG" ? "BLOG" : existingPost.type;
  const rawSlug = clean(b.slug, 120);
  const slug = slugify(rawSlug || title);
  const rawExcerpt = b.excerpt !== undefined ? b.excerpt : b.content !== undefined ? b.content : b.subtitle;
  const excerpt = cleanMultiline(rawExcerpt, 1000);
  let body = normalizePostBody(b.body);
  const image =
    b.image !== undefined
      ? b.image && typeof b.image === "string"
        ? clean(b.image, 500)
        : null
      : existingPost.image;
  const heroBadge =
    b.heroBadge !== undefined ? clean(b.heroBadge, 255) || null : existingPost.heroBadge;
  const published = b.published !== undefined ? Boolean(b.published) : existingPost.published;

  if (!title || title.length < 2) {
    return NextResponse.json({ error: "Title is required (minimum 2 characters)." }, { status: 400 });
  }

  if (!slug) {
    return NextResponse.json({ error: "A valid slug is required." }, { status: 400 });
  }

  if (slug !== existingPost.slug) {
    try {
      const conflict = await prisma.post.findUnique({
        where: { slug },
        select: { id: true },
      });
      if (conflict && conflict.id !== id) {
        return NextResponse.json(
          { error: `The slug "${slug}" is already in use. Please enter a different slug.` },
          { status: 400 }
        );
      }
    } catch (error) {
      return postDatabaseError(error, "check the post slug");
    }
  }

  let structuredFields = null;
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
        body = normalizePostBody(compileBlogBodyHtml(structuredFields.fullContent, existingPost.body));
      }
    }
  }

  if (!excerpt) {
    return NextResponse.json({ error: "Excerpt / summary is required." }, { status: 400 });
  }

  if (!body) {
    return NextResponse.json({ error: "Body content is required." }, { status: 400 });
  }

  let updated;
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

    updated = await runWithPostSchemaRetry(
      () =>
        prisma.post.update({
          where: { id },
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
        const row = await prisma.post.update({
          where: { id },
          data: { title, slug, excerpt, body, type, image, published },
          select: BASE_POST_SELECT,
        });
        return withLegacyPostDefaults(row);
      }
    );
  } catch (error) {
    return postDatabaseError(error, "update the post");
  }

  if (updated.type === "NEWS") {
    revalidatePath("/news");
    revalidatePath("/admin/news");
  } else {
    await syncBlogPostToSitemap(updated, existingPost);
    if (updated.published) {
      await autoClassifyPublishedPage({
        slug: `blog/${updated.slug}`,
        path: `/blog/${updated.slug}`,
        title: updated.title,
        pageType: "blog",
        sourceType: "blog",
        keywords: Array.isArray(updated.tags) ? updated.tags.join(", ") : "",
        headingsText: updated.subtitle || "",
        bodySnippet: updated.excerpt || "",
      });
    }
    revalidatePath("/blog");
    revalidatePath(`/blog/${updated.slug}`);
    if (existingPost.slug !== updated.slug) {
      revalidatePath(`/blog/${existingPost.slug}`);
    }
    revalidatePath("/admin/blog");
    revalidatePath("/admin/sitemap");
    revalidatePath("/sitemap.xml");
    revalidatePath("/api/sitemap");
  }

  return NextResponse.json(updated);
}

export async function PATCH(req, { params }) {
  if (!isAdmin()) return unauthorized();

  const id = params?.id;
  if (!id) return NextResponse.json({ error: "Post ID is required." }, { status: 400 });

  let existingPost;
  try {
    existingPost = await runWithPostSchemaRetry(
      () =>
        prisma.post.findUnique({
          where: { id },
          select: FULL_POST_SELECT,
        }),
      async () => {
        const row = await prisma.post.findUnique({
          where: { id },
          select: BASE_POST_SELECT,
        });
        return withLegacyPostDefaults(row);
      }
    );
  } catch (error) {
    return postDatabaseError(error, "find the post");
  }

  if (!existingPost) {
    return NextResponse.json({ error: "Post not found." }, { status: 404 });
  }

  const b = await req.json().catch(() => ({}));
  if (typeof b.published !== "boolean") {
    return NextResponse.json({ error: "published boolean is required." }, { status: 400 });
  }

  let updated;
  try {
    updated = await runWithPostSchemaRetry(
      () =>
        prisma.post.update({
          where: { id },
          data: { published: b.published },
          select: FULL_POST_SELECT,
        }),
      async () => {
        const row = await prisma.post.update({
          where: { id },
          data: { published: b.published },
          select: BASE_POST_SELECT,
        });
        return withLegacyPostDefaults(row);
      }
    );
  } catch (error) {
    return postDatabaseError(error, "update post status");
  }

  if (updated.type === "NEWS") {
    revalidatePath("/news");
    revalidatePath("/admin/news");
  } else {
    await syncBlogPostToSitemap(updated);
    revalidatePath("/blog");
    revalidatePath(`/blog/${updated.slug}`);
    revalidatePath("/admin/blog");
    revalidatePath("/admin/sitemap");
    revalidatePath("/sitemap.xml");
    revalidatePath("/api/sitemap");
  }

  return NextResponse.json({ ok: true, id: updated.id, published: updated.published });
}

export async function DELETE(_req, { params }) {
  if (!isAdmin()) return unauthorized();

  const id = params?.id;
  if (!id) return NextResponse.json({ error: "Post ID is required." }, { status: 400 });

  let existingPost;
  try {
    existingPost = await runWithPostSchemaRetry(
      () =>
        prisma.post.findUnique({
          where: { id },
          select: { id: true, type: true, slug: true, metaTags: true },
        }),
      async () => {
        const row = await prisma.post.findUnique({
          where: { id },
          select: { id: true, type: true, slug: true },
        });
        return row ? { ...row, metaTags: null } : null;
      }
    );
  } catch (error) {
    return postDatabaseError(error, "find the post");
  }

  if (!existingPost) {
    return NextResponse.json({ error: "Post not found." }, { status: 404 });
  }

  try {
    await prisma.post.delete({ where: { id } });
  } catch (error) {
    return postDatabaseError(error, "delete the post");
  }

  if (existingPost.type === "NEWS") {
    revalidatePath("/news");
    revalidatePath("/admin/news");
  } else {
    await excludeBlogUrlFromSitemap(
      existingPost.slug,
      existingPost.metaTags?.alternates?.canonical
    );
    revalidatePath("/blog");
    if (existingPost.slug) {
      revalidatePath(`/blog/${existingPost.slug}`);
    }
    revalidatePath("/admin/blog");
    revalidatePath("/admin/sitemap");
    revalidatePath("/sitemap.xml");
    revalidatePath("/api/sitemap");
  }

  return NextResponse.json({ ok: true });
}
