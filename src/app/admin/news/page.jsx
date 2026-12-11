import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/auth";
import PostManager from "../components/PostManager";
import { getAdminPage, parseAdminListQuery, withAdminSearch } from "@/lib/adminListQuery";

export const dynamic = "force-dynamic";
export const metadata = { title: "Manage News — Admin | Oracle Eye Hospital" };

export default async function AdminNewsPage({ searchParams = {} }) {
  if (!isAdmin()) redirect("/admin/login");

  const query = parseAdminListQuery(searchParams, {
    sortFields: ["title", "slug", "published", "createdAt"],
    defaultSort: "createdAt",
  });
  const where = withAdminSearch({ type: "NEWS" }, query.search, ["title", "slug", "excerpt"]);
  const result = await getAdminPage(
    prisma.post,
    query,
    where,
    { id: true, title: true, slug: true, image: true, published: true, createdAt: true },
    [{ [query.sortKey]: query.direction }, { id: "desc" }]
  );

  const rows = result.rows.map((p) => ({
    ...p,
    createdAt: p.createdAt ? p.createdAt.toISOString() : null,
  }));

  return (
    <PostManager
      type="NEWS"
      rows={rows}
      serverPagination={result.pagination}
    />
  );
}
