import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isValidBearerSecret } from "@/lib/cron-auth";
import {
  planDueReminders,
  type ReminderAllocationInput,
  type ReminderCycleInput,
  type ReminderReplacementInput,
  type ReminderUserInput,
} from "@/lib/push-reminders";
import { getVapidConfig, sendWebPushNotification } from "@/lib/web-push";

type SubscriptionRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

type LogRow = {
  user_id: string;
  reminder_kind: string;
  target_timestamp: string;
};

async function handleDispatch(request: Request) {
  if (!isValidBearerSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const vapid = getVapidConfig();
  if (!vapid) {
    return NextResponse.json(
      { ok: true, skipped: "VAPID_NOT_CONFIGURED", sent: 0 },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const supabase = createAdminClient();
  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso);

  const { data: cycleData, error: cycleError } = await supabase
    .from("allocation_cycles")
    .select("id, allocation_date, status, regular_start, regular_end, daily_start, daily_end")
    .neq("status", "FINAL")
    .gt("finalization_time", nowIso)
    .order("allocation_date", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (cycleError) {
    console.error("Push reminder cycle query failed", cycleError.message);
    return NextResponse.json({ error: "Gagal membaca jadwal siklus." }, { status: 500 });
  }

  const cycle = (cycleData ?? null) as ReminderCycleInput | null;
  if (!cycle) {
    return NextResponse.json(
      { ok: true, skipped: "NO_ACTIVE_CYCLE", sent: 0 },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const [
    { data: usersData, error: usersErr },
    { data: cartsData, error: cartsErr },
    { data: allocsData, error: allocsErr },
    { data: replData, error: replErr },
    { data: subsData, error: subsErr },
    { data: logsData, error: logsErr },
    { data: offDaysData },
  ] = await Promise.all([
    supabase.from("users").select("id, name, role, status").eq("status", "ACTIVE"),
    supabase.from("carts").select("id, status"),
    supabase
      .from("allocations")
      .select("user_id, cart_id, status, affected_at")
      .eq("allocation_cycle_id", cycle.id)
      .in("status", ["ALLOCATED", "FINAL"]),
    supabase
      .from("replacement_sessions")
      .select("id, user_id, status, replacement_start, replacement_end")
      .eq("allocation_cycle_id", cycle.id)
      .eq("status", "OPEN"),
    supabase.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth"),
    supabase
      .from("push_notification_logs")
      .select("user_id, reminder_kind, target_timestamp")
      .eq("allocation_cycle_id", cycle.id),
    supabase
      .from("rider_off_days")
      .select("user_id")
      .eq("allocation_cycle_id", cycle.id),
  ]);

  if (subsErr || logsErr) {
    // Graceful skip if migration 0038 has not been applied yet
    return NextResponse.json(
      { ok: true, skipped: "PUSH_TABLES_NOT_READY", sent: 0 },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  if (usersErr || cartsErr || allocsErr || replErr) {
    console.error("Push reminder data query failed", usersErr ?? cartsErr ?? allocsErr ?? replErr);
    return NextResponse.json({ error: "Gagal memuat data pengingat." }, { status: 500 });
  }

  const allocations = (allocsData ?? []) as ReminderAllocationInput[];
  const activeAllocatedCartIds = new Set(
    allocations.filter((a) => !a.affected_at).map((a) => a.cart_id),
  );
  const availableCartCount = (cartsData ?? []).filter(
    (c) => c.status === "ACTIVE" && !activeAllocatedCartIds.has(c.id),
  ).length;

  const offDayUserIds = new Set(((offDaysData ?? []) as Array<{ user_id: string }>).map((row) => row.user_id));
  const eligibleUsers = ((usersData ?? []) as ReminderUserInput[]).filter((u) => !offDayUserIds.has(u.id));

  const due = planDueReminders({
    nowMs,
    cycle,
    users: eligibleUsers,
    allocations,
    replacementSessions: (replData ?? []) as ReminderReplacementInput[],
    availableCartCount,
  });

  if (!due.length) {
    return NextResponse.json({ ok: true, evaluated: 0, sent: 0 }, { headers: { "Cache-Control": "no-store" } });
  }

  const sentSet = new Set(
    ((logsData ?? []) as LogRow[]).map(
      (log) => `${log.user_id}|${log.reminder_kind}|${new Date(log.target_timestamp).toISOString()}`,
    ),
  );

  const subsByUser = new Map<string, SubscriptionRow[]>();
  for (const sub of (subsData ?? []) as SubscriptionRow[]) {
    const list = subsByUser.get(sub.user_id) ?? [];
    list.push(sub);
    subsByUser.set(sub.user_id, list);
  }

  const pendingReminders = due.filter((item) => {
    const key = `${item.userId}|${item.kind}|${new Date(item.targetTimestamp).toISOString()}`;
    return !sentSet.has(key) && (subsByUser.get(item.userId)?.length ?? 0) > 0;
  });

  let sentUsers = 0;
  const expiredSubIds: string[] = [];

  await Promise.all(
    pendingReminders.map(async (reminder) => {
      const userSubs = subsByUser.get(reminder.userId) ?? [];
      let deliveredAny = false;

      await Promise.all(
        userSubs.map(async (sub) => {
          const res = await sendWebPushNotification(
            { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
            {
              title: reminder.title,
              body: reminder.body,
              tag: reminder.tag,
              url: "/",
            },
            vapid,
          );
          if (res.ok) deliveredAny = true;
          else if (res.expired) expiredSubIds.push(sub.id);
        }),
      );

      if (deliveredAny) {
        sentUsers += 1;
        await supabase.from("push_notification_logs").upsert(
          {
            allocation_cycle_id: reminder.cycleId,
            user_id: reminder.userId,
            reminder_kind: reminder.kind,
            target_timestamp: reminder.targetTimestamp,
          },
          { onConflict: "allocation_cycle_id,user_id,reminder_kind,target_timestamp", ignoreDuplicates: true },
        );
      }
    }),
  );

  if (expiredSubIds.length) {
    await supabase.from("push_subscriptions").delete().in("id", expiredSubIds);
  }

  return NextResponse.json(
    {
      ok: true,
      evaluated: due.length,
      attemptedUsers: pendingReminders.length,
      sentUsers,
      prunedSubscriptions: expiredSubIds.length,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(request: Request) {
  return handleDispatch(request);
}

export async function POST(request: Request) {
  return handleDispatch(request);
}
