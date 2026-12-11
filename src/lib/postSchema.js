import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sanitizeHtml } from "@/lib/sanitizeHtml";
import { cleanMultiline } from "@/lib/validate";

const globalForPostSchema = globalThis;

export const BASE_POST_SELECT = {
  id: true,
  type: true,
  slug: true,
  title: true,
  excerpt: true,
  body: true,
  image: true,
  published: true,
  createdAt: true,
};

export const FULL_POST_SELECT = {
  ...BASE_POST_SELECT,
  heroBadge: true,
};

export function isMissingColumnError(error) {
  return (
    error?.code === "P2022" ||
    /column .*heroBadge.* does not exist/i.test(String(error?.message || ""))
  );
}

/**
 * Ensures the Post.heroBadge column exists if a deployment did not run migrations.
 * Cached per process so normal requests incur zero extra database queries.
 */
export async function ensurePostHeroBadgeColumn() {
  if (globalForPostSchema.__postHeroBadgeReady) return true;
  if (globalForPostSchema.__postHeroBadgePromise) {
    return globalForPostSchema.__postHeroBadgePromise;
  }

  globalForPostSchema.__postHeroBadgePromise = (async () => {
    try {
      await prisma.$executeRawUnsafe(
        'ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "heroBadge" TEXT;'
      );
      globalForPostSchema.__postHeroBadgeReady = true;
      return true;
    } catch (err) {
      console.warn(
        "[postSchema] Could not auto-add Post.heroBadge column:",
        err?.message || err
      );
      return false;
    } finally {
      globalForPostSchema.__postHeroBadgePromise = null;
    }
  })();

  return globalForPostSchema.__postHeroBadgePromise;
}

/**
 * Runs a Prisma Post operation that uses heroBadge; on P2022, auto-adds the
 * missing column once and retries, or falls back to the legacy-schema operation.
 */
export async function runWithPostSchemaRetry(primaryFn, fallbackFn) {
  try {
    return await primaryFn();
  } catch (error) {
    if (!isMissingColumnError(error)) throw error;
    const added = await ensurePostHeroBadgeColumn();
    if (added) {
      return await primaryFn();
    }
    return await fallbackFn();
  }
}

export function normalizePostBody(rawBody) {
  const cleaned = cleanMultiline(rawBody, 100000);
  if (!cleaned) return "";
  const looksLikeHtml = /<\/?(?:p|h[1-6]|ul|ol|li|strong|em|b|i|u|s|a|blockquote|pre|code|table|thead|tbody|tr|th|td|img|br|div|span)\b[^>]*>/i.test(
    cleaned
  );
  return looksLikeHtml ? sanitizeHtml(cleaned) : cleaned;
}

export function postDatabaseError(error, operation) {
  const code = typeof error?.code === "string" ? error.code : null;
  console.error(`[admin/posts] Failed to ${operation}.`, {
    name: error?.name || "Error",
    code,
    message: error?.message,
  });

  if (code === "P2002") {
    return NextResponse.json(
      { error: "This post URL is already in use. Please choose a different slug." },
      { status: 409 }
    );
  }

  if (code === "P2022") {
    return NextResponse.json(
      { error: "The post database schema is out of date. Apply the pending database migrations." },
      { status: 500 }
    );
  }

  if (code === "P2025") {
    return NextResponse.json({ error: "Post not found." }, { status: 404 });
  }

  return NextResponse.json(
    {
      error: "The post could not be saved because of a database error. Please try again.",
      ...(code ? { code } : {}),
    },
    { status: 500 }
  );
}
