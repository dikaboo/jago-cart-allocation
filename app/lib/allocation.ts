export type UserRole = "REGULAR" | "DAILY" | "ADMIN";

export type CartRow = {
  id: string;
  cart_number: string;
  status: "ACTIVE" | "UNAVAILABLE";
  unavailable_reason?: "MAINTENANCE" | "DAMAGED" | "OTHER" | null;
  notes?: string | null;
  assigned_user_id?: string | null;
  assigned_user_name?: string | null;
};

export type SwapRequestRow = {
  id: string;
  allocation_cycle_id: string;
  requester_user_id: string;
  requester_user_name?: string | null;
  requester_cart_id: string;
  requester_cart_number?: string | null;
  target_user_id: string;
  target_user_name?: string | null;
  target_cart_id: string;
  target_cart_number?: string | null;
  note?: string | null;
  status: "PENDING" | "ACCEPTED" | "REJECTED" | "CANCELLED" | "EXPIRED";
  created_at: string;
};

export type UserRow = {
  id: string;
  employee_id: string | null;
  talenta_id: string | null;
  email: string | null;
  name: string;
  role: UserRole;
  status: "ACTIVE" | "INACTIVE" | "PENDING";
};

export type CycleRow = {
  id: string;
  allocation_date: string;
  status: "REGULAR_OPEN" | "TRANSITION" | "DAILY_OPEN" | "FINAL";
  regular_start: string;
  regular_end: string;
  daily_start: string;
  daily_end: string;
  finalization_time: string;
};

export type AllocationRow = {
  id: string;
  cart_id: string;
  user_id: string;
  employee_id?: string;
  user_email?: string;
  user_name?: string;
  allocation_type: "REGULAR" | "DAILY" | "REPLACEMENT";
  status: "ALLOCATED" | "FINAL";
};

export type ReplacementSession = {
  id: string;
  user_id: string;
  source_cart_id: string;
  status: "OPEN" | "COMPLETED" | "EXPIRED" | "CANCELLED";
  reason: string;
  replacement_start: string;
  replacement_end: string;
};

export type DepotAnnouncement = {
  id: string;
  title: string;
  message: string;
  tone: "info" | "warning" | "urgent";
  is_active: boolean;
  created_at: string;
};

export type RiderOffDayRow = {
  id: string;
  allocation_cycle_id: string;
  user_id: string;
  cart_id: string | null;
  reason: string | null;
  created_at: string;
};

export type MitraHistoryItem = {
  id: string;
  allocation_date: string;
  cart_number: string;
  allocation_type: "REGULAR" | "DAILY" | "REPLACEMENT";
  status: "ALLOCATED" | "FINAL";
  created_at: string;
};

export type AllocationPhase = {
  label: string;
  detail: string;
  tone: "open" | "wait" | "closed";
  isWindowOpen: boolean;
};

export function getAllocationPhase(cycle: CycleRow | null, role: UserRole, replacementSession: ReplacementSession | null = null, replacementWindowActive = false): AllocationPhase {
  if (!cycle) {
    return { label: "CYCLE BELUM DIBUAT", detail: "Buat cycle allocation terlebih dahulu", tone: "wait", isWindowOpen: false };
  }

  const now = Date.now();
  const regularStart = new Date(cycle.regular_start).getTime();
  const regularEnd = new Date(cycle.regular_end).getTime();
  const dailyStart = new Date(cycle.daily_start).getTime();
  const dailyEnd = new Date(cycle.daily_end).getTime();
  const finalization = new Date(cycle.finalization_time).getTime();

  if (cycle.status === "FINAL") {
    return { label: "CYCLE SELESAI", detail: "Allocation cycle sudah ditutup", tone: "closed", isWindowOpen: false };
  }

  if (replacementSession?.status === "OPEN") {
    const replacementStart = new Date(replacementSession.replacement_start).getTime();
    const replacementEnd = new Date(replacementSession.replacement_end).getTime();
    if (now < replacementStart) {
      return {
        label: "MENUNGGU REPLACEMENT",
        detail: `Replacement window mulai ${formatJakartaTime(replacementSession.replacement_start)} WIB`,
        tone: "wait",
        isWindowOpen: false,
      };
    }
    if (now < replacementEnd) {
      return {
        label: "REPLACEMENT WINDOW",
        detail: `Pilih cart pengganti • tutup dalam ${formatDuration(replacementEnd - now)}`,
        tone: "open",
        isWindowOpen: true,
      };
    }
    return {
      label: "REPLACEMENT EXPIRED",
      detail: "Replacement window sudah ditutup",
      tone: "closed",
      isWindowOpen: false,
    };
  }

  if (replacementWindowActive && role !== "ADMIN") {
    return {
      label: "REPLACEMENT WINDOW",
      detail: "User terdampak sedang memilih cart pengganti",
      tone: "wait",
      isWindowOpen: false,
    };
  }

  if (now >= regularStart && now < regularEnd) {
    return {
      label: "REGULAR ALLOCATION",
      detail: role === "REGULAR" ? "Window Regular sedang dibuka" : "Regular window • Daily mulai setelahnya",
      tone: "open",
      isWindowOpen: role === "REGULAR",
    };
  }

  if (now >= dailyStart && now < dailyEnd) {
    return {
      label: "DAILY ALLOCATION",
      detail: role === "DAILY" ? "Window Daily sedang dibuka" : "Daily window • Regular sudah ditutup",
      tone: "open",
      isWindowOpen: role === "DAILY",
    };
  }

  if (now < regularStart) {
    return { label: "MENUNGGU REGULAR", detail: `Regular mulai ${formatJakartaTime(cycle.regular_start)} WIB`, tone: "wait", isWindowOpen: false };
  }

  if (now < finalization) {
    return { label: "MENUNGGU FINALISASI", detail: "Window allocation sudah ditutup", tone: "wait", isWindowOpen: false };
  }

  return { label: "CYCLE SELESAI", detail: "Allocation cycle sudah ditutup", tone: "closed", isWindowOpen: false };
}

export function formatAllocationDate(date: string) {
  return new Date(`${date}T12:00:00+07:00`).toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Asia/Jakarta",
  });
}

export function formatJakartaTime(value: string) {
  return new Date(value)
    .toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Jakarta",
    })
    .replace(":", ".");
}

function formatDuration(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
