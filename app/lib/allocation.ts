export type UserRole = "REGULAR" | "DAILY" | "ADMIN";

export type CartRow = {
  id: string;
  cart_number: string;
  status: "ACTIVE" | "UNAVAILABLE";
};

export type UserRow = {
  id: string;
  employee_id: string | null;
  email: string | null;
  name: string;
  role: UserRole;
  status: "ACTIVE" | "INACTIVE";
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
  cart_id: string;
  user_id: string;
  employee_id?: string;
  user_email?: string;
  user_name?: string;
  allocation_type: "REGULAR" | "DAILY";
  status: "ALLOCATED" | "FINAL";
};

export type AllocationPhase = {
  label: string;
  detail: string;
  tone: "open" | "wait" | "closed";
  isWindowOpen: boolean;
};

export function getAllocationPhase(cycle: CycleRow | null, role: UserRole): AllocationPhase {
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
  return new Date(value).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  });
}
