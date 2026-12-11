import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/auth";
import SeoPageListClient from "./SeoPageListClient";
import {
  getAdminPage,
  parseAdminListQuery,
  withAdminSearch,
} from "@/lib/adminListQuery";

export const dynamic = "force-dynamic";
export const metadata = { title: "Manage SEO Pages — Admin | Oracle Eye Hospital" };

const SORT_FIELDS = ["h1Title", "slug", "status", "createdAt"];

export default async function AdminSeoPagesPage({ searchParams = {} }) {
  if (!isAdmin()) redirect("/admin/login");

  const query = parseAdminListQuery(searchParams, {
    sortFields: SORT_FIELDS,
    defaultSort: "createdAt",
  });
  const where = withAdminSearch(
    undefined,
    query.search,
    ["h1Title", "slug", "metaTitle", "keywords", "heroBadge"],
  );
  const list = await getAdminPage(
    prisma.seoPage,
    query,
    where,
    {
      id: true,
      slug: true,
      status: true,
      h1Title: true,
      heroBadge: true,
      heroImage: true,
      createdAt: true,
    },
    [{ [query.sortKey]: query.direction }, { id: "desc" }],
  );

  const rows = list.rows.map((p) => ({
    ...p,
    createdAt: p.createdAt ? p.createdAt.toISOString() : null,
    updatedAt: p.updatedAt ? p.updatedAt.toISOString() : null,
  }));

  return (
    <SeoPageListClient
      rows={rows}
      serverPagination={list.pagination}
    />
  );
}
