"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdminPreview } from "@/app/components/admin-preview";
import { AllocationBoard } from "@/app/components/allocation-board";
import { BrandMark } from "@/app/components/brand-mark";
import { DepotAnnouncementBanner } from "@/app/components/depot-announcement-banner";
import { MitraAppShell } from "@/app/components/mitra-app-shell";
import { MitraHistoryCard } from "@/app/components/mitra-history-card";
import { PushReminderBanner } from "@/app/components/push-reminder-banner";
import { ThemeToggle } from "@/app/components/theme-toggle";
import { Toast } from "@/app/components/toast";
import { WindowTimestamp } from "@/app/components/window-timestamp";
import type { AllocationHistoryRow } from "@/app/components/admin-allocation-history";
import { planDueReminders } from "@/lib/push-reminders";
import {
  formatJakartaTime,
  type AllocationRow,
  type CartRow,
  type CycleRow,
  type ReplacementSession,
  type SwapRequestRow,
  type UserRow,
} from "@/app/lib/allocation";

function buildDemoData() {
  const now = Date.now();
  const regStart = new Date(now - 65 * 60_000).toISOString();
  const regEnd = new Date(now + 24 * 60_000).toISOString();
  const replEnd = new Date(now + 54 * 60_000).toISOString();
  const dailyStart = new Date(now + 55 * 60_000).toISOString();
  const dailyEnd = new Date(now + 115 * 60_000).toISOString();

  const tomorrow = new Date(now + 24 * 3600_000);
  const allocationDate = tomorrow.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
  const dateLabel = tomorrow.toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Asia/Jakarta",
  });

  const cycle: CycleRow = {
    id: "demo-cycle-1",
    allocation_date: allocationDate,
    status: "REGULAR_OPEN",
    regular_start: regStart,
    regular_end: regEnd,
    daily_start: dailyStart,
    daily_end: dailyEnd,
    finalization_time: dailyEnd,
  };

  const sampleNames = [
    "Budi Santoso",
    "Rizky Pratama",
    "Dimas Saputra",
    "Fajar Nugroho",
    "Arif Hidayat",
    "Bagus Setiawan",
    "Wahyu Ramadhan",
    "Ilham Maulana",
    "Reza Firmansyah",
    "Yoga Permana",
    "Hendra Wijaya",
    "Deni Kurniawan",
  ];

  const users: UserRow[] = [
    {
      id: "admin-1",
      employee_id: "admin01",
      talenta_id: "JG-ADM-001",
      email: "andika.fadila@jagocoffee.com",
      name: "Andika",
      role: "ADMIN",
      status: "ACTIVE",
    },
    {
      id: "pending-1",
      employee_id: null,
      talenta_id: "JB-118-2026",
      email: "galih.putra@gmail.com",
      name: "Galih Putra",
      role: "REGULAR",
      status: "PENDING",
    },
    {
      id: "pending-2",
      employee_id: null,
      talenta_id: "JB-119-2026",
      email: "nanda.pratama@gmail.com",
      name: "Nanda Pratama",
      role: "DAILY",
      status: "PENDING",
    },
    ...Array.from({ length: 108 }, (_, idx): UserRow => {
      const base = sampleNames[idx % sampleNames.length];
      const suffix = idx >= sampleNames.length ? ` ${Math.floor(idx / sampleNames.length) + 1}` : "";
      return {
        id: `user-${idx + 1}`,
        employee_id: `${10001 + idx}`,
        talenta_id: `JB-${String(idx + 1).padStart(3, "0")}-2026`,
        email: `mitra${idx + 1}@jagocoffee.com`,
        name: `${base}${suffix}`,
        role: idx % 3 === 0 ? "DAILY" : "REGULAR",
        status: "ACTIVE",
      };
    }),
  ];

  const unavailableMap = new Map<number, { reason: "MAINTENANCE" | "DAMAGED" | "OTHER"; notes: string }>([
    [7, { reason: "MAINTENANCE", notes: "Servis berkala rem & kelistrikan" }],
    [17, { reason: "DAMAGED", notes: "Roda depan kanan aus, perlu ganti bearing" }],
    [29, { reason: "MAINTENANCE", notes: "Pengecekan chiller kabin" }],
    [44, { reason: "DAMAGED", notes: "Kunci box belakang macet" }],
    [63, { reason: "MAINTENANCE", notes: "Kalibrasi baterai unit" }],
    [88, { reason: "OTHER", notes: "Dipakai training kru baru" }],
    [105, { reason: "MAINTENANCE", notes: "Pembersihan tangki air" }],
    [122, { reason: "DAMAGED", notes: "Kanopi lipat miring" }],
  ]);

  const regularMitras = users.filter((u) => u.role === "REGULAR" && u.status === "ACTIVE");
  const demoMitraUser = regularMitras[regularMitras.length - 1];

  const carts: CartRow[] = Array.from({ length: 140 }, (_, index) => {
    const num = index + 1;
    const unavail = unavailableMap.get(num);
    // Map Regular riders cleanly to home carts
    const holder = index < regularMitras.length ? regularMitras[index] : null;
    return {
      id: `cart-${num}`,
      cart_number: `BKS-${String(num).padStart(3, "0")}`,
      status: unavail ? "UNAVAILABLE" : "ACTIVE",
      unavailable_reason: unavail?.reason ?? null,
      notes: unavail?.notes ?? null,
      assigned_user_id: holder?.id ?? null,
      assigned_user_name: holder?.name ?? null,
    };
  });

  const activeCarts = carts.filter((c) => c.status === "ACTIVE" && c.assigned_user_id !== demoMitraUser.id);
  const mitraUsers = users.filter(
    (u) => u.role !== "ADMIN" && u.status === "ACTIVE" && u.id !== demoMitraUser.id,
  );

  const allocations: AllocationRow[] = activeCarts.slice(0, 94).map((cart, idx) => {
    const owner = mitraUsers[idx];
    return {
      id: `alloc-${idx + 1}`,
      cart_id: cart.id,
      user_id: owner.id,
      user_name: owner.name,
      user_email: owner.email ?? undefined,
      employee_id: owner.employee_id ?? undefined,
      allocation_type: idx === 2 ? "REPLACEMENT" : idx % 5 === 0 ? "DAILY" : "REGULAR",
      status: "ALLOCATED",
    };
  });

  const replacementSessions: ReplacementSession[] = [
    {
      id: "repl-1",
      user_id: mitraUsers[95].id,
      source_cart_id: "cart-17",
      status: "OPEN",
      reason: "Roda depan BKS-017 rusak",
      replacement_start: regEnd,
      replacement_end: replEnd,
    },
    {
      id: "repl-2",
      user_id: mitraUsers[96].id,
      source_cart_id: "cart-44",
      status: "OPEN",
      reason: "Kunci box BKS-044 macet",
      replacement_start: regEnd,
      replacement_end: replEnd,
    },
    {
      id: "repl-3",
      user_id: mitraUsers[2].id,
      source_cart_id: "cart-7",
      status: "COMPLETED",
      reason: "MAINTENANCE",
      replacement_start: new Date(now - 90 * 60_000).toISOString(),
      replacement_end: new Date(now - 60 * 60_000).toISOString(),
    },
  ];

  const historyRows: AllocationHistoryRow[] = allocations.slice(0, 12).map((alloc, idx) => {
    const cart = carts.find((c) => c.id === alloc.cart_id);
    const owner = users.find((u) => u.id === alloc.user_id);
    return {
      id: `hist-${idx + 1}`,
      allocation_date: allocationDate,
      cart_number: cart?.cart_number ?? "BKS-001",
      employee_id: owner?.employee_id ?? null,
      user_email: owner?.email ?? null,
      user_name: alloc.user_name ?? owner?.name ?? "Mitra",
      role: owner?.role ?? "REGULAR",
      allocation_type: alloc.allocation_type,
      status: alloc.status,
      allocated_at: new Date(now - (45 - idx * 3) * 60_000).toISOString(),
      affected_at: idx === 4 ? new Date(now - 10 * 60_000).toISOString() : null,
      affected_reason: idx === 4 ? "DAMAGED: Roda depan aus" : null,
    };
  });

  const demoHomeCart = carts.find((c) => c.assigned_user_id === demoMitraUser.id) ?? carts[100];
  const swapRequester = regularMitras[0];
  const swapRequesterCart = carts.find((c) => c.assigned_user_id === swapRequester.id) ?? carts[0];

  const swapRequests: SwapRequestRow[] = [
    {
      id: "demo-swap-incoming-1",
      allocation_cycle_id: cycle.id,
      requester_user_id: swapRequester.id,
      requester_user_name: swapRequester.name,
      requester_cart_id: swapRequesterCart.id,
      requester_cart_number: swapRequesterCart.cart_number,
      target_user_id: demoMitraUser.id,
      target_user_name: demoMitraUser.name,
      target_cart_id: demoHomeCart.id,
      target_cart_number: demoHomeCart.cart_number,
      note: "Besok rute pengantaran saya searah dengan area cart kamu, boleh tukar sehari ya?",
      status: "PENDING",
      created_at: new Date(now - 5 * 60_000).toISOString(),
    },
  ];

  return {
    cycle,
    dateLabel,
    carts,
    users,
    allocations,
    replacementSessions,
    historyRows,
    swapRequests,
    mitraUser: demoMitraUser,
  };
}

