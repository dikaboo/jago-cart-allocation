import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { optionalTrimmedString, readJsonBody, sameOriginError } from "@/lib/http";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";
import { getVapidConfig, sendWebPushNotification } from "@/lib/web-push";

type PublishAnnouncementBody = {
  title?: string;
  message?: string;
  tone?: "info" | "warning" | "urgent";
  sendPush?: boolean;
};

async function requireActiveAdmin() {
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) {
    return { error: NextResponse.json({ error: "Sesi login berakhir." }, { status: 401 }) };
  }

  const { data: profile } = await supabase
    .from("users")
    .select("id, role, status")
    .eq("auth_user_id", authData.user.id)
    .maybeSingle();

  if (!profile || profile.status !== "ACTIVE" || profile.role !== "ADMIN") {
    return { error: NextResponse.json({ error: "Hanya Admin yang dapat mengelola pengumuman." }, { status: 403 }) };
  }

  return { adminUserId: profile.id as string };
}

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const auth = await requireActiveAdmin();
  if ("error" in auth) return auth.error;

  const rateLimited = enforceRateLimit({
    scope: "announcements",
    identifier: `${auth.adminUserId}:${getClientIp(request)}`,
    limit: 12,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const parsed = await readJsonBody<PublishAnnouncementBody>(request);
  if (!parsed.ok) return parsed.response;

  const title = optionalTrimmedString(parsed.body.title, 120);
  const message = optionalTrimmedString(parsed.body.message, 600);
  const rawTone = parsed.body.tone;
  const tone: "info" | "warning" | "urgent" =
    rawTone === "warning" || rawTone === "urgent" ? rawTone : "info";
  const sendPush = Boolean(parsed.body.sendPush);

  if (!title || !message) {
    return NextResponse.json(
      { error: "Judul dan isi pengumuman wajib diisi." },
      { status: 400 },
    );
  }

  const admin = createAdminClient();

  // Keep only 1 clean active announcement banner at a time
  await admin
    .from("depot_announcements")
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq("is_active", true);

  const { data: inserted, error: insertError } = await admin
    .from("depot_announcements")
    .insert({
      title,
      message,
      tone,
      is_active: true,
      created_by: auth.adminUserId,
    })
    .select("id, title, message, tone, is_active, created_at")
    .single();

  if (insertError) {
    return NextResponse.json(
      { error: "Gagal menerbitkan pengumuman. Pastikan migrasi database 0041 sudah dijalankan." },
      { status: 500 },
    );
  }

  await admin.from("audit_logs").insert({
    actor_id: auth.adminUserId,
    action: "ANNOUNCEMENT_PUBLISHED",
    entity_type: "ANNOUNCEMENT",
    entity_id: inserted.id,
    new_value: { title, tone, sendPush },
    metadata: { source: "admin_dashboard" },
  });

  let pushSent = 0;
  let pushSkippedReason: string | null = null;

  if (sendPush) {
    const vapid = getVapidConfig();
    if (!vapid) {
      pushSkippedReason = "VAPID_NOT_CONFIGURED";
    } else {
      try {
        const { data: activeRiders } = await admin
          .from("users")
          .select("id")
          .eq("status", "ACTIVE")
          .in("role", ["REGULAR", "DAILY"]);

        const riderIds = (activeRiders ?? []).map((r) => r.id);
        if (riderIds.length > 0) {
          const { data: subs } = await admin
            .from("push_subscriptions")
            .select("id, endpoint, p256dh, auth")
            .in("user_id", riderIds);

          const expiredIds: string[] = [];
          const results = await Promise.all(
            (subs ?? []).map(async (sub) => {
              const res = await sendWebPushNotification(
                { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
                {
                  title: `Info Depot: ${title}`,
                  body: message.length > 180 ? `${message.slice(0, 177)}...` : message,
                  tag: `jago-announcement-${inserted.id}`,
                  url: "/",
                },
                vapid,
              );
              if (!res.ok && res.expired) expiredIds.push(sub.id);
              return res.ok;
            }),
          );
          pushSent = results.filter(Boolean).length;

          if (expiredIds.length > 0) {
            await admin.from("push_subscriptions").delete().in("id", expiredIds);
          }
        }
      } catch {
        pushSkippedReason = "PUSH_DELIVERY_PARTIAL";
      }
    }
  }

  return NextResponse.json(
    { ok: true, announcement: inserted, pushSent, pushSkippedReason },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const auth = await requireActiveAdmin();
  if ("error" in auth) return auth.error;

  const admin = createAdminClient();
  const { error } = await admin
    .from("depot_announcements")
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq("is_active", true);

  if (error) {
    return NextResponse.json({ error: "Gagal menonaktifkan pengumuman." }, { status: 500 });
  }

  await admin.from("audit_logs").insert({
    actor_id: auth.adminUserId,
    action: "ANNOUNCEMENT_CLEARED",
    entity_type: "ANNOUNCEMENT",
    metadata: { source: "admin_dashboard" },
  });

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
