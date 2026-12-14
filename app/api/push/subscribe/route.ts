import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { optionalTrimmedString, readJsonBody, sameOriginError } from "@/lib/http";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";
import { getVapidConfig } from "@/lib/web-push";

type SubscribeBody = {
  endpoint?: string;
  keys?: {
    p256dh?: string;
    auth?: string;
  };
};

export async function GET() {
  const vapid = getVapidConfig();
  if (!vapid) {
    return NextResponse.json(
      { configured: false, publicKey: null, subscribedCount: 0 },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) {
    return NextResponse.json(
      { configured: true, publicKey: vapid.publicKey, subscribedCount: 0 },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const { data: profile } = await supabase
    .from("users")
    .select("id")
    .eq("auth_user_id", authData.user.id)
    .maybeSingle();

  if (!profile) {
    return NextResponse.json(
      { configured: true, publicKey: vapid.publicKey, subscribedCount: 0 },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const { count, error } = await supabase
    .from("push_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", profile.id);

  // Keep configured=true when VAPID is active so UI shows exact setup status instead of vanishing
  if (error) {
    return NextResponse.json(
      {
        configured: true,
        publicKey: vapid.publicKey,
        dbReady: false,
        subscribedCount: 0,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    { configured: true, publicKey: vapid.publicKey, dbReady: true, subscribedCount: count ?? 0 },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const vapid = getVapidConfig();
  if (!vapid) {
    return NextResponse.json({ error: "Web Push belum dikonfigurasi di server." }, { status: 503 });
  }

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login berakhir." }, { status: 401 });
  }

  const rateLimited = enforceRateLimit({
    scope: "push-subscribe",
    identifier: `${authData.user.id}:${getClientIp(request)}`,
    limit: 15,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const { data: profile } = await supabase
    .from("users")
    .select("id, status")
    .eq("auth_user_id", authData.user.id)
    .maybeSingle();

  if (!profile || profile.status !== "ACTIVE") {
    return NextResponse.json({ error: "Akun belum aktif." }, { status: 403 });
  }

  const parsed = await readJsonBody<SubscribeBody>(request);
  if (!parsed.ok) return parsed.response;

  const endpoint = optionalTrimmedString(parsed.body.endpoint, 2048);
  const p256dh = optionalTrimmedString(parsed.body.keys?.p256dh, 256);
  const auth = optionalTrimmedString(parsed.body.keys?.auth, 128);

  if (!endpoint || !p256dh || !auth) {
    return NextResponse.json({ error: "Data langganan notifikasi tidak lengkap." }, { status: 400 });
  }

  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:") {
      return NextResponse.json({ error: "Endpoint push wajib menggunakan HTTPS." }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: "Endpoint push tidak valid." }, { status: 400 });
  }

  const userAgent = request.headers.get("user-agent")?.slice(0, 300) ?? null;

  const { error } = await supabase.from("push_subscriptions").upsert(
    {
      user_id: profile.id,
      endpoint,
      p256dh,
      auth,
      user_agent: userAgent,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "endpoint" },
  );

  if (error) {
    return NextResponse.json({ error: "Gagal menyimpan perangkat notifikasi." }, { status: 400 });
  }

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login berakhir." }, { status: 401 });
  }

  const rateLimited = enforceRateLimit({
    scope: "push-subscribe",
    identifier: `${authData.user.id}:${getClientIp(request)}`,
    limit: 15,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const { data: profile } = await supabase
    .from("users")
    .select("id")
    .eq("auth_user_id", authData.user.id)
    .maybeSingle();

  if (!profile) {
    return NextResponse.json({ error: "Profil tidak ditemukan." }, { status: 404 });
  }

  const parsed = await readJsonBody<{ endpoint?: string }>(request);
  if (!parsed.ok) return parsed.response;

  const endpoint = optionalTrimmedString(parsed.body.endpoint, 2048);
  if (!endpoint) {
    return NextResponse.json({ error: "Endpoint wajib diisi." }, { status: 400 });
  }

  await supabase
    .from("push_subscriptions")
    .delete()
    .eq("user_id", profile.id)
    .eq("endpoint", endpoint);

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
