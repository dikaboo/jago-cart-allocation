"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Toast } from "@/app/components/toast";
import { broadcastRealtimeEvent } from "@/app/lib/realtime";

type User = {
  id: string;
  name: string;
  email: string | null;
  role: "REGULAR" | "DAILY" | "ADMIN";
  status: "ACTIVE" | "INACTIVE" | "PENDING";
};

type Cart = {
  id: string;
  cart_number: string;
  status: "ACTIVE" | "UNAVAILABLE";
};

export type ReplacementSessionRow = {
  id: string;
  user_id: string;
  source_cart_id: string;
  status: "OPEN" | "COMPLETED" | "EXPIRED" | "CANCELLED";
  reason: string;
  replacement_start: string;
  replacement_end: string;
};

type Props = {
  cycleId: string;
  users: User[];
  carts: Cart[];
  sessions: ReplacementSessionRow[];
};

export function AdminReplacementControls({ cycleId, users, carts, sessions }: Props) {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [sourceCartId, setSourceCartId] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [reason, setReason] = useState("MAINTENANCE");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{ type: "success" | "error"; title: string; message: string } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  const userName = useCallback((id: string) => users.find((user) => user.id === id)?.name ?? "User tidak ditemukan", [users]);

  const eligibleUsers = useMemo(() => [...users]
    .filter((user) => user.status === "ACTIVE" && user.role !== "ADMIN")
    .sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" })), [users]);
  const visibleEligibleUsers = useMemo(() => {
    const query = userSearch.trim().toLowerCase();
    if (!query) return eligibleUsers;
    return eligibleUsers.filter((user) => [user.name, user.email ?? ""].some((value) => value.toLowerCase().includes(query)));
  }, [eligibleUsers, userSearch]);
  const unavailableCarts = useMemo(() => [...carts]
    .filter((cart) => cart.status === "UNAVAILABLE")
    .sort((a, b) => a.cart_number.localeCompare(b.cart_number, "en", { numeric: true })), [carts]);
  const sortedSessions = useMemo(() => [...sessions].sort((a, b) => userName(a.user_id).localeCompare(userName(b.user_id), "id", { sensitivity: "base" })), [sessions, userName]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  async function createSession() {
    if (!userId || !sourceCartId || busy) return;
    setBusy(true);
    setError("");

    try {
      const response = await fetch("/api/admin/replacements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId, userId, sourceCartId, reason }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Replacement session gagal dibuat.";
        setError(message);
        setToast({ type: "error", title: "Replacement gagal", message });
        return;
      }

      setUserId("");
      setSourceCartId("");
      setUserSearch("");
      setReason("MAINTENANCE");
      setToast({ type: "success", title: "User masuk replacement", message: "User akan memilih cart pada Replacement Window." });
      // The database trigger is the primary signal. This explicit admin-side
      // broadcast is a fast fallback for dashboards that joined just before
      // the session row was created.
      void broadcastRealtimeEvent("replacement_updated", { cycleId, userId });
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "Replacement gagal", message });
    } finally {
      setBusy(false);
    }
  }

  function cartNumber(id: string) {
    return carts.find((cart) => cart.id === id)?.cart_number ?? "Cart tidak ditemukan";
  }

  function sessionLabel(session: ReplacementSessionRow) {
    if (session.status !== "OPEN") return session.status;
    if (now < Date.parse(session.replacement_start)) return "MENUNGGU";
    if (now < Date.parse(session.replacement_end)) return "AKTIF";
    return "EXPIRED";
  }

  return (
    <section className="admin-replacement-panel">
      {toast ? <Toast {...toast} onClose={closeToast} /> : null}
      <div className="admin-section-heading">
        <div>
          <p className="eyebrow">REPLACEMENT WINDOW</p>
          <h3>Cap user terdampak</h3>
        </div>
        <span className="badge">{sessions.filter((session) => session.status === "OPEN").length} pending</span>
      </div>
      <p className="muted">Pilih user dan cart maintenance. User ini tidak ikut Regular/Daily normal dan hanya bisa memilih pada Replacement Window.</p>
      <label className="admin-replacement-search">
        Cari user terdampak
        <input value={userSearch} onChange={(event) => setUserSearch(event.target.value)} disabled={busy} placeholder="Ketik nama atau email" />
      </label>
      <div className="admin-replacement-form">
        <label>
          User terdampak
          <select value={userId} onChange={(event) => setUserId(event.target.value)} disabled={busy}>
            <option value="">Pilih user</option>
            {visibleEligibleUsers.map((user) => <option key={user.id} value={user.id}>{user.name} · {user.role}</option>)}
          </select>
        </label>
        <label>
          Cart maintenance
          <select value={sourceCartId} onChange={(event) => setSourceCartId(event.target.value)} disabled={busy}>
            <option value="">Pilih cart</option>
            {unavailableCarts.map((cart) => <option key={cart.id} value={cart.id}>{cart.cart_number}</option>)}
          </select>
        </label>
        <label>
          Alasan
          <input value={reason} onChange={(event) => setReason(event.target.value)} disabled={busy} placeholder="Contoh: maintenance" />
        </label>
        <button className="window-action" disabled={!userId || !sourceCartId || busy} onClick={() => void createSession()} type="button">
          {busy ? "Menyimpan..." : "Masukkan replacement"}
        </button>
      </div>
      {error ? <p className="form-error allocation-error">{error}</p> : null}
      {sessions.length ? (
        <div className="replacement-session-list">
          {sortedSessions.map((session) => (
            <div className="replacement-session-row" key={session.id}>
              <strong>{userName(session.user_id)}</strong>
              <span>{cartNumber(session.source_cart_id)}</span>
              <span>{sessionLabel(session)}</span>
            </div>
          ))}
        </div>
      ) : <p className="muted">Belum ada user yang perlu replacement pada cycle ini.</p>}
    </section>
  );
}
