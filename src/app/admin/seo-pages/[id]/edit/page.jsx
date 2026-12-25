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

  const [page, doctors] = await Promise.all([
    prisma.seoPage.findUnique({
      where: { id },
      select: {
        id: true,
        slug: true,
        status: true,
        noindex: true,
        metaTitle: true,
        metaDescription: true,
        keywords: true,
        canonicalUrl: true,
        ogImage: true,
        heroBadge: true,
        h1Title: true,
        heroSubtitle: true,
        heroImage: true,
        heroChips: true,
        ctaPrimaryText: true,
        ctaPrimaryLink: true,
        ctaPhone: true,
        sections: true,
        doctorIds: true,
        faqs: true,
        customSchema: true,
        schemaJson: true,
        schemaUpdatedAt: true,
        relatedIds: true,
        customLinks: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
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
  ]);

  if (!page) notFound();

  // Serialize page dates
  const serialized = {
    ...page,
    createdAt: page.createdAt ? page.createdAt.toISOString() : null,
    updatedAt: page.updatedAt ? page.updatedAt.toISOString() : null,
    schemaUpdatedAt: page.schemaUpdatedAt ? page.schemaUpdatedAt.toISOString() : null,
  };

  return <SeoPageForm initialData={serialized} doctorsList={doctors} />;
}
