import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/auth";
import AdminPanel from "./AdminPanel";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  if (!isAdmin()) redirect("/admin/login");

  const [result] = await prisma.$queryRaw`
    SELECT
      (SELECT COUNT(*)::int FROM "Appointment") AS appointments,
      (SELECT COUNT(*)::int FROM "Enquiry") AS enquiries,
      (SELECT COUNT(*)::int FROM "Post" WHERE type = 'NEWS') AS news,
      (SELECT COUNT(*)::int FROM "Post" WHERE type = 'BLOG') AS blogs,
      (SELECT COUNT(*)::int FROM "Post" WHERE type = 'BLOG' AND published = true) AS "blogsPublished",
      (SELECT COUNT(*)::int FROM "Photo") AS photos,
      (SELECT COUNT(*)::int FROM "Video") AS videos,
      (SELECT COUNT(*)::int FROM seo_pages) AS "seoPages",
      (SELECT COUNT(*)::int FROM seo_pages WHERE status = 'published') AS "seoPagesPublished"
  `;
  const counts = {
    appointments: result.appointments,
    enquiries: result.enquiries,
    news: result.news,
    blogs: result.blogs,
    blogsPublished: result.blogsPublished,
    photos: result.photos,
    videos: result.videos,
    seoPages: result.seoPages,
    seoPagesPublished: result.seoPagesPublished,
  };

  return <AdminPanel counts={counts} />;
}
