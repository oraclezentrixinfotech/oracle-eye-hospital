import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET() {
  if (!isAdmin()) return unauthorized();

  const rows = await prisma.appointment.findMany({
    orderBy: { createdAt: "desc" },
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

  return NextResponse.json({ rows }, { headers: { "Cache-Control": "private, no-store" } });
}
