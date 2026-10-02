"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function RealtimeRefresh({ includeUsers = false }: { includeUsers?: boolean }) {
  const router = useRouter();

  useEffect(() => {
    const supabase = createClient();
    let refreshTimeout: number | null = null;

    const refresh = () => {
      if (refreshTimeout !== null) return;
      refreshTimeout = window.setTimeout(() => {
        refreshTimeout = null;
        router.refresh();
      }, 250);
    };

    const channel = supabase
      .channel("dashboard-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "allocations" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "carts" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "allocation_cycles" }, refresh);

    if (includeUsers) {
      channel.on("postgres_changes", { event: "*", schema: "public", table: "users" }, refresh);
    }

    void channel.subscribe();

    // Also catches the 15:00 cycle rollover when no database event is emitted
    // in the current browser tab.
    const fallbackTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 60_000);

    return () => {
      if (refreshTimeout !== null) window.clearTimeout(refreshTimeout);
      window.clearInterval(fallbackTimer);
      void supabase.removeChannel(channel);
    };
  }, [includeUsers, router]);

  return null;
}
