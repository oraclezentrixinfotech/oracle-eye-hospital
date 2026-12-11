import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/auth";
import VideoClient from "./VideoClient";
import { getAdminPage, parseAdminListQuery, withAdminSearch } from "@/lib/adminListQuery";

export const dynamic = "force-dynamic";
export const metadata = { title: "Video Gallery — Admin | Oracle Eye Hospital" };

export default async function VideoGalleryAdminPage({ searchParams = {} }) {
  if (!isAdmin()) redirect("/admin/login");

  const query = parseAdminListQuery(searchParams, {
    sortFields: ["title", "url", "active", "sortOrder"],
    defaultSort: "sortOrder",
    defaultDirection: "asc",
  });
  const where = withAdminSearch(undefined, query.search, ["title", "url"]);
  const result = await getAdminPage(
    prisma.video,
    query,
    where,
    { id: true, title: true, url: true, active: true, sortOrder: true, createdAt: true, updatedAt: true },
    query.sortKey === "sortOrder"
      ? [{ sortOrder: query.direction }, { createdAt: "desc" }, { id: "desc" }]
      : [{ [query.sortKey]: query.direction }, { id: "desc" }]
  );

  // Serialize dates for client component
  const rows = result.rows.map((v) => ({
    ...v,
    createdAt: v.createdAt ? v.createdAt.toISOString() : null,
    updatedAt: v.updatedAt ? v.updatedAt.toISOString() : null,
  }));

  return (
    <VideoClient
      rows={rows}
      serverPagination={result.pagination}
    />
  );
}
