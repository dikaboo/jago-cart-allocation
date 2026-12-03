export type ReminderKind =
  | "REGULAR_OPEN_5M"
  | "REGULAR_CLOSE_5M"
  | "REPLACEMENT_OPEN_5M"
  | "REPLACEMENT_CLOSE_5M"
  | "DAILY_OPEN_5M"
  | "DAILY_CLOSE_5M";

export type ReminderCycleInput = {
  id: string;
  allocation_date: string;
  status: "REGULAR_OPEN" | "TRANSITION" | "DAILY_OPEN" | "FINAL";
  regular_start: string;
  regular_end: string;
  daily_start: string;
  daily_end: string;
};

export type ReminderUserInput = {
  id: string;
  name: string;
  role: "REGULAR" | "DAILY" | "ADMIN";
  status: "ACTIVE" | "INACTIVE" | "PENDING";
};

export type ReminderAllocationInput = {
  user_id: string;
  cart_id: string;
  status: "ALLOCATED" | "FINAL";
  affected_at?: string | null;
};

export type ReminderReplacementInput = {
  id: string;
  user_id: string;
  status: "OPEN" | "COMPLETED" | "EXPIRED" | "CANCELLED";
  replacement_start: string;
  replacement_end: string;
};

export type PlannedReminder = {
  cycleId: string;
  userId: string;
  kind: ReminderKind;
  targetTimestamp: string;
  title: string;
  body: string;
  tag: string;
};

const FIVE_MINUTES_MS = 5 * 60_000;

function formatWib(iso: string) {
  return new Date(iso)
    .toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Jakarta",
    })
    .replace(":", ".");
}

function minutesLeftLabel(targetMs: number, nowMs: number) {
  const mins = Math.max(1, Math.ceil((targetMs - nowMs) / 60_000));
  return `${mins} menit`;
}

function isWithinFiveMinuteWindow(targetIso: string, nowMs: number) {
  const targetMs = Date.parse(targetIso);
  if (Number.isNaN(targetMs)) return false;
  const diff = targetMs - nowMs;
  return diff > 0 && diff <= FIVE_MINUTES_MS;
}

/**
 * Evaluates which users should receive an H-5m reminder right now based on
 * the live saved cycle schedule, open replacement sessions, and active allocations.
 */
