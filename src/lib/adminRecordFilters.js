import { withAdminSearch } from "@/lib/adminListQuery";

export function getAppointmentWhere(search, status) {
  const statusFilter = status && status !== "ALL" ? { status } : undefined;
  return withAdminSearch(statusFilter, search, ["name", "phone", "email", "doctor", "service"]);
}

export function getEnquiryWhere(search, readFilter) {
  const isRead = readFilter === "UNREAD" ? false : readFilter === "READ" ? true : undefined;
  const readCondition = isRead === undefined ? undefined : { isRead };
  return withAdminSearch(readCondition, search, ["name", "email", "phone", "subject", "message"]);
}
