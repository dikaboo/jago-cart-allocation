"use client";

import { useEffect, useState } from "react";
import { formatJakartaTime } from "@/app/lib/allocation";

type Role = "REGULAR" | "DAILY" | "ADMIN";

type Cycle = {
  id: string;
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
  replacementSession?: {
    status: "OPEN" | "COMPLETED" | "EXPIRED" | "CANCELLED";
    replacement_start: string;
    replacement_end: string;
  } | null;
  replacementWindowActive?: boolean;
};

export function WindowTimestamp({
  cycle,
  role,
  fallback,
  replacementSession = null,
  replacementWindowActive = false,
}: Props) {
  const [liveCycle, setLiveCycle] = useState(cycle);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    function handleCycleUpdated(event: Event) {
      const nextCycle = (event as CustomEvent<Cycle | null>).detail;
      if (nextCycle) setLiveCycle(nextCycle);
    }

    window.addEventListener("cycle-updated", handleCycleUpdated);
    return () => window.removeEventListener("cycle-updated", handleCycleUpdated);
  }, []);

  useEffect(() => {
    const update = () => setNow(Date.now());
    const initial = window.setTimeout(update, 0);
    const timer = window.setInterval(update, 1000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, []);

  if (!liveCycle) return <span>{fallback}</span>;

  const windows = [
    {
      label: "Regular",
      start: new Date(liveCycle.regular_start).getTime(),
      end: new Date(liveCycle.regular_end).getTime(),
      allowed: role === "REGULAR" || role === "ADMIN",
    },
    {
      label: "Daily",
      start: new Date(liveCycle.daily_start).getTime(),
      end: new Date(liveCycle.daily_end).getTime(),
      allowed: role === "DAILY" || role === "ADMIN",
    },
  ].filter((item) => item.allowed);

  const schedule = `Regular ${formatJakartaTime(liveCycle.regular_start)}–${formatJakartaTime(liveCycle.regular_end)} · Daily ${formatJakartaTime(liveCycle.daily_start)}–${formatJakartaTime(liveCycle.daily_end)} WIB`;

  if (liveCycle.status === "FINAL") {
    return <span className="window-timestamp">{schedule} · Sesi ditutup</span>;
  }

  if (now === null) {
    return <span className="window-timestamp">{schedule}</span>;
  }

  if (role !== "ADMIN" && replacementSession?.status === "OPEN") {
    const replacementStart = new Date(replacementSession.replacement_start).getTime();
    const replacementEnd = new Date(replacementSession.replacement_end).getTime();
    const replacementSchedule = `Replacement ${formatJakartaTime(replacementSession.replacement_start)}–${formatJakartaTime(replacementSession.replacement_end)} WIB`;

    if (now < replacementStart) {
      return (
        <span className="window-timestamp">
          {replacementSchedule} · Buka dalam <b className="countdown-inline">{formatDuration(replacementStart - now)}</b>
        </span>
      );
    }
    if (now < replacementEnd) {
      return (
        <span className="window-timestamp">
          {replacementSchedule} · Tutup dalam <b className="countdown-inline">{formatDuration(replacementEnd - now)}</b>
        </span>
      );
    }
    return <span className="window-timestamp">{replacementSchedule} · Jendela sudah ditutup</span>;
  }

  if (role !== "ADMIN" && replacementWindowActive) {
    return <span className="window-timestamp">{schedule} · Mitra terdampak sedang memilih</span>;
  }

  const active = windows.find((item) => now >= item.start && now < item.end);
  if (active) {
    return (
      <span className="window-timestamp">
        {schedule} · Tutup dalam <b className="countdown-inline">{formatDuration(active.end - now)}</b>
      </span>
    );
  }

  const next = windows.find((item) => item.start > now);
  return (
    <span className="window-timestamp">
      {schedule} ·{" "}
      {next ? (
        <>
          {next.label} buka dalam <b className="countdown-inline">{formatDuration(next.start - now)}</b>
        </>
      ) : (
        "Jendela sudah ditutup"
      )}
    </span>
  );
}

function formatDuration(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSecModulo(totalSeconds, 3600)) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
}

function totalSecModulo(total: number, mod: number) {
  return total % mod;
}
