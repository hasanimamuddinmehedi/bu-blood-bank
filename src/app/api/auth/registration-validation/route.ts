import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  hasSameOriginRequest,
  readLimitedJsonBody,
} from "@/lib/firebase/request-security";
import { requireFirebaseAppCheck } from "@/lib/firebase/app-check";

const registrationPreflightSchema = z.object({
  email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
  memberType: z.enum(["student", "faculty", "staff", "alumni"]),
});

export async function POST(request: NextRequest) {
  if (!hasSameOriginRequest(request)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const appCheckError = await requireFirebaseAppCheck(request);
  if (appCheckError) return appCheckError;

  let body: unknown;
  try {
    body = await readLimitedJsonBody(request, 4 * 1024);
  } catch (error) {
    const status = error instanceof RangeError ? 413 : 400;
    return NextResponse.json(
      { error: status === 413 ? "request_too_large" : "invalid_request" },
      { status },
    );
  }
  const parsed = registrationPreflightSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_registration" }, { status: 400 });
  }

  return NextResponse.json({ status: "valid" }, {
    headers: { "cache-control": "no-store" },
  });
}
