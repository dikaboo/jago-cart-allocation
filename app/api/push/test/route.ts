import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { sameOriginError } from "@/lib/http";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";
import { getVapidConfig, sendWebPushNotification } from "@/lib/web-push";

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const vapid = getVapidConfig();
  if (!vapid) {
    return NextResponse.json({ error: "Kunci VAPID Web Push belum diatur." }, { status: 503 });
  }

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login berakhir." }, { status: 401 });
  }

  const rateLimited = enforceRateLimit({
    scope: "push-test",
    identifier: `${authData.user.id}:${getClientIp(request)}`,
    limit: 8,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const { data: profile } = await supabase
    .from("users")
    .select("id, name, role, status")
    .eq("auth_user_id", authData.user.id)
    .maybeSingle();

  if (!profile || profile.status !== "ACTIVE" || profile.role !== "ADMIN") {
    return NextResponse.json({ error: "Tes notifikasi hanya tersedia untuk Admin aktif." }, { status: 403 });
  }

  const { data: subs, error } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", profile.id);

  if (error || !subs?.length) {
    return NextResponse.json(
      { error: "Belum ada perangkat yang mengaktifkan pengingat di akun ini." },
      { status: 400 },
    );
  }

  let delivered = 0;
  const expiredIds: string[] = [];

  await Promise.all(
    subs.map(async (sub) => {
      const res = await sendWebPushNotification(
        { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
        {
          title: `Halo ${profile.name}, pengingat Jago Cart aktif!`,
          body: "Notifikasi akan otomatis berbunyi 5 menit sebelum sesi buka dan 5 menit sebelum tutup.",
          tag: "jago-cart-test",
          url: "/",
        },
        vapid,
      );
      if (res.ok) delivered += 1;
      else if (res.expired) expiredIds.push(sub.id);
    }),
  );

  if (expiredIds.length) {
    await supabase.from("push_subscriptions").delete().in("id", expiredIds);
  }

  if (delivered === 0) {
    return NextResponse.json(
      { error: "Notifikasi gagal dikirim ke perangkat. Coba aktifkan ulang pengingat di perangkat ini." },
      { status: 502 },
    );
  }

  return NextResponse.json({ ok: true, delivered }, { headers: { "Cache-Control": "no-store" } });
}
