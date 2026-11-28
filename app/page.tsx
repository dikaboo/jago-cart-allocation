import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { AllocationBoard } from "@/app/components/allocation-board";
import { AdminCartControls } from "@/app/components/admin-cart-controls";
import { AdminReplacementControls } from "@/app/components/admin-replacement-controls";
import { AdminAllocationReassign } from "@/app/components/admin-allocation-reassign";
import { AdminManualAssignment } from "@/app/components/admin-manual-assignment";
import { LogoutButton } from "@/app/components/logout-button";
import { AdminCycleControls } from "@/app/components/admin-cycle-controls";
import { WindowTimestamp } from "@/app/components/window-timestamp";
import { RealtimeRefresh } from "@/app/components/realtime-refresh";
import { AdminAllocationHistory } from "@/app/components/admin-allocation-history";
import { AdminUserForm } from "@/app/components/admin-user-form";
import { AdminUserList } from "@/app/components/admin-user-list";
import { AdminTalentaMapping } from "@/app/components/admin-talenta-mapping";
import { canManageAdminRole } from "@/app/lib/admin-permissions";
import { formatAllocationDate, getAllocationPhase, type AllocationRow, type CartRow, type CycleRow, type ReplacementSession, type UserRow } from "@/app/lib/allocation";

export default async function Home() {
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();

  if (!authData.user) redirect("/login");

  const cycleSelect = "id, allocation_date, status, regular_start, regular_end, daily_start, daily_end, finalization_time";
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
          <p className="eyebrow">PENDAFTARAN DITERIMA</p>
          <h1>Menunggu verifikasi Admin</h1>
          <p className="muted">Talenta ID dan nama kamu sedang dicocokkan. Akun bisa digunakan untuk allocation setelah Admin menyetujui pendaftaran.</p>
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

  const [{ data: carts, error: cartsError }, { data: allocationsData, error: allocationsError }, { data: usersData, error: usersError }, { data: replacementSessionsData, error: replacementSessionsError }, { data: replacementWindowData, error: replacementWindowError }] = await Promise.all([
    supabase.from("carts").select("id, cart_number, status").order("cart_number"),
    cycleRow
      ? user.role === "ADMIN"
        ? supabase
          .from("allocations")
          .select("id, cart_id, user_id, allocation_type, status")
          .eq("allocation_cycle_id", cycleRow.id)
          .in("status", ["ALLOCATED", "FINAL"])
          .is("affected_at", null)
        : supabase.from("allocation_monitoring").select("cart_id, user_id, user_name, allocation_type, status").eq("allocation_cycle_id", cycleRow.id)
      : Promise.resolve({ data: [], error: null }),
    user.role === "ADMIN"
      ? supabase.from("users").select("id, employee_id, talenta_id, email, name, role, status")
      : Promise.resolve({ data: [user], error: null }),
    cycleRow
      ? supabase.from("replacement_sessions").select("id, user_id, source_cart_id, status, reason, replacement_start, replacement_end").eq("allocation_cycle_id", cycleRow.id).order("created_at", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    cycleRow
      ? supabase.from("replacement_window_status").select("is_active").eq("allocation_cycle_id", cycleRow.id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (cartsError || allocationsError || usersError || replacementSessionsError || replacementWindowError) {
    return <DatabaseError message={cartsError?.message ?? allocationsError?.message ?? usersError?.message ?? replacementSessionsError?.message ?? replacementWindowError?.message ?? "Supabase query failed"} />;
  }

  const cartRows = (carts ?? []) as CartRow[];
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
  const replacementSessions = (replacementSessionsData ?? []) as ReplacementSession[];
  const replacementSession = replacementSessions.find((session) => session.user_id === user.id && session.status === "OPEN") ?? null;
  const replacementWindowActive = Boolean(replacementWindowData?.is_active);
  const allocatedCartIds = new Set(allocations.map((allocation) => allocation.cart_id));
  const available = cartRows.filter((cart) => cart.status === "ACTIVE" && !allocatedCartIds.has(cart.id)).length;
  const unavailable = cartRows.filter((cart) => cart.status === "UNAVAILABLE").length;
  const phase = getAllocationPhase(cycleRow, user?.role ?? "REGULAR", replacementSession, replacementWindowActive);
  const allocationDateLabel = cycleRow ? formatAllocationDate(cycleRow.allocation_date) : "Allocation cycle berikutnya";
  const canManageAdmin = canManageAdminRole(authData.user.email);
  const windowStart = replacementSession ? replacementSession.replacement_start : user.role === "DAILY" ? cycleRow?.daily_start : cycleRow?.regular_start;
  const windowEnd = replacementSession ? replacementSession.replacement_end : user.role === "DAILY" ? cycleRow?.daily_end : cycleRow?.regular_end;

  return (
    <main className="shell">
      <RealtimeRefresh includeUsers={user.role === "ADMIN"} />
      <header className="topbar">
        <div>
          <p className="eyebrow">JAGO CART ALLOCATION</p>
          <h1>Depot Bekasi Selatan</h1>
        </div>
        <div className="topbar-actions">
          <div className={`phase phase-${phase.tone}`}>
            <span className="dot" />
            <div>
              <strong>{phase.label}</strong>
              <WindowTimestamp
                key={cycleRow ? `${cycleRow.id}-${cycleRow.status}-${cycleRow.regular_start}-${cycleRow.regular_end}-${cycleRow.daily_start}-${cycleRow.daily_end}` : "no-cycle"}
                cycle={cycleRow}
                role={user?.role ?? "REGULAR"}
                fallback={phase.detail}
                replacementSession={replacementSession}
                replacementWindowActive={replacementWindowActive}
              />
            </div>
          </div>
          <LogoutButton />
        </div>
      </header>

      <section className="summary-grid" aria-label="Ringkasan cart">
        <SummaryCard label="Total Cart" value={cartRows.length} />
        <SummaryCard label="Available" value={available} tone="green" />
        <SummaryCard label="Allocated" value={allocations.length} tone="blue" />
        <SummaryCard label="Unavailable" value={unavailable} tone="red" />
      </section>

      <section className="content-grid">
        <div className="panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">ALLOCATION DATE</p>
              <h2>{allocationDateLabel}</h2>
            </div>
            <span className="badge badge-green">{available} available</span>
          </div>
          {user?.role === "ADMIN" ? (
            <>
              <AdminCycleControls
                cycle={cycleRow}
                key={cycleRow ? `${cycleRow.id}-${cycleRow.regular_start}-${cycleRow.regular_end}-${cycleRow.daily_start}-${cycleRow.daily_end}` : "no-cycle"}
                phaseLabel={phase.label}
              />
              <AdminCartControls carts={cartRows} allocations={allocations} />
              {cycleRow ? <AdminManualAssignment cycleId={cycleRow.id} users={users} carts={cartRows} allocations={allocations} /> : null}
              {cycleRow ? <AdminAllocationReassign cycleId={cycleRow.id} users={users} carts={cartRows} allocations={allocations} /> : null}
              {cycleRow ? <AdminReplacementControls cycleId={cycleRow.id} users={users} carts={cartRows} sessions={replacementSessions} /> : null}
            </>
          ) : (
            <AllocationBoard
              carts={cartRows}
              allocations={allocations}
              currentUserId={user?.id ?? null}
              cycleId={cycleRow?.id ?? null}
              cycleStatus={cycleRow?.status ?? null}
              replacementSession={replacementSession}
              allocationPaused={replacementWindowActive && !replacementSession}
              cycleLabel={phase.detail}
              isWindowOpen={phase.isWindowOpen}
              windowStart={windowStart}
              windowEnd={windowEnd}
              role={user?.role ?? "REGULAR"}
            />
          )}
        </div>

        <div className="panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">USER ACCESS</p>
              <h2>Role access</h2>
            </div>
            <span className="badge">{users.length} users</span>
          </div>
          {user.role === "ADMIN" ? <AdminUserForm canManageAdminRole={canManageAdmin} /> : null}
          {user.role === "ADMIN" ? <AdminTalentaMapping users={users} /> : null}
          <AdminUserList users={users} currentUserId={user.id} canManageAdminRole={canManageAdmin} />
        </div>
      </section>

      {user?.role === "ADMIN" ? <AdminAllocationHistory rows={[]} /> : null}

      <footer className="footer">Logged in as {user?.name ?? "user"}</footer>
    </main>
  );
}

function DatabaseError({ message }: { message: string }) {
  console.error("Dashboard database error", message);

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <p className="eyebrow">DATABASE ERROR</p>
        <h1>Data belum bisa ditampilkan</h1>
        <p className="muted">Login berhasil, tetapi policy atau tabel Supabase belum siap.</p>
        <p className="muted">Silakan coba lagi beberapa saat. Jika masalah berlanjut, hubungi Admin.</p>
        <p><Link href="/supabase-check">Buka Supabase check</Link></p>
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
