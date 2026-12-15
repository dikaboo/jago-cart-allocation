import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const publicDuringMaintenance = new Set([
  "/maintenance",
  "/login",
  "/forgot-password",
  "/reset-password",
  "/auth/confirm",
]);

const BASE64_PREFIX = "base64-";

function decodeBase64Url(input: string): string {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  return atob(padded);
}

/**
 * Checks whether the request already carries a Supabase SSR session cookie whose
 * access_token is still valid for >2 minutes. When true (outside maintenance mode),
 * we can skip an extra network round-trip in Proxy because Server Components and
 * API routes perform their own cryptographic `supabase.auth.getUser()` verification.
 */
function hasFreshSupabaseAccessToken(cookies: Array<{ name: string; value: string }>): boolean {
  try {
    const authCookies = cookies.filter((c) => /^sb-.*-auth-token(?:\.\d+)?$/.test(c.name));
    if (authCookies.length === 0) return false;

    const exact = authCookies.find((c) => !/\.\d+$/.test(c.name));
    let combined = "";
    if (exact) {
      combined = exact.value;
    } else {
      combined = authCookies
        .slice()
        .sort((a, b) => {
          const idxA = Number(a.name.split(".").pop() ?? "0");
          const idxB = Number(b.name.split(".").pop() ?? "0");
          return idxA - idxB;
        })
        .map((c) => c.value)
        .join("");
    }

    if (!combined) return false;

    const jsonText = combined.startsWith(BASE64_PREFIX)
      ? decodeBase64Url(combined.slice(BASE64_PREFIX.length))
      : decodeURIComponent(combined);

    const parsed = JSON.parse(jsonText) as { expires_at?: unknown; access_token?: unknown };
    if (typeof parsed?.access_token !== "string" || typeof parsed?.expires_at !== "number") {
      return false;
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    return parsed.expires_at > nowSeconds + 120;
  } catch {
    return false;
  }
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isMaintenanceMode = process.env.MAINTENANCE_MODE === "true";
  const allCookies = request.cookies.getAll();
  const hasSupabaseCookie = allCookies.some((cookie) => cookie.name.startsWith("sb-"));

  if (!isMaintenanceMode) {
    if (pathname === "/login" && request.nextUrl.searchParams.get("maintenance") === "1") {
      const cleanLoginUrl = request.nextUrl.clone();
      cleanLoginUrl.searchParams.delete("maintenance");
      return NextResponse.redirect(cleanLoginUrl);
    }

    // Skip Proxy auth round-trip if visitor is unauthenticated OR token doesn't need refresh yet
    if (!hasSupabaseCookie || hasFreshSupabaseAccessToken(allCookies)) {
      return NextResponse.next({ request });
    }
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  const { data: authData } = await supabase.auth.getUser();

  if (!isMaintenanceMode) {
    return response;
  }

  if (pathname === "/login" && request.nextUrl.searchParams.get("maintenance") !== "1") {
    const loginUrl = request.nextUrl.clone();
    loginUrl.searchParams.set("maintenance", "1");
    const redirectResponse = NextResponse.redirect(loginUrl);
    response.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie));
    return redirectResponse;
  }

  if (publicDuringMaintenance.has(pathname)) {
    return response;
  }

  const allowedEmails = (process.env.MAINTENANCE_ALLOWED_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  const isAllowed = Boolean(authData.user?.email && allowedEmails.includes(authData.user.email.toLowerCase()));

  if (isAllowed) return response;

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Website sedang maintenance." }, { status: 503 });
  }

  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",", 1)[0]?.trim();
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",", 1)[0]?.trim();
  const publicOrigin = forwardedHost
    ? `${forwardedProto || "https"}://${forwardedHost}`
    : request.nextUrl.origin;

  return NextResponse.redirect(new URL("/maintenance", publicOrigin));
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|api/health|api/client-error|favicon.ico|icon.svg|opengraph-image|twitter-image|sw.js|offline.html|manifest.webmanifest|pwa-icon|maintenance|.*\\.(?:jpg|jpeg|png|svg|webp|ico)$).*)",
  ],
};
