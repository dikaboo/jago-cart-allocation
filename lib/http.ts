import { NextResponse } from "next/server";

const DEFAULT_JSON_BODY_LIMIT = 16 * 1024;

type JsonBodyResult<T> =
  | { ok: true; body: T }
  | { ok: false; response: NextResponse };

export async function readJsonBody<T>(
  request: Request,
  maxBytes = DEFAULT_JSON_BODY_LIMIT,
): Promise<JsonBodyResult<T>> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const parsedLength = Number(contentLength);
    if (!Number.isFinite(parsedLength) || parsedLength < 0) {
      return { ok: false, response: invalidRequestResponse() };
    }
    if (parsedLength > maxBytes) {
      return { ok: false, response: bodyTooLargeResponse() };
    }
  }

  let rawBody: string | null;
  try {
    rawBody = await readBoundedText(request, maxBytes);
  } catch {
    return { ok: false, response: invalidRequestResponse() };
  }

  if (rawBody === null) {
    return { ok: false, response: bodyTooLargeResponse() };
  }

  try {
    const parsed = JSON.parse(rawBody) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, response: invalidRequestResponse() };
    }
    return { ok: true, body: parsed as T };
  } catch {
    return { ok: false, response: invalidRequestResponse() };
  }
}

export function sameOriginError(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return null;

  try {
    const requestUrl = new URL(request.url);
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",", 1)[0]?.trim();
    const forwardedHost = request.headers.get("x-forwarded-host")?.split(",", 1)[0]?.trim();
    const expectedOrigin = `${forwardedProto || requestUrl.protocol.replace(":", "")}://${forwardedHost || request.headers.get("host") || requestUrl.host}`;

    if (new URL(origin).origin !== expectedOrigin) {
      return NextResponse.json({ error: "Request origin tidak valid." }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ error: "Request origin tidak valid." }, { status: 403 });
  }

  return null;
}

export function optionalTrimmedString(value: unknown, maxLength: number) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") return null;

  const normalized = value.trim();
  return normalized.length <= maxLength ? normalized : null;
}

function invalidRequestResponse() {
  return NextResponse.json({ error: "Request tidak valid." }, { status: 400 });
}

function bodyTooLargeResponse() {
  return NextResponse.json({ error: "Request terlalu besar." }, { status: 413 });
}

async function readBoundedText(request: Request, maxBytes: number) {
  if (!request.body) return "";

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }

    chunks.push(decoder.decode());
    return chunks.join("");
  } finally {
    reader.releaseLock();
  }
}
