import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

function resolvePublicOrigin(request: NextRequest): string {
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",", 1)[0]?.trim();
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",", 1)[0]?.trim();
  if (forwardedHost) {
    return `${forwardedProto || "https"}://${forwardedHost}`;
  }

  const host = request.headers.get("host")?.trim();
  if (host && !host.startsWith("0.0.0.0")) {
    const proto = forwardedProto || (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
    return `${proto}://${host}`;
  }

  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall through
    }
  }

  return request.nextUrl.origin;
}

function safeNextPath(raw: string | null, fallback: string): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return fallback;
  return raw;
}

export async function GET(request: NextRequest) {
  const origin = resolvePublicOrigin(request);
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash")?.trim();
  const type = searchParams.get("type")?.trim() as EmailOtpType | undefined;
  const code = searchParams.get("code")?.trim();
  const next = safeNextPath(searchParams.get("next"), "/reset-password");

  // 1. Recovery token_hash: forward to /reset-password WITHOUT consuming on GET
  //    so email security scanners/pre-fetchers cannot burn the one-time token.
  if (tokenHash && type === "recovery") {
    const target = new URL("/reset-password", origin);
    target.searchParams.set("token_hash", tokenHash);
    target.searchParams.set("type", "recovery");
    return NextResponse.redirect(target);
  }

  // 2. Other token_hash types (signup/email/magiclink/email_change)
  if (tokenHash && type) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (!error) {
      return NextResponse.redirect(new URL(safeNextPath(searchParams.get("next"), "/"), origin));
    }
    const failTarget = new URL("/login", origin);
    failTarget.searchParams.set("error", "link_invalid");
    return NextResponse.redirect(failTarget);
  }

  // 3. PKCE ?code=... flow (legacy / default Supabase reset template)
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      return NextResponse.redirect(new URL(next, origin));
    }

    const mismatchTarget = new URL("/reset-password", origin);
    mismatchTarget.searchParams.set("reason", "browser_mismatch");
    return NextResponse.redirect(mismatchTarget);
  }

  return NextResponse.redirect(new URL("/reset-password", origin));
}
