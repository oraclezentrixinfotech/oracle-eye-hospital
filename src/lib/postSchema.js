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
  subtitle: true,
  category: true,
  author: true,
  publishedDate: true,
  readTime: true,
  tags: true,
  fullContent: true,
  faqs: true,
  metaTags: true,
  updatedAt: true,
};

export function withLegacyPostDefaults(row) {
  if (!row) return null;
  return {
    ...row,
    heroBadge: row.heroBadge ?? null,
    subtitle: row.subtitle ?? null,
    category: row.category ?? null,
    author: row.author ?? null,
    publishedDate: row.publishedDate ?? null,
    readTime: row.readTime ?? null,
    tags: row.tags ?? null,
    fullContent: row.fullContent ?? null,
    faqs: row.faqs ?? null,
    metaTags: row.metaTags ?? null,
    updatedAt: row.updatedAt ?? row.createdAt ?? null,
  };
}

export function isMissingColumnError(error) {
  return (
    error?.code === "P2022" ||
    /column .* does not exist/i.test(String(error?.message || ""))
  );
}

/**
 * Ensures the Post extended columns exist if a deployment did not run migrations.
 * Cached per process so normal requests incur zero extra database queries.
 */
export async function ensurePostExtendedColumns() {
  if (globalForPostSchema.__postExtendedColumnsReady) return true;
  if (globalForPostSchema.__postExtendedColumnsPromise) {
    return globalForPostSchema.__postExtendedColumnsPromise;
  }

  globalForPostSchema.__postExtendedColumnsPromise = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "Post"
          ADD COLUMN IF NOT EXISTS "heroBadge" TEXT,
          ADD COLUMN IF NOT EXISTS "subtitle" TEXT,
          ADD COLUMN IF NOT EXISTS "category" TEXT,
          ADD COLUMN IF NOT EXISTS "author" TEXT,
          ADD COLUMN IF NOT EXISTS "publishedDate" TEXT,
          ADD COLUMN IF NOT EXISTS "readTime" TEXT,
          ADD COLUMN IF NOT EXISTS "tags" JSONB,
          ADD COLUMN IF NOT EXISTS "fullContent" JSONB,
          ADD COLUMN IF NOT EXISTS "faqs" JSONB,
          ADD COLUMN IF NOT EXISTS "metaTags" JSONB,
          ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
      `);
      globalForPostSchema.__postExtendedColumnsReady = true;
      return true;
    } catch (err) {
      console.warn(
        "[postSchema] Could not auto-add extended Post columns:",
        err?.message || err
      );
      return false;
    } finally {
      globalForPostSchema.__postExtendedColumnsPromise = null;
    }
  })();

  return globalForPostSchema.__postExtendedColumnsPromise;
}

export const ensurePostHeroBadgeColumn = ensurePostExtendedColumns;

/**
 * Runs a Prisma Post operation that uses extended columns; on P2022, auto-adds the
 * missing columns once and retries, or falls back to the legacy-schema operation.
 */
export async function runWithPostSchemaRetry(primaryFn, fallbackFn) {
  try {
    return await primaryFn();
  } catch (error) {
    if (!isMissingColumnError(error)) throw error;
    const added = await ensurePostExtendedColumns();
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
