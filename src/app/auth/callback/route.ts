import { NextResponse, type NextRequest } from "next/server";

function safeInternalPath(path: string | null) {
  return path?.startsWith("/") &&
    !path.startsWith("//") &&
    !path.includes("\\") &&
    !path.includes("\r") &&
    !path.includes("\n")
    ? path
    : "/auth/verified";
}

export async function GET(request: NextRequest) {
  return NextResponse.redirect(
    new URL(safeInternalPath(request.nextUrl.searchParams.get("next")), request.url),
  );
}