export function InteractiveUiPreview() {
  const [persona, setPersona] = useState<"ADMIN" | "MITRA">("ADMIN");
  const demo = useMemo(() => buildDemoData(), []);
  const [liveCycle, setLiveCycle] = useState<CycleRow>(demo.cycle);
  const [liveReplacements, setLiveReplacements] = useState<ReplacementSession[]>(demo.replacementSessions);
  const [autoToast, setAutoToast] = useState<{ title: string; message: string } | null>(null);
  const firedLogRef = useRef<Set<string>>(new Set());

  const handleDemoUpdateCycle = useCallback(
    (next: {
      regular_start: string;
      regular_end: string;
      daily_start: string;
      daily_end: string;
      finalization_time: string;
    }) => {
      setLiveCycle((prev) => {
        const updated: CycleRow = { ...prev, ...next };
        window.dispatchEvent(new CustomEvent("cycle-updated", { detail: updated }));
        return updated;
      });
      const regEndMs = Date.parse(next.regular_end);
      const finMs = Date.parse(next.finalization_time);
      const replEndIso = new Date(Math.min(regEndMs + 30 * 60_000, finMs)).toISOString();
      setLiveReplacements((prev) =>
        prev.map((s) =>
          s.status === "OPEN" ? { ...s, replacement_start: next.regular_end, replacement_end: replEndIso } : s,
        ),
      );
    },
    [],
  );

  // Real-time H-5m scheduler loop using the exact production planDueReminders engine
  useEffect(() => {
    const checkReminders = async () => {
      if (window.localStorage.getItem("jago_demo_push_enabled") !== "1") return;

      const due = planDueReminders({
        nowMs: Date.now(),
        cycle: liveCycle,
        users: [demo.mitraUser],
        allocations: [],
        replacementSessions: liveReplacements,
        availableCartCount: 38,
      });

      for (const item of due) {
        const dedupeKey = `${item.userId}|${item.kind}|${item.targetTimestamp}`;
        if (firedLogRef.current.has(dedupeKey)) continue;
        firedLogRef.current.add(dedupeKey);

        setAutoToast({ title: `🔔 ${item.title}`, message: item.body });

        if ("Notification" in window && Notification.permission === "granted") {
          const reg = await window.navigator.serviceWorker?.register("/sw.js").catch(() => null);
          if (reg && "showNotification" in reg) {
            await reg.showNotification(item.title, {
              body: item.body,
              icon: "/pwa-icon?size=192",
              tag: item.tag,
            });
          } else {
            new Notification(item.title, { body: item.body });
          }
        }
      }
    };

    void checkReminders();
    const id = window.setInterval(() => void checkReminders(), 2_000);
    return () => window.clearInterval(id);
  }, [demo.mitraUser, liveCycle, liveReplacements]);

  return (
    <div>
      {autoToast ? (
        <Toast
          type="success"
          title={autoToast.title}
          message={autoToast.message}
          onClose={() => setAutoToast(null)}
        />
      ) : null}
      {/* Floating Role Switcher Bar for Instant Design Review */}
      <div
        style={{
          position: "fixed",
          bottom: persona === "MITRA" ? 80 : 18,
          right: 14,
          zIndex: 120,
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "6px 8px 6px 14px",
          borderRadius: 999,
          background: "#202620",
          color: "#ffffff",
          border: "1px solid rgba(255,255,255,0.16)",
          boxShadow: "0 14px 34px rgba(15, 22, 15, 0.28)",
          fontSize: 12.5,
        }}
      >
        <span style={{ color: "#ced6cc", fontWeight: 600 }}>Mode Demo UI:</span>
        <button
          type="button"
          onClick={() => setPersona("ADMIN")}
          style={{
            padding: "5px 12px",
            borderRadius: 999,
            border: 0,
            cursor: "pointer",
            fontWeight: 650,
            background: persona === "ADMIN" ? "#7ce0b3" : "rgba(255,255,255,0.1)",
            color: persona === "ADMIN" ? "#143325" : "#e6ebe4",
          }}
        >
          Dashboard Admin
        </button>
        <button
          type="button"
          onClick={() => setPersona("MITRA")}
          style={{
            padding: "5px 12px",
            borderRadius: 999,
            border: 0,
            cursor: "pointer",
            fontWeight: 650,
            background: persona === "MITRA" ? "#7ce0b3" : "rgba(255,255,255,0.1)",
            color: persona === "MITRA" ? "#143325" : "#e6ebe4",
          }}
        >
          Layar Mitra
        </button>
      </div>

      {persona === "ADMIN" ? (
        <AdminPreview
          envLabel="Preview Demo"
          name="Andika"
          currentUserId="admin-1"
          canManageAdmin
          date={demo.dateLabel}
          cycle={liveCycle}
          phase="REGULAR ALLOCATION"
          carts={demo.carts}
          allocations={demo.allocations}
          users={demo.users}
          replacementSessions={liveReplacements}
          historyRows={demo.historyRows}
          demoMode
          onDemoUpdateCycle={handleDemoUpdateCycle}
        />
      ) : (
        <MitraAppShell
          userName={demo.mitraUser.name}
          userRole="REGULAR"
          userIdentifier={demo.mitraUser.talenta_id ?? "TLN-DEMO"}
          incomingSwapCount={demo.swapRequests.length}
          hasAnnouncement
          headerNode={
            <header className="mitra-topbar-shell">
              <div className="mitra-topbar-inner">
                <div className="brand-lockup">
                  <BrandMark />
                  <div className="brand-lockup-text">
                    <b>Jago Cart</b>
                    <span className="brand-divider">/</span>
                    <span className="brand-depot">Depot Bekasi Selatan</span>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className="role role-regular">REGULAR</span>
                  <ThemeToggle darkBar />
                </div>
              </div>
            </header>
          }
          topbarNode={
            <section className="topbar">
              <div>
                <p className="eyebrow">ALOKASI UNTUK {demo.dateLabel.toUpperCase()}</p>
                <h1>Halo, {demo.mitraUser.name}</h1>
                <p className="muted" style={{ margin: 0 }}>
                  Jadwal Regular:{" "}
                  <strong className="tabular">
                    {formatJakartaTime(liveCycle.regular_start)}–{formatJakartaTime(liveCycle.regular_end)} WIB
                  </strong>
                </p>
              </div>
              <div className="topbar-actions">
                <div className="phase">
                  <span className="dot" />
                  <div>
                    <strong>REGULAR ALLOCATION</strong>
                    <WindowTimestamp
                      key={`${liveCycle.regular_start}-${liveCycle.regular_end}-${liveCycle.daily_start}-${liveCycle.daily_end}`}
                      cycle={liveCycle}
                      role="REGULAR"
                      fallback="Jendela Regular sedang dibuka"
                    />
                  </div>
                </div>
              </div>
            </section>
          }
          announcementNode={
            <DepotAnnouncementBanner
              announcement={{
                id: "demo-ann",
                title: "Pengecekan Rem & Ban Pagi Besok",
                message: "Harap hadir 10 menit lebih awal sebelum keluar depot untuk pengecekan cepat bersama tim teknisi.",
                tone: "info",
                is_active: true,
                created_at: liveCycle.regular_start,
              }}
            />
          }
          pushBannerNode={<PushReminderBanner role="REGULAR" demoMode />}
          summaryNode={
            <section className="summary-grid" aria-label="Ringkasan cart">
              <div className="summary-card green">
                <span>Tersedia</span>
                <strong>38</strong>
              </div>
              <div className="summary-card blue">
                <span>Terisi</span>
                <strong>94</strong>
              </div>
              <div className="summary-card red">
                <span>Tidak tersedia</span>
                <strong>8</strong>
              </div>
              <div className="summary-card">
                <span>Total unit</span>
                <strong>140</strong>
              </div>
            </section>
          }
          boardNode={
            <section className="panel">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">PEMILIHAN UNIT</p>
                  <h2>Daftar Cart Depot</h2>
                </div>
                <span className="badge badge-green">38 tersedia</span>
              </div>

              <AllocationBoard
                carts={demo.carts}
                allocations={demo.allocations}
                swapRequests={demo.swapRequests}
                currentUserId={demo.mitraUser.id}
                cycleId={liveCycle.id}
                cycleStatus={liveCycle.status}
                replacementSession={null}
                allocationPaused={false}
                cycleLabel="Jendela pemilihan Regular sedang berlangsung"
                isWindowOpen
                windowStart={liveCycle.regular_start}
                windowEnd={liveCycle.regular_end}
                role="REGULAR"
                demoMode
              />
            </section>
          }
          historyNode={
            <MitraHistoryCard
              items={[
                {
                  id: "demo-hist-1",
                  allocation_date: liveCycle.allocation_date,
                  cart_number: "BKS-072",
                  allocation_type: "REGULAR",
                  status: "FINAL",
                  created_at: liveCycle.regular_start,
                },
              ]}
            />
          }
          footerNode={null}
        />
      )}
    </div>
  );
}
