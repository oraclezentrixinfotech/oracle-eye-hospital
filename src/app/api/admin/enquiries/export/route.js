import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET() {
  if (!isAdmin()) return unauthorized();

  const rows = await prisma.enquiry.findMany({
    orderBy: { createdAt: "desc" },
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

  return NextResponse.json({ rows }, { headers: { "Cache-Control": "private, no-store" } });
}
