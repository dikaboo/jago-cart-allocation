"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type LiveCycle = {
  id: string;
  allocation_date: string;
  status: "REGULAR_OPEN" | "TRANSITION" | "DAILY_OPEN" | "FINAL";
  regular_start: string;
  regular_end: string;
  daily_start: string;
  daily_end: string;
  finalization_time: string;
};

export function RealtimeRefresh({ includeUsers = false }: { includeUsers?: boolean }) {
  const router = useRouter();

  useEffect(() => {
    const supabase = createClient();
    let refreshTimeout: number | null = null;
    let lastCycleSignature: string | null = null;

    const refresh = () => {
      // Do not refresh hidden tabs. They will catch up when visible again or
      // on the periodic fallback timer.
      if (document.visibilityState !== "visible") return;
      if (refreshTimeout !== null) return;
      // Add small random jitter (800–2000ms) to prevent thundering-herd spikes
      // when 140+ connected riders receive a broadcast at the exact same moment.
      const jitterMs = 800 + Math.floor(Math.random() * 1_200);
      refreshTimeout = window.setTimeout(() => {
        refreshTimeout = null;
        router.refresh();
      }, jitterMs);
    };

    const channel = supabase
      .channel("dashboard-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "carts" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "allocation_cycles" }, refresh);

    const allocationChannel = supabase
      .channel("allocation-updates", { config: { private: true } })
      .on("broadcast", { event: "allocation_created" }, (event) => {
        const payload = event.payload as { cartId?: string; cycleId?: string };
        if (includeUsers) {
          // Admins need the owner name and summary counters refreshed.
          refresh();
          return;
        }

        // Regular/Daily users update their cart grid locally. This avoids a
        // full server render for every allocation across every browser.
        window.dispatchEvent(new CustomEvent("allocation-created", { detail: payload }));
      })
      .on("broadcast", { event: "cycle_updated" }, refresh)
      .on("broadcast", { event: "cart_updated" }, refresh)
      .on("broadcast", { event: "replacement_updated" }, refresh)
      .on("broadcast", { event: "allocation_updated" }, refresh)
      .on("broadcast", { event: "swap_updated" }, refresh)
      .on("broadcast", { event: "announcement_updated" }, refresh)
      .on("broadcast", { event: "off_day_updated" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "replacement_sessions" }, refresh);

    if (includeUsers) {
      channel.on("postgres_changes", { event: "*", schema: "public", table: "users" }, refresh);
    }

    const subscribe = async () => {
      await supabase.realtime.setAuth();
      await Promise.all([channel.subscribe(), allocationChannel.subscribe()]);
    };
    void subscribe();

    async function checkCycleSnapshot(forcePublish = false, targetCycleId?: string) {
      if (document.visibilityState !== "visible") return;

      let cycleQuery = supabase
        .from("allocation_cycles")
        .select("id, allocation_date, status, regular_start, regular_end, daily_start, daily_end, finalization_time")
        .limit(1);

      if (targetCycleId) {
        cycleQuery = cycleQuery.eq("id", targetCycleId);
      } else {
        cycleQuery = cycleQuery
          .neq("status", "FINAL")
          .gt("finalization_time", new Date().toISOString())
          .order("allocation_date", { ascending: true });
      }

      const { data } = await cycleQuery.maybeSingle();

      const signature = JSON.stringify(data ?? null);
      if (lastCycleSignature === null) {
        lastCycleSignature = signature;
        return;
      }

      if (forcePublish || signature !== lastCycleSignature) {
        lastCycleSignature = signature;
        window.dispatchEvent(new CustomEvent<LiveCycle | null>("cycle-updated", { detail: (data as LiveCycle | null) }));
        refresh();
      }
    }

    const syncCycleImmediately = (event: { payload?: { cycleId?: string } }) => {
      // The database trigger fires after the RPC commits, so the fresh cycle
      // row is available by the time this broadcast reaches the browser.
      void checkCycleSnapshot(true, event.payload?.cycleId);
    };

    allocationChannel.on("broadcast", { event: "cycle_updated" }, syncCycleImmediately);

    // Lightweight safety net for browsers where a Realtime event is dropped.
    // Realtime WebSocket delivers <1s updates; this fallback polls every 30–40s
    // (with per-device jitter) and immediately on tab return, cutting idle
    // Supabase REST queries across 140+ phones by ~85%.
    void checkCycleSnapshot();
    const fallbackIntervalMs = 30_000 + Math.floor(Math.random() * 10_000);
    const fallbackTimer = window.setInterval(() => {
      void checkCycleSnapshot();
    }, fallbackIntervalMs);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void checkCycleSnapshot();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      if (refreshTimeout !== null) window.clearTimeout(refreshTimeout);
      window.clearInterval(fallbackTimer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      void supabase.removeChannel(channel);
      void supabase.removeChannel(allocationChannel);
    };
  }, [includeUsers, router]);

  return null;
}
