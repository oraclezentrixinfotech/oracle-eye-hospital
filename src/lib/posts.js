import { prisma } from "@/lib/prisma";
import {
  BASE_POST_SELECT,
  FULL_POST_SELECT,
  runWithPostSchemaRetry,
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
        return rows.map((row) => ({ ...row, heroBadge: null }));
      }
    );
  } catch (e) {
    console.error("getPosts failed:", e.message);
    return [];
  }
}

export async function getPost(slug) {
  try {
    return await runWithPostSchemaRetry(
      () =>
        prisma.post.findFirst({
          where: { slug, published: true },
          select: FULL_POST_SELECT,
        }),
      async () => {
        const row = await prisma.post.findFirst({
          where: { slug, published: true },
          select: BASE_POST_SELECT,
        });
        return row ? { ...row, heroBadge: null } : null;
      }
    );
  } catch (e) {
    console.error("getPost failed:", e.message);
    return null;
  }
}
