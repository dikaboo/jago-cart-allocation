import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { AllocationBoard } from "@/app/components/allocation-board";
import { AdminCartControls } from "@/app/components/admin-cart-controls";
import { LogoutButton } from "@/app/components/logout-button";
import { AdminCycleControls } from "@/app/components/admin-cycle-controls";
import { WindowTimestamp } from "@/app/components/window-timestamp";
import { RealtimeRefresh } from "@/app/components/realtime-refresh";
import { AdminAllocationHistory } from "@/app/components/admin-allocation-history";
import { AdminUserList } from "@/app/components/admin-user-list";
import { formatAllocationDate, getAllocationPhase, type AllocationRow, type CartRow, type CycleRow, type UserRow } from "@/app/lib/allocation";

export default async function Home() {
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();

  if (!authData.user) redirect("/login");

  const { data: profile, error: profileError } = await supabase
    .from("users")
    .select("id, employee_id, email, name, role, status")
    .eq("auth_user_id", authData.user.id)
    .maybeSingle();

  if (profileError) {
    return <DatabaseError message={profileError.message} />;
  }

  if (!profile) redirect("/onboarding");
  if (profile.status !== "ACTIVE") {
    await supabase.auth.signOut();
    redirect("/login?error=inactive");
  }

  const { data: cycleId, error: cycleSetupError } = await supabase.rpc("ensure_next_allocation_cycle");
  if (cycleSetupError) {
    return <DatabaseError message={cycleSetupError.message} />;
  }

  const [{ data: carts, error: cartsError }, { data: cycle, error: cycleError }] = await Promise.all([
    supabase.from("carts").select("id, cart_number, status").order("cart_number"),
    supabase.from("allocation_cycles").select("id, allocation_date, status, regular_start, regular_end, daily_start, daily_end, finalization_time").eq("id", cycleId).maybeSingle(),
  ]);

  if (cartsError || cycleError) {
    return <DatabaseError message={cartsError?.message ?? cycleError?.message ?? "Supabase query failed"} />;
  }

  const cartRows = (carts ?? []) as CartRow[];
  const user = profile as UserRow;
  const cycleRow = cycle as CycleRow | null;
  const allocationQuery = cycleRow
    ? supabase.from("allocation_monitoring").select("cart_id, user_id, employee_id, user_email, user_name, allocation_type, status").eq("allocation_cycle_id", cycleRow.id)
    : Promise.resolve({ data: [], error: null });
  const usersQuery = user.role === "ADMIN"
    ? supabase.from("users").select("id, employee_id, email, name, role, status")
    : Promise.resolve({ data: [user], error: null });
  // History is loaded lazily by the admin panel so the dashboard's critical
  // path only fetches data needed for the current allocation screen.
  const [allocationResult, usersResult] = await Promise.all([allocationQuery, usersQuery]);

  if (allocationResult.error || usersResult.error) {
    return <DatabaseError message={allocationResult.error?.message ?? usersResult.error?.message ?? "Supabase query failed"} />;
  }

  const allocations = (allocationResult.data ?? []) as AllocationRow[];
  const users = (usersResult.data ?? []) as UserRow[];
  const allocatedCartIds = new Set(allocations.map((allocation) => allocation.cart_id));
  const available = cartRows.filter((cart) => cart.status === "ACTIVE" && !allocatedCartIds.has(cart.id)).length;
  const unavailable = cartRows.filter((cart) => cart.status === "UNAVAILABLE").length;
  const phase = getAllocationPhase(cycleRow, user?.role ?? "REGULAR");
  const allocationDateLabel = cycleRow ? formatAllocationDate(cycleRow.allocation_date) : "Allocation cycle berikutnya";

  return (
    <main className="shell">
      <RealtimeRefresh includeUsers={user.role === "ADMIN"} />
      <header className="topbar">
        <div>
          <p className="eyebrow">JAGO CART ALLOCATION</p>
          <h1>Dashboard</h1>
        </div>
        <div className="topbar-actions">
          <div className={`phase phase-${phase.tone}`}>
            <span className="dot" />
            <div>
              <strong>{phase.label}</strong>
              <WindowTimestamp cycle={cycleRow} role={user?.role ?? "REGULAR"} fallback={phase.detail} />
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
            </>
          ) : (
            <AllocationBoard
              carts={cartRows}
              allocations={allocations}
              currentUserId={user?.id ?? null}
              cycleId={cycleRow?.id ?? null}
              cycleLabel={phase.detail}
              isWindowOpen={phase.isWindowOpen}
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
          <AdminUserList users={users} currentUserId={user.id} />
        </div>
      </section>

      {user?.role === "ADMIN" ? <AdminAllocationHistory rows={[]} /> : null}

      <footer className="footer">Logged in as {user?.name ?? "user"}</footer>
    </main>
  );
}

function DatabaseError({ message }: { message: string }) {
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <p className="eyebrow">DATABASE ERROR</p>
        <h1>Data belum bisa ditampilkan</h1>
        <p className="muted">Login berhasil, tetapi policy atau tabel Supabase belum siap.</p>
        <pre>{message}</pre>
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
