import { NextResponse } from "next/server";

export function sanitizeErrorMessage(message) {
  return String(message || "Unknown error")
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[REDACTED_DATABASE_URL]")
    .slice(0, 600);
}

export function handleInternalLinkApiError(routeLabel, error, fallbackMessage) {
  console.error(`${routeLabel} error:`, {
    name: error?.name || null,
    code: error?.code || null,
    meta: error?.meta || null,
    message: sanitizeErrorMessage(error?.message),
  });

  if (error?.code === "P2021" || error?.code === "P2022") {
    return NextResponse.json(
      {
        error:
          "Internal linking database tables or columns are missing in this environment. Run `npx prisma migrate deploy` against this database.",
        code: error.code,
      },
      { status: 503 }
    );
  }

  if (error?.code === "P1001" || error?.code === "P1002") {
    return NextResponse.json(
      {
        error: "Database connection timed out. Please retry in a moment.",
        code: error.code,
      },
      { status: 503 }
    );
  }

  return NextResponse.json({ error: fallbackMessage }, { status: 500 });
}
