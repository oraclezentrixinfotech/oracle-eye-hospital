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
} from "@/lib/postSchema";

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
        return row ? { ...row, heroBadge: null } : null;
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
          select: {
            id: true,
            type: true,
            slug: true,
            image: true,
            heroBadge: true,
            published: true,
          },
        }),
      async () => {
        const row = await prisma.post.findUnique({
          where: { id },
          select: {
            id: true,
            type: true,
            slug: true,
            image: true,
            published: true,
          },
        });
        return row ? { ...row, heroBadge: null } : null;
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
  const excerpt = cleanMultiline(b.excerpt, 1000);
  const body = normalizePostBody(b.body);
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

  // Check unique slug if changed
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

  if (!excerpt) {
    return NextResponse.json({ error: "Excerpt is required." }, { status: 400 });
  }

  if (!body) {
    return NextResponse.json({ error: "Body content is required." }, { status: 400 });
  }

  let updated;
  try {
    updated = await runWithPostSchemaRetry(
      () =>
        prisma.post.update({
          where: { id },
          data: { title, slug, excerpt, body, type, image, heroBadge, published },
          select: FULL_POST_SELECT,
        }),
      async () => {
        const row = await prisma.post.update({
          where: { id },
          data: { title, slug, excerpt, body, type, image, published },
          select: BASE_POST_SELECT,
        });
        return { ...row, heroBadge: null };
      }
    );
  } catch (error) {
    return postDatabaseError(error, "update the post");
  }

  // Revalidate paths
  if (updated.type === "NEWS") {
    revalidatePath("/news");
    revalidatePath("/admin/news");
  } else {
    revalidatePath("/blog");
    revalidatePath(`/blog/${updated.slug}`);
    if (existingPost.slug !== updated.slug) {
      revalidatePath(`/blog/${existingPost.slug}`);
    }
    revalidatePath("/admin/blog");
  }

  return NextResponse.json(updated);
}

export async function DELETE(_req, { params }) {
  if (!isAdmin()) return unauthorized();

  const id = params?.id;
  if (!id) return NextResponse.json({ error: "Post ID is required." }, { status: 400 });

  let existingPost;
  try {
    existingPost = await prisma.post.findUnique({
      where: { id },
      select: { id: true, type: true, slug: true },
    });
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
    revalidatePath("/blog");
    if (existingPost.slug) {
      revalidatePath(`/blog/${existingPost.slug}`);
    }
    revalidatePath("/admin/blog");
  }

  return NextResponse.json({ ok: true });
}
