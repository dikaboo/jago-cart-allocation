"use client";

import { useEffect, useState } from "react";
import { formatJakartaTime } from "@/app/lib/allocation";

type Role = "REGULAR" | "DAILY" | "ADMIN";

type Cycle = {
  status: "REGULAR_OPEN" | "TRANSITION" | "DAILY_OPEN" | "FINAL";
  regular_start: string;
  regular_end: string;
  daily_start: string;
  daily_end: string;
};

type Props = {
  cycle: Cycle | null;
  role: Role;
  fallback: string;
};

export function WindowTimestamp({ cycle, role, fallback }: Props) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (!cycle) return <span>{fallback}</span>;

  const windows = [
    { label: "Regular", start: new Date(cycle.regular_start).getTime(), end: new Date(cycle.regular_end).getTime(), allowed: role === "REGULAR" || role === "ADMIN" },
    { label: "Daily", start: new Date(cycle.daily_start).getTime(), end: new Date(cycle.daily_end).getTime(), allowed: role === "DAILY" || role === "ADMIN" },
  ].filter((item) => item.allowed);

  const schedule = `Regular ${formatJakartaTime(cycle.regular_start)}–${formatJakartaTime(cycle.regular_end)} • Daily ${formatJakartaTime(cycle.daily_start)}–${formatJakartaTime(cycle.daily_end)}`;

  if (cycle.status === "FINAL") {
    return <span className="window-timestamp">{schedule} • Ditutup</span>;
  }

  if (now === null) {
    return <span className="window-timestamp">{schedule}</span>;
  }

  const active = windows.find((item) => now >= item.start && now < item.end);
  if (active) {
    return <span className="window-timestamp">{schedule} • Tutup dalam {formatDuration(active.end - now)}</span>;
  }

  const next = windows.find((item) => item.start > now);
  return (
    <span className="window-timestamp">
      {schedule} • {next ? `${next.label} buka dalam ${formatDuration(next.start - now)}` : "Window sudah ditutup"}
    </span>
  );
}

function formatDuration(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
}
