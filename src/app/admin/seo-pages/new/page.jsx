import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/auth";
import SeoPageForm from "../components/SeoPageForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Add New SEO Page — Admin | Oracle Eye Hospital" };

export default async function NewSeoPage() {
  if (!isAdmin()) redirect("/admin/login");

  const doctors = await prisma.doctor.findMany({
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
  });

  return <SeoPageForm doctorsList={doctors} />;
}
