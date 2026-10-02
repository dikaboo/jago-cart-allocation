import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const publicDuringMaintenance = new Set(["/maintenance", "/login"]);

export async function middleware(request: NextRequest) {
  if (process.env.MAINTENANCE_MODE !== "true") {
    return NextResponse.next();
  }

  const pathname = request.nextUrl.pathname;
  if (pathname === "/login" && request.nextUrl.searchParams.get("maintenance") !== "1") {
    const loginUrl = request.nextUrl.clone();
    loginUrl.searchParams.set("maintenance", "1");
    return NextResponse.redirect(loginUrl);
  }

  if (publicDuringMaintenance.has(pathname)) {
    return NextResponse.next();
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
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|maintenance).*)"],
};
