import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getPost } from "@/lib/posts";
import { ensureDbSchema } from "@/lib/ensureDbSchema";
import BlogDetailClient from "../BlogDetailClient";

function slugifyHeading(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function parseBlogBody(rawBody) {
  const lines = String(rawBody || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const blocks = [];
  const usedIds = new Set();
  let list = null;

  const uniqueId = (text) => {
    const base = slugifyHeading(text) || "section";
    let id = base;
    let n = 2;
    while (usedIds.has(id)) {
      id = `${base}-${n++}`;
    }
    usedIds.add(id);
    return id;
  };

  const flushList = () => {
    if (list && list.items.length > 0) {
      blocks.push(list);
    }
    list = null;
  };

  for (const line of lines) {
    const h3 = line.match(/^###\s*(.+)$/);
    if (h3) {
      flushList();
      const text = h3[1].trim();
      blocks.push({ type: "h3", id: uniqueId(text), text });
      continue;
    }

    const h2 = line.match(/^##\s*(.+)$/);
    if (h2) {
      flushList();
      const text = h2[1].trim();
      blocks.push({ type: "h2", id: uniqueId(text), text });
      continue;
    }

    const bullet = line.match(/^(?:[•\u2022]|[-*]\s+)\s*(.+)$/);
    if (bullet) {
      if (!list || list.type !== "ul") {
        flushList();
        list = { type: "ul", items: [] };
      }
      list.items.push(bullet[1].trim());
      continue;
    }

    const num = line.match(/^\d+\.\s+(.+)$/);
    if (num) {
      if (!list || list.type !== "ol") {
        flushList();
        list = { type: "ol", items: [] };
      }
      list.items.push(num[1].trim());
      continue;
    }

    flushList();
    blocks.push({ type: "p", text: line });
  }

  flushList();
  return blocks;
}

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }) {
  const p = await getPost(params.slug);
  return p ? { title: `${p.title} | Oracle Eye Hospital`, description: p.excerpt } : {};
}

export default async function BlogPost({ params }) {
  const p = await getPost(params.slug);
  if (!p) notFound();

  let defaultDoctor = "Dr Girjesh Kain";
  let relatedPosts = [];

  try {
    await ensureDbSchema();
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
    if (firstDoctor?.name) defaultDoctor = firstDoctor.name;
    relatedPosts = (fetchedRelated || []).map((rp) => ({
      ...rp,
      createdAt: rp.createdAt ? rp.createdAt.toISOString() : null,
    }));
  } catch (err) {
    console.error("BlogPost DB load error:", err?.message || err);
  }

  const blocks = parseBlogBody(p.body);

  return (
    <BlogDetailClient
      post={{
        id: p.id,
        slug: p.slug,
        title: p.title,
        excerpt: p.excerpt,
        image: p.image,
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
