import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET() {
  if (!isAdmin()) return unauthorized();

  const [doctorsList, allPages] = await Promise.all([
    prisma.doctor.findMany({
      where: { active: true },
      select: { id: true, name: true, role: true, qualification: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.seoPage.findMany({
      where: { status: "published" },
      select: { id: true, slug: true, h1Title: true },
      orderBy: { h1Title: "asc" },
    }),
  ]);

  return NextResponse.json(
    { doctorsList, allPages },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
