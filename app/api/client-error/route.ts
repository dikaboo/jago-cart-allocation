import { NextResponse } from "next/server";
import { optionalTrimmedString, readJsonBody, sameOriginError } from "@/lib/http";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";

type ClientErrorPayload = {
  message?: string;
  digest?: string;
  path?: string;
  source?: string;
};

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const ip = getClientIp(request);
  const rateLimited = enforceRateLimit({
    scope: "client-error",
    identifier: ip,
    limit: 10,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const parsed = await readJsonBody<ClientErrorPayload>(request);
  if (!parsed.ok) return parsed.response;

  const message = optionalTrimmedString(parsed.body.message, 300) || "Unknown client error";
  const digest = optionalTrimmedString(parsed.body.digest, 120) || null;
  const path = optionalTrimmedString(parsed.body.path, 200) || "/";
  const source = optionalTrimmedString(parsed.body.source, 40) || "error-boundary";
  const userAgent = request.headers.get("user-agent")?.slice(0, 180) ?? "unknown";

  console.error(
    "[CLIENT_ERROR]",
    JSON.stringify({
      at: new Date().toISOString(),
      source,
      path,
      digest,
      message,
      userAgent,
    }),
  );

  return NextResponse.json({ ok: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
}
