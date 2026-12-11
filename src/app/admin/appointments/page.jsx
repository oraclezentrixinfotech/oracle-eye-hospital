import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/auth";
import {
  getAdminPaginationState,
  getAdminQueryParam,
  parseAdminListQuery,
} from "@/lib/adminListQuery";
import { getAppointmentWhere } from "@/lib/adminRecordFilters";
import AppointmentsClient from "./AppointmentsClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Appointments — Admin | Oracle Eye Hospital" };

const SORT_FIELDS = ["createdAt", "name", "preferredDate"];
const STATUS_OPTIONS = ["PENDING", "CONFIRMED", "COMPLETED", "CANCELLED"];

export default async function AppointmentsAdminPage({ searchParams = {} }) {
  if (!isAdmin()) redirect("/admin/login");

  const query = parseAdminListQuery(searchParams, {
    sortFields: SORT_FIELDS,
    defaultSort: "createdAt",
  });
  const requestedStatus = getAdminQueryParam(searchParams, "status");
  const statusFilter = STATUS_OPTIONS.includes(requestedStatus) ? requestedStatus : "ALL";
  const where = getAppointmentWhere(query.search, statusFilter);
  const [statusGroups, matchingCount, initialAppointments] = await Promise.all([
    prisma.appointment.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
    query.search ? prisma.appointment.count({ where }) : Promise.resolve(null),
    prisma.appointment.findMany({
      where,
      orderBy: [{ [query.sortKey]: query.direction }, { id: "desc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        doctor: true,
        service: true,
        preferredDate: true,
        status: true,
        message: true,
        createdAt: true,
      },
    }),
  ]);
  const statusCounts = Object.fromEntries(
    statusGroups.map((group) => [group.status, group._count._all]),
  );
  const total = query.search
    ? matchingCount
    : statusFilter === "ALL"
      ? statusGroups.reduce((sum, group) => sum + group._count._all, 0)
      : statusCounts[statusFilter] || 0;
  const pagination = {
    ...getAdminPaginationState(query, total),
    statusFilter,
  };
  const appointments = pagination.page === query.page
    ? initialAppointments
    : await prisma.appointment.findMany({
        where,
        orderBy: [{ [query.sortKey]: query.direction }, { id: "desc" }],
        skip: (pagination.page - 1) * pagination.pageSize,
        take: pagination.pageSize,
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
          doctor: true,
          service: true,
          preferredDate: true,
          status: true,
          message: true,
          createdAt: true,
        },
      });

  const rows = appointments.map((a) => ({
    ...a,
    createdAt: a.createdAt ? a.createdAt.toISOString() : null,
    preferredDate: a.preferredDate ? a.preferredDate.toISOString() : null,
  }));

  return (
    <AppointmentsClient
      initialRows={rows}
      pagination={pagination}
      statusCounts={statusCounts}
    />
  );
}
