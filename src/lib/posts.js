import { prisma } from "@/lib/prisma";
import {
  BASE_POST_SELECT,
  FULL_POST_SELECT,
  runWithPostSchemaRetry,
  withLegacyPostDefaults,
} from "@/lib/postSchema";

// Returns [] instead of crashing the page if the database is unreachable.
export async function getPosts(type) {
  try {
    return await runWithPostSchemaRetry(
      () =>
        prisma.post.findMany({
          where: { type, published: true },
          orderBy: { createdAt: "desc" },
          select: FULL_POST_SELECT,
        }),
      async () => {
        const rows = await prisma.post.findMany({
          where: { type, published: true },
          orderBy: { createdAt: "desc" },
          select: BASE_POST_SELECT,
        });
        return rows.map(withLegacyPostDefaults);
      }
    );
  } catch (e) {
    console.error("getPosts failed:", e.message);
    return [];
  }
}

export async function getPost(slug, { includeDrafts = false } = {}) {
  try {
    const where = includeDrafts ? { slug } : { slug, published: true };
    return await runWithPostSchemaRetry(
      () =>
        prisma.post.findFirst({
          where,
          select: FULL_POST_SELECT,
        }),
      async () => {
        const row = await prisma.post.findFirst({
          where,
          select: BASE_POST_SELECT,
        });
        return withLegacyPostDefaults(row);
      }
    );
  } catch (e) {
    console.error("getPost failed:", e.message);
    return null;
  }
}
