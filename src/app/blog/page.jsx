import { getPosts } from "@/lib/posts";
import BlogListClient from "./BlogListClient";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Eye Care Blog | Oracle Eye Hospital",
  description: "Practical eye health tips, surgical insights, and doctor updates from Oracle Eye Hospital, Moradabad.",
  icons: {
    icon: "/uploads/logos/c4550579-1574-4a3b-8255-8c0bd6c690ee.png",
    shortcut: "/uploads/logos/c4550579-1574-4a3b-8255-8c0bd6c690ee.png",
    apple: "/uploads/logos/c4550579-1574-4a3b-8255-8c0bd6c690ee.png",
  },
};

export default async function Blog() {
  const posts = await getPosts("BLOG");

  const serializedPosts = posts.map((p) => ({
    id: p.id,
    slug: p.slug,
    title: p.title,
    subtitle: p.subtitle || "",
    category: p.category || "",
    publishedDate: p.publishedDate || "",
    readTime: p.readTime || "",
    excerpt: p.excerpt,
    body: p.body,
    image: p.image,
    createdAt: p.createdAt ? p.createdAt.toISOString() : null,
  }));

  return <BlogListClient posts={serializedPosts} />;
}
