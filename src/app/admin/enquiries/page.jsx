import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/auth";
import {
  getAdminPaginationState,
  getAdminQueryParam,
  parseAdminListQuery,
} from "@/lib/adminListQuery";
import { getEnquiryWhere } from "@/lib/adminRecordFilters";
import EnquiriesClient from "./EnquiriesClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Contact Messages — Admin | Oracle Eye Hospital" };

const SORT_FIELDS = ["createdAt", "name", "subject"];
const READ_FILTERS = ["ALL", "UNREAD", "READ"];

export default async function EnquiriesAdminPage({ searchParams = {} }) {
  if (!isAdmin()) redirect("/admin/login");

  const query = parseAdminListQuery(searchParams, {
    sortFields: SORT_FIELDS,
    defaultSort: "createdAt",
  });
  const requestedFilter = getAdminQueryParam(searchParams, "status");
  const filter = READ_FILTERS.includes(requestedFilter) ? requestedFilter : "ALL";
  const where = getEnquiryWhere(query.search, filter);
  const [readGroups, matchingCount, initialEnquiries] = await Promise.all([
    prisma.enquiry.groupBy({
      by: ["isRead"],
      _count: { _all: true },
    }),
    query.search ? prisma.enquiry.count({ where }) : Promise.resolve(null),
    prisma.enquiry.findMany({
      where,
      orderBy: [{ [query.sortKey]: query.direction }, { id: "desc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        subject: true,
        message: true,
        isRead: true,
        createdAt: true,
      },
    }),
  ]);
  const readCounts = Object.fromEntries(
    readGroups.map((group) => [group.isRead ? "READ" : "UNREAD", group._count._all]),
  );
  const total = query.search
    ? matchingCount
    : filter === "ALL"
      ? readGroups.reduce((sum, group) => sum + group._count._all, 0)
      : readCounts[filter] || 0;
  const pagination = {
    ...getAdminPaginationState(query, total),
    statusFilter: filter,
  };
  const enquiries = pagination.page === query.page
    ? initialEnquiries
    : await prisma.enquiry.findMany({
        where,
        orderBy: [{ [query.sortKey]: query.direction }, { id: "desc" }],
        skip: (pagination.page - 1) * pagination.pageSize,
        take: pagination.pageSize,
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
          subject: true,
          message: true,
          isRead: true,
          createdAt: true,
        },
      });

  const rows = enquiries.map((e) => ({
    ...e,
    createdAt: e.createdAt ? e.createdAt.toISOString() : null,
  }));

  return (
    <EnquiriesClient
      initialRows={rows}
      pagination={pagination}
      readCounts={readCounts}
    />
  );
}
