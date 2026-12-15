import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { AdminPreview } from "@/app/components/admin-preview";
import { AllocationBoard } from "@/app/components/allocation-board";
import { BrandMark } from "@/app/components/brand-mark";
import { DepotAnnouncementBanner } from "@/app/components/depot-announcement-banner";
import { LogoutButton } from "@/app/components/logout-button";
import { MitraAppShell } from "@/app/components/mitra-app-shell";
import { MitraHistoryCard } from "@/app/components/mitra-history-card";
import { ThemeToggle } from "@/app/components/theme-toggle";
import { PushReminderBanner } from "@/app/components/push-reminder-banner";
import { WindowTimestamp } from "@/app/components/window-timestamp";
import { RealtimeRefresh } from "@/app/components/realtime-refresh";
import { canManageAdminRole } from "@/app/lib/admin-permissions";
import {
  formatAllocationDate,
  formatJakartaTime,
  getAllocationPhase,
  type AllocationRow,
  type CartRow,
  type CycleRow,
  type DepotAnnouncement,
  type MitraHistoryItem,
  type ReplacementSession,
  type RiderOffDayRow,
  type SwapRequestRow,
  type UserRow,
} from "@/app/lib/allocation";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ bagian?: string; filter?: string }>;
}) {
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();

  if (!authData.user) redirect("/login");

  const cycleSelect =
    "id, allocation_date, status, regular_start, regular_end, daily_start, daily_end, finalization_time";
  const [profileResult, cycleResult] = await Promise.all([
    supabase
      .from("users")
      .select("id, employee_id, talenta_id, email, name, role, status")
      .eq("auth_user_id", authData.user.id)
      .maybeSingle(),
    // Normal dashboard loads are read-only. The rollover RPC is only used as
    // a repair/fallback when the cron has not created an active cycle yet.
    supabase
      .from("allocation_cycles")
      .select(cycleSelect)
      .neq("status", "FINAL")
      .gt("finalization_time", new Date().toISOString())
      .order("allocation_date", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);

  const { data: profile, error: profileError } = profileResult;

  if (profileError) {
    return <DatabaseError message={profileError.message} />;
  }

  if (!profile) redirect("/onboarding");
  if (profile.status === "PENDING") {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <div className="auth-brand">
            <BrandMark light />
            <div className="auth-brand-meta">
              <strong>Jago Cart</strong>
              <span>Depot Bekasi Selatan</span>
            </div>
          </div>
          <span className="badge" style={{ marginBottom: 12 }}>
            Menunggu verifikasi
          </span>
          <h1>Pendaftaran sedang ditinjau</h1>
          <p className="muted" style={{ marginBottom: 20 }}>
            Halo <strong>{profile.name}</strong>, Talenta ID (<strong>{profile.talenta_id ?? "—"}</strong>) kamu sedang
            dicocokkan oleh Admin. Akun dapat langsung memilih cart begitu disetujui.
          </p>
          <LogoutButton />
        </section>
      </main>
    );
  }
  if (profile.status !== "ACTIVE") {
    await supabase.auth.signOut();
    redirect("/login?error=inactive");
  }

  const user = profile as UserRow;

  let cycleRow = (cycleResult.data ?? null) as CycleRow | null;

  if (cycleResult.error) {
    return <DatabaseError message={cycleResult.error.message} />;
  }

  if (!cycleRow) {
    const { data: cycleId, error: cycleSetupError } = await supabase.rpc("ensure_next_allocation_cycle");
    if (cycleSetupError) {
      return <DatabaseError message={cycleSetupError.message} />;
    }

    const { data: repairedCycle, error: repairedCycleError } = await supabase
      .from("allocation_cycles")
      .select(cycleSelect)
      .eq("id", cycleId)
      .maybeSingle();

    if (repairedCycleError) {
      return <DatabaseError message={repairedCycleError.message} />;
    }

    cycleRow = (repairedCycle ?? null) as CycleRow | null;
  }

  const [
    { data: carts, error: cartsError },
    { data: allocationsData, error: allocationsError },
    { data: usersData, error: usersError },
    { data: replacementSessionsData, error: replacementSessionsError },
    { data: replacementWindowData, error: replacementWindowError },
    { data: homeAssignmentsData },
    { data: swapRequestsData },
    { data: activeAnnouncementData },
    { data: offDaysData },
    { data: mitraHistoryData },
  ] = await Promise.all([
    supabase.from("carts").select("id, cart_number, status, unavailable_reason, notes").order("cart_number"),
    cycleRow
      ? user.role === "ADMIN"
        ? supabase
            .from("allocations")
            .select("id, cart_id, user_id, allocation_type, status")
            .eq("allocation_cycle_id", cycleRow.id)
            .in("status", ["ALLOCATED", "FINAL"])
            .is("affected_at", null)
        : supabase
            .from("allocation_monitoring")
            .select("cart_id, user_id, user_name, allocation_type, status")
            .eq("allocation_cycle_id", cycleRow.id)
      : Promise.resolve({ data: [], error: null }),
    user.role === "ADMIN"
      ? supabase.from("users").select("id, employee_id, talenta_id, email, name, role, status")
      : Promise.resolve({ data: [user], error: null }),
    cycleRow
      ? supabase
          .from("replacement_sessions")
          .select("id, user_id, source_cart_id, status, reason, replacement_start, replacement_end")
          .eq("allocation_cycle_id", cycleRow.id)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    cycleRow
      ? supabase
          .from("replacement_window_status")
          .select("is_active")
          .eq("allocation_cycle_id", cycleRow.id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from("cart_home_assignments").select("cart_id, assigned_user_id, assigned_user_name"),
    cycleRow
      ? supabase
          .from("cart_swap_requests")
          .select("id, allocation_cycle_id, requester_user_id, requester_cart_id, target_user_id, target_cart_id, note, status, created_at")
          .eq("allocation_cycle_id", cycleRow.id)
          .eq("status", "PENDING")
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("depot_announcements")
      .select("id, title, message, tone, is_active, created_at")
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    cycleRow
      ? supabase
          .from("rider_off_days")
          .select("id, allocation_cycle_id, user_id, cart_id, reason, created_at")
          .eq("allocation_cycle_id", cycleRow.id)
      : Promise.resolve({ data: [], error: null }),
    user.role !== "ADMIN"
      ? supabase
          .from("allocations")
          .select("id, cart_id, allocation_type, status, created_at, allocation_cycles(allocation_date)")
          .eq("user_id", user.id)
          .in("status", ["ALLOCATED", "FINAL"])
          .is("affected_at", null)
          .order("created_at", { ascending: false })
          .limit(7)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (cartsError || allocationsError || usersError || (user.role !== "ADMIN" && (replacementSessionsError || replacementWindowError))) {
    return (
      <DatabaseError
        message={
          cartsError?.message ??
          allocationsError?.message ??
          usersError?.message ??
          replacementSessionsError?.message ??
          replacementWindowError?.message ??
          "Supabase query failed"
        }
      />
    );
  }

  const homeAssignmentMap = new Map(
    ((homeAssignmentsData ?? []) as Array<{ cart_id: string; assigned_user_id: string; assigned_user_name: string }>).map(
      (item) => [item.cart_id, item],
    ),
  );

  const cartRows = ((carts ?? []) as CartRow[]).map((c) => {
    const home = homeAssignmentMap.get(c.id);
    return home
      ? { ...c, assigned_user_id: home.assigned_user_id, assigned_user_name: home.assigned_user_name }
      : c;
  });
  const cartsById = new Map(cartRows.map((c) => [c.id, c]));
  const users = (usersData ?? []) as UserRow[];
  const usersById = new Map(users.map((candidate) => [candidate.id, candidate]));
  type RawAllocationRow = Omit<AllocationRow, "id" | "user_name" | "user_email" | "employee_id"> & {
    id?: string;
    employee_id?: string | null;
    user_email?: string | null;
    user_name?: string;
  };
  const rawAllocations = (allocationsData ?? []) as RawAllocationRow[];
  const allocations = rawAllocations.map((allocation) => {
    const owner = usersById.get(allocation.user_id);
    return {
      ...allocation,
      id: allocation.id ?? `${cycleRow?.id ?? "cycle"}-${allocation.cart_id}-${allocation.user_id}`,
      employee_id: allocation.employee_id ?? owner?.employee_id ?? undefined,
      user_email: allocation.user_email ?? owner?.email ?? undefined,
      user_name: allocation.user_name ?? owner?.name,
    };
  }) as AllocationRow[];

  const allocationsByCartId = new Map(allocations.map((a) => [a.cart_id, a]));
  const swapRequests = ((swapRequestsData ?? []) as SwapRequestRow[]).map((s) => {
    const reqCart = cartsById.get(s.requester_cart_id);
    const tgtCart = cartsById.get(s.target_cart_id);
    return {
      ...s,
      requester_cart_number: reqCart?.cart_number,
      target_cart_number: tgtCart?.cart_number,
      requester_user_name:
        usersById.get(s.requester_user_id)?.name ??
        allocationsByCartId.get(s.requester_cart_id)?.user_name ??
        reqCart?.assigned_user_name,
      target_user_name:
        usersById.get(s.target_user_id)?.name ??
        allocationsByCartId.get(s.target_cart_id)?.user_name ??
        tgtCart?.assigned_user_name,
    };
  });

  const activeAnnouncement = (activeAnnouncementData ?? null) as DepotAnnouncement | null;
  const offDays = (offDaysData ?? []) as RiderOffDayRow[];

  type RawMitraHistoryRow = {
    id: string;
    cart_id: string;
    allocation_type: "REGULAR" | "DAILY" | "REPLACEMENT";
    status: "ALLOCATED" | "FINAL";
    created_at: string;
    allocation_cycles: { allocation_date: string } | Array<{ allocation_date: string }> | null;
  };

  const mitraHistory: MitraHistoryItem[] = ((mitraHistoryData ?? []) as RawMitraHistoryRow[]).map((row) => {
    const cycleInfo = Array.isArray(row.allocation_cycles) ? row.allocation_cycles[0] : row.allocation_cycles;
    return {
      id: row.id,
      allocation_date: cycleInfo?.allocation_date ?? row.created_at.slice(0, 10),
      cart_number: cartsById.get(row.cart_id)?.cart_number ?? "Cart",
      allocation_type: row.allocation_type,
      status: row.status,
      created_at: row.created_at,
    };
  });

  const replacementSessions = (replacementSessionsData ?? []) as ReplacementSession[];
  const replacementSession =
    replacementSessions.find((session) => session.user_id === user.id && session.status === "OPEN") ?? null;
  const replacementWindowActive = Boolean(replacementWindowData?.is_active);
  const allocatedCartIds = new Set(allocations.map((allocation) => allocation.cart_id));
  const available = cartRows.filter((cart) => cart.status === "ACTIVE" && !allocatedCartIds.has(cart.id)).length;
  const unavailable = cartRows.filter((cart) => cart.status === "UNAVAILABLE").length;
  const phase = getAllocationPhase(cycleRow, user.role, replacementSession, replacementWindowActive);
  const allocationDateLabel = cycleRow ? formatAllocationDate(cycleRow.allocation_date) : "Siklus berikutnya";
  const canManageAdmin = canManageAdminRole(authData.user.email);

  if (user.role === "ADMIN") {
    const { bagian, filter } = await searchParams;
    const reqHeaders = await headers();
    const host = (reqHeaders.get("x-forwarded-host") || reqHeaders.get("host") || "").toLowerCase();
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "").toLowerCase();
    const vercelEnv = process.env.VERCEL_ENV;
    const appEnv = (process.env.APP_ENV || "").toLowerCase();

    const isStagingHost = host.startsWith("staging.") || host.includes("sslip.io") || siteUrl.includes("staging.");
    const isProdHost =
      host === "www.jagocart.site" ||
      host === "jagocart.site" ||
      (!isStagingHost && (vercelEnv === "production" || appEnv === "production"));
    const envLabel = isStagingHost
      ? "Staging"
      : isProdHost
        ? "Produksi"
        : vercelEnv === "preview"
          ? "Preview"
          : "Testing";

    return (
      <AdminPreview
        section={bagian}
        initialCartFilter={filter}
        envLabel={envLabel}
        name={user.name}
        currentUserId={user.id}
        canManageAdmin={canManageAdmin}
        date={allocationDateLabel}
        cycle={cycleRow}
        phase={phase.label}
        carts={cartRows}
        allocations={allocations}
        users={users}
        replacementSessions={replacementSessions}
        activeAnnouncement={activeAnnouncement}
        offDays={offDays}
        queueError={replacementSessionsError?.message ?? null}
      />
    );
  }

  // Mitra (REGULAR & DAILY) Focused Operational Workspace
  const windowStart = replacementSession
    ? replacementSession.replacement_start
    : user.role === "DAILY"
      ? cycleRow?.daily_start
      : cycleRow?.regular_start;
  const windowEnd = replacementSession
    ? replacementSession.replacement_end
    : user.role === "DAILY"
      ? cycleRow?.daily_end
      : cycleRow?.regular_end;

  const incomingSwapCount = swapRequests.filter(
    (s) => s.status === "PENDING" && s.target_user_id === user.id,
  ).length;

  return (
    <div>
      <RealtimeRefresh includeUsers={false} />

      <MitraAppShell
        userName={user.name}
        userRole={user.role}
        userIdentifier={user.talenta_id ?? user.email ?? user.role}
        incomingSwapCount={incomingSwapCount}
        hasAnnouncement={Boolean(activeAnnouncement)}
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
              <div className="mitra-topbar-controls" style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span className={`role role-${user.role.toLowerCase()}`}>{user.role}</span>
                <ThemeToggle darkBar />
                <span className="mitra-desktop-only">
                  <LogoutButton dark />
                </span>
              </div>
            </div>
          </header>
        }
        topbarNode={
          <section className="topbar">
            <div>
              <p className="eyebrow">ALOKASI UNTUK {allocationDateLabel.toUpperCase()}</p>
              <h1>Halo, {user.name}</h1>
              {cycleRow ? (
                <p className="muted" style={{ margin: 0 }}>
                  Jadwal {user.role === "DAILY" ? "Daily" : "Regular"}:{" "}
                  <strong className="tabular">
                    {formatJakartaTime(user.role === "DAILY" ? cycleRow.daily_start : cycleRow.regular_start)}–
                    {formatJakartaTime(user.role === "DAILY" ? cycleRow.daily_end : cycleRow.regular_end)} WIB
                  </strong>
                </p>
              ) : null}
            </div>

            <div className="topbar-actions">
              <div className={`phase phase-${phase.tone}`}>
                <span className="dot" />
                <div>
                  <strong>{phase.label}</strong>
                  <WindowTimestamp
                    key={
                      cycleRow
                        ? `${cycleRow.id}-${cycleRow.status}-${cycleRow.regular_start}-${cycleRow.regular_end}-${cycleRow.daily_start}-${cycleRow.daily_end}`
                        : "no-cycle"
                    }
                    cycle={cycleRow}
                    role={user.role}
                    fallback={phase.detail}
                    replacementSession={replacementSession}
                    replacementWindowActive={replacementWindowActive}
                  />
                </div>
              </div>
            </div>
          </section>
        }
        announcementNode={<DepotAnnouncementBanner announcement={activeAnnouncement} />}
        pushBannerNode={<PushReminderBanner role={user.role} />}
        summaryNode={
          <section className="summary-grid" aria-label="Ringkasan cart">
            <SummaryCard label="Tersedia" value={available} tone="green" />
            <SummaryCard label="Terisi" value={allocations.length} tone="blue" />
            <SummaryCard label="Tidak tersedia" value={unavailable} tone="red" />
            <SummaryCard label="Total unit" value={cartRows.length} />
          </section>
        }
        boardNode={
          <section className="panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">PEMILIHAN UNIT</p>
                <h2>Daftar Cart Depot</h2>
              </div>
              <span className="badge badge-green">{available} tersedia</span>
            </div>

            <AllocationBoard
              carts={cartRows}
              allocations={allocations}
              swapRequests={swapRequests}
              offDays={offDays}
              currentUserId={user.id}
              cycleId={cycleRow?.id ?? null}
              cycleStatus={cycleRow?.status ?? null}
              replacementSession={replacementSession}
              allocationPaused={replacementWindowActive && !replacementSession}
              cycleLabel={phase.detail}
              isWindowOpen={phase.isWindowOpen}
              windowStart={windowStart}
              windowEnd={windowEnd}
              role={user.role}
            />
          </section>
        }
        historyNode={<MitraHistoryCard items={mitraHistory} />}
        footerNode={
          <footer className="footer">
            Masuk sebagai <strong>{user.name}</strong> ({user.talenta_id ?? user.email ?? user.role})
          </footer>
        }
      />
    </div>
  );
}

function DatabaseError({ message }: { message: string }) {
  console.error("Dashboard database error", message);

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <div className="auth-brand">
          <BrandMark light />
          <div className="auth-brand-meta">
            <strong>Jago Cart</strong>
            <span>Depot Bekasi Selatan</span>
          </div>
        </div>
        <p className="eyebrow">GANGGUAN DATA</p>
        <h1>Data belum bisa ditampilkan</h1>
        <p className="muted">Login berhasil, tetapi koneksi atau konfigurasi tabel Supabase sedang tidak siap.</p>
        <p className="muted">Silakan muat ulang beberapa saat lagi. Jika masalah berlanjut, hubungi Admin.</p>
        <p style={{ marginTop: 18 }}>
          <Link className="btn-secondary" href="/supabase-check">
            Buka pemeriksaan Supabase
          </Link>
        </p>
      </section>
    </main>
  );
}

function SummaryCard({ label, value, tone = "" }: { label: string; value: number; tone?: string }) {
  return (
    <div className={`summary-card ${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
