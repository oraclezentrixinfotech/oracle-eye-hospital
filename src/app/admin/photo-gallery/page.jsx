import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/auth";
import PhotoClient from "./PhotoClient";
import { getAdminPage, parseAdminListQuery, withAdminSearch } from "@/lib/adminListQuery";

export const dynamic = "force-dynamic";
export const metadata = { title: "Photo Gallery — Admin | Oracle Eye Hospital" };

export default async function PhotoGalleryAdminPage({ searchParams = {} }) {
  if (!isAdmin()) redirect("/admin/login");

  const query = parseAdminListQuery(searchParams, {
    sortFields: ["image", "title", "status", "sortOrder"],
    defaultSort: "sortOrder",
    defaultDirection: "asc",
  });
  const where = withAdminSearch(undefined, query.search, ["title"]);
  const result = await getAdminPage(
    prisma.photo,
    query,
    where,
    { id: true, title: true, image: true, status: true, sortOrder: true, createdAt: true },
    query.sortKey === "sortOrder"
      ? [{ sortOrder: query.direction }, { createdAt: "desc" }, { id: "desc" }]
      : [{ [query.sortKey]: query.direction }, { id: "desc" }]
  );

  // Serialize dates for client component
  const rows = result.rows.map((p) => ({
    ...p,
    createdAt: p.createdAt ? p.createdAt.toISOString() : null,
  }));

  return (
    <PhotoClient
      rows={rows}
      serverPagination={result.pagination}
    />
  );
}
