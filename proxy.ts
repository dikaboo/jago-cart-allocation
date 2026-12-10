import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const publicDuringMaintenance = new Set(["/maintenance", "/login", "/forgot-password", "/reset-password", "/auth/confirm"]);

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isMaintenanceMode = process.env.MAINTENANCE_MODE === "true";
  const hasSupabaseCookie = request.cookies.getAll().some((cookie) => cookie.name.startsWith("sb-"));

  // Fast path: unauthenticated visitors outside maintenance mode have no SSR
  // session cookie to refresh, avoiding an unnecessary Auth round-trip & CPU.
  if (!isMaintenanceMode && !hasSupabaseCookie) {
    if (pathname === "/login" && request.nextUrl.searchParams.get("maintenance") === "1") {
      const cleanLoginUrl = request.nextUrl.clone();
      cleanLoginUrl.searchParams.delete("maintenance");
      return NextResponse.redirect(cleanLoginUrl);
    }
    return NextResponse.next({ request });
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

  // Always call getUser(), including outside maintenance mode, so Supabase
  // can refresh the SSR session cookie before the request continues.
  if (process.env.MAINTENANCE_MODE !== "true") {
    // Remove the notice flag from old/bookmarked maintenance login URLs after
    // maintenance has been disabled.
    if (pathname === "/login" && request.nextUrl.searchParams.get("maintenance") === "1") {
      const cleanLoginUrl = request.nextUrl.clone();
      cleanLoginUrl.searchParams.delete("maintenance");
      const redirectResponse = NextResponse.redirect(cleanLoginUrl);
      response.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie));
      return redirectResponse;
    }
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

  return NextResponse.redirect(new URL("/maintenance", request.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|sw.js|manifest.webmanifest|pwa-icon|maintenance).*)"],
};