export function planDueReminders(params: {
  nowMs: number;
  cycle: ReminderCycleInput | null;
  users: ReminderUserInput[];
  allocations: ReminderAllocationInput[];
  replacementSessions: ReminderReplacementInput[];
  availableCartCount: number;
}): PlannedReminder[] {
  const { nowMs, cycle, users, allocations, replacementSessions, availableCartCount } = params;
  if (!cycle || cycle.status === "FINAL") return [];

  const allocatedUserIds = new Set(
    allocations
      .filter((a) => (a.status === "ALLOCATED" || a.status === "FINAL") && !a.affected_at)
      .map((a) => a.user_id),
  );

  const openReplacementByUser = new Map<string, ReminderReplacementInput>();
  for (const session of replacementSessions) {
    if (session.status === "OPEN") {
      openReplacementByUser.set(session.user_id, session);
    }
  }

  const activeUsersById = new Map(
    users.filter((u) => u.status === "ACTIVE").map((u) => [u.id, u]),
  );

  const planned: PlannedReminder[] = [];

  // 1. REGULAR OPEN (H-5m)
  if (isWithinFiveMinuteWindow(cycle.regular_start, nowMs)) {
    const startMs = Date.parse(cycle.regular_start);
    const left = minutesLeftLabel(startMs, nowMs);
    const wib = formatWib(cycle.regular_start);
    for (const user of activeUsersById.values()) {
      if (user.role !== "REGULAR") continue;
      if (openReplacementByUser.has(user.id)) continue;
      if (allocatedUserIds.has(user.id)) continue;

      planned.push({
        cycleId: cycle.id,
        userId: user.id,
        kind: "REGULAR_OPEN_5M",
        targetTimestamp: cycle.regular_start,
        title: `Sesi Regular dibuka ${left} lagi`,
        body: `Pemilihan cart dibuka pukul ${wib} WIB. Siap-siap pilih unit cart kamu!`,
        tag: `jago-${cycle.id}-reg-open`,
      });
    }
  }

  // 2. REGULAR CLOSE (H-5m) — only unallocated REGULAR users when carts remain
  if (availableCartCount > 0 && isWithinFiveMinuteWindow(cycle.regular_end, nowMs)) {
    const endMs = Date.parse(cycle.regular_end);
    const left = minutesLeftLabel(endMs, nowMs);
    const wib = formatWib(cycle.regular_end);
    for (const user of activeUsersById.values()) {
      if (user.role !== "REGULAR") continue;
      if (openReplacementByUser.has(user.id)) continue;
      if (allocatedUserIds.has(user.id)) continue;

      planned.push({
        cycleId: cycle.id,
        userId: user.id,
        kind: "REGULAR_CLOSE_5M",
        targetTimestamp: cycle.regular_end,
        title: `Sisa ${left} sebelum Regular ditutup!`,
        body: `Kamu belum memilih cart. Sesi Regular ditutup pukul ${wib} WIB (${availableCartCount} unit tersedia).`,
        tag: `jago-${cycle.id}-reg-close`,
      });
    }
  }

  // 3. REPLACEMENT OPEN & CLOSE (H-5m) — follows each user's live replacement window
  for (const session of openReplacementByUser.values()) {
    const user = activeUsersById.get(session.user_id);
    if (!user || user.role === "ADMIN") continue;
    if (allocatedUserIds.has(user.id)) continue;

    if (isWithinFiveMinuteWindow(session.replacement_start, nowMs)) {
      const startMs = Date.parse(session.replacement_start);
      const left = minutesLeftLabel(startMs, nowMs);
      const wib = formatWib(session.replacement_start);
      planned.push({
        cycleId: cycle.id,
        userId: user.id,
        kind: "REPLACEMENT_OPEN_5M",
        targetTimestamp: session.replacement_start,
        title: `Sesi Replacement dibuka ${left} lagi`,
        body: `Jendela pilih cart pengganti dimulai pukul ${wib} WIB. Segera standby!`,
        tag: `jago-${cycle.id}-repl-open`,
      });
    }

    if (availableCartCount > 0 && isWithinFiveMinuteWindow(session.replacement_end, nowMs)) {
      const endMs = Date.parse(session.replacement_end);
      const left = minutesLeftLabel(endMs, nowMs);
      const wib = formatWib(session.replacement_end);
      planned.push({
        cycleId: cycle.id,
        userId: user.id,
        kind: "REPLACEMENT_CLOSE_5M",
        targetTimestamp: session.replacement_end,
        title: `Sisa ${left} untuk pilih cart pengganti!`,
        body: `Jendela Replacement kamu ditutup pukul ${wib} WIB. Segera pilih unit pengganti.`,
        tag: `jago-${cycle.id}-repl-close`,
      });
    }
  }

  // 4. DAILY OPEN (H-5m)
  if (isWithinFiveMinuteWindow(cycle.daily_start, nowMs)) {
    const startMs = Date.parse(cycle.daily_start);
    const left = minutesLeftLabel(startMs, nowMs);
    const wib = formatWib(cycle.daily_start);
    for (const user of activeUsersById.values()) {
      if (user.role !== "DAILY") continue;
      if (openReplacementByUser.has(user.id)) continue;
      if (allocatedUserIds.has(user.id)) continue;

      planned.push({
        cycleId: cycle.id,
        userId: user.id,
        kind: "DAILY_OPEN_5M",
        targetTimestamp: cycle.daily_start,
        title: `Sesi Daily dibuka ${left} lagi`,
        body: `Pemilihan Daily dibuka pukul ${wib} WIB (${availableCartCount} unit cart tersedia).`,
        tag: `jago-${cycle.id}-daily-open`,
      });
    }
  }

  // 5. DAILY CLOSE (H-5m) — only unallocated DAILY users when carts remain
  if (availableCartCount > 0 && isWithinFiveMinuteWindow(cycle.daily_end, nowMs)) {
    const endMs = Date.parse(cycle.daily_end);
    const left = minutesLeftLabel(endMs, nowMs);
    const wib = formatWib(cycle.daily_end);
    for (const user of activeUsersById.values()) {
      if (user.role !== "DAILY") continue;
      if (openReplacementByUser.has(user.id)) continue;
      if (allocatedUserIds.has(user.id)) continue;

      planned.push({
        cycleId: cycle.id,
        userId: user.id,
        kind: "DAILY_CLOSE_5M",
        targetTimestamp: cycle.daily_end,
        title: `Sisa ${left} sebelum Sesi Daily ditutup!`,
        body: `Kamu belum memilih cart. Sesi Daily ditutup pukul ${wib} WIB (${availableCartCount} unit tersisa).`,
        tag: `jago-${cycle.id}-daily-close`,
      });
    }
  }

  return planned;
}
