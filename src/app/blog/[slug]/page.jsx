import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getPost } from "@/lib/posts";
import { ensureDbSchema } from "@/lib/ensureDbSchema";
import { parseBlogBody } from "@/lib/parseBlogBody";
import BlogDetailClient from "../BlogDetailClient";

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
        take: 3,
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
        heroBadge: p.heroBadge,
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
