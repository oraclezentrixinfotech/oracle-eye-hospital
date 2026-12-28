import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

export function sanitizeErrorMessage(message) {
  return String(message || "Unknown error")
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[REDACTED_DATABASE_URL]")
    .replace(/\b(?:password|passwd|pwd|secret|token)=[^\s&;"']+/gi, "[REDACTED]")
    .slice(0, 600);
}

export function handleInternalLinkApiError(routeLabel, error, fallbackMessage) {
  const requestId = randomUUID().slice(0, 8);
  const code = error?.code || null;

  console.error(`[${requestId}] ${routeLabel} error:`, {
    requestId,
    operation: routeLabel,
    name: error?.name || null,
    code,
    meta: error?.meta || null,
    message: sanitizeErrorMessage(error?.message),
  });

  if (code === "P2021" || code === "P2022") {
    return NextResponse.json(
      {
        error:
          "Internal linking database tables or columns are missing in this environment. Run `npx prisma migrate deploy` against this database.",
        code,
        requestId,
      },
      { status: 503 }
    );
  }

  if (code === "P1001" || code === "P1002" || code === "P2024" || code === "P2028") {
    return NextResponse.json(
      {
        error: "Database connection or pool timed out. Please retry in a moment.",
        code,
        requestId,
      },
      { status: 503 }
    );
  }

  return NextResponse.json(
    {
      error: `${fallbackMessage} (Ref: ${requestId})`,
      code,
      requestId,
    },
    { status: 500 }
  );
}
