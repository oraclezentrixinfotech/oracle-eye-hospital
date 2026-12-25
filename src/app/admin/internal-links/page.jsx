import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/auth";
import InternalLinksManager from "./InternalLinksManager";

export const dynamic = "force-dynamic";
export const metadata = { title: "Internal Linking Manager — Admin | Oracle Eye Hospital" };

export default function InternalLinksPage() {
  if (!isAdmin()) redirect("/admin/login");
  return <InternalLinksManager />;
}
