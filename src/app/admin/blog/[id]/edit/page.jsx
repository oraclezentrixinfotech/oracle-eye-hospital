import { redirect, notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/auth";
import {
  BASE_POST_SELECT,
  FULL_POST_SELECT,
  runWithPostSchemaRetry,
} from "@/lib/postSchema";
import BlogPostForm from "../../components/BlogPostForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit Blog Post — Admin | Oracle Eye Hospital" };

export default async function EditBlogPostPage({ params }) {
  if (!isAdmin()) redirect("/admin/login");

  const id = params?.id;
  if (!id) notFound();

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

  if (!post || post.type !== "BLOG") notFound();

  const serialized = {
    ...post,
    createdAt: post.createdAt ? post.createdAt.toISOString() : null,
    updatedAt: post.updatedAt ? post.updatedAt.toISOString() : null,
  };

  return <BlogPostForm initialData={serialized} />;
}
