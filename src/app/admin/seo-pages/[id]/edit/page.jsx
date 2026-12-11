import { redirect, notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/auth";
import SeoPageForm from "../../components/SeoPageForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit SEO Page — Admin | Oracle Eye Hospital" };

export default async function EditSeoPage({ params }) {
  if (!isAdmin()) redirect("/admin/login");

  const id = parseInt(params?.id, 10);
  if (isNaN(id)) notFound();

  const [page, doctors, allPages] = await Promise.all([
    prisma.seoPage.findUnique({ where: { id } }),
    prisma.doctor.findMany({
      where: { active: true },
      select: {
        id: true,
        name: true,
        role: true,
        qualification: true,
        image: true,
        badgeText: true,
      },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    }),
    prisma.seoPage.findMany({
      where: { status: "published" },
      select: { id: true, slug: true, h1Title: true, metaTitle: true },
      orderBy: { h1Title: "asc" },
    }),
  ]);

  if (!page) notFound();

  // Serialize page dates
  const serialized = {
    ...page,
    createdAt: page.createdAt ? page.createdAt.toISOString() : null,
    updatedAt: page.updatedAt ? page.updatedAt.toISOString() : null,
  };

  return <SeoPageForm initialData={serialized} doctorsList={doctors} allPages={allPages} />;
}
