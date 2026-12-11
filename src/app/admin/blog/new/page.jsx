import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/auth";
import BlogPostForm from "../components/BlogPostForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Add New Blog Post — Admin | Oracle Eye Hospital" };

export default function NewBlogPostPage() {
  if (!isAdmin()) redirect("/admin/login");

  return <BlogPostForm />;
}
