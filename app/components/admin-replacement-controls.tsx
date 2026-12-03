"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Toast } from "@/app/components/toast";
import { formatJakartaTime, type AllocationRow } from "@/app/lib/allocation";
import { broadcastRealtimeEvent } from "@/app/lib/realtime";
import styles from "./admin-preview.module.css";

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
  allocations?: AllocationRow[];
};

export function AdminReplacementControls({ cycleId, users, carts, sessions, allocations = [] }: Props) {
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [userId, setUserId] = useState("");
  const [sourceCartId, setSourceCartId] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [reason, setReason] = useState("MAINTENANCE");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{ type: "success" | "error"; title: string; message: string } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  const userName = useCallback(
    (id: string) => users.find((user) => user.id === id)?.name ?? "Pengguna tidak ditemukan",
    [users],
  );

  const eligibleUsers = useMemo(
    () =>
      [...users]
        .filter((user) => user.status === "ACTIVE" && user.role !== "ADMIN")
        .sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" })),
    [users],
  );

  const visibleEligibleUsers = useMemo(() => {
    const query = userSearch.trim().toLowerCase();
    if (!query) return eligibleUsers;
    return eligibleUsers.filter((user) =>
      [user.name, user.email ?? ""].some((value) => value.toLowerCase().includes(query)),
    );
  }, [eligibleUsers, userSearch]);

  const unavailableCarts = useMemo(
    () =>
      [...carts]
        .filter((cart) => cart.status === "UNAVAILABLE")
        .sort((a, b) => a.cart_number.localeCompare(b.cart_number, "en", { numeric: true })),
    [carts],
  );

  // Prioritize OPEN sessions at the top, followed by completed/historical sessions
  const sortedSessions = useMemo(
    () =>
      [...sessions].sort((a, b) => {
        const openFirst = Number(b.status === "OPEN") - Number(a.status === "OPEN");
        if (openFirst !== 0) return openFirst;
        return userName(a.user_id).localeCompare(userName(b.user_id), "id", { sensitivity: "base" });
      }),
    [sessions, userName],
  );

  const replacementCartByUser = useMemo(() => {
    const map = new Map<string, string>();
    for (const alloc of allocations) {
      if (alloc.allocation_type === "REPLACEMENT") {
        const cart = carts.find((c) => c.id === alloc.cart_id);
        if (cart) map.set(alloc.user_id, cart.cart_number);
      }
    }
    return map;
  }, [allocations, carts]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setDrawerOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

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
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Sesi replacement gagal dibuat.";
        setError(message);
        setToast({ type: "error", title: "Gagal membuat replacement", message });
        return;
      }

      const targetName = userName(userId);
      setUserId("");
      setSourceCartId("");
      setUserSearch("");
      setReason("MAINTENANCE");
      setDrawerOpen(false);
      setToast({
        type: "success",
        title: "Sesi replacement dibuat",
        message: `${targetName} dapat memilih cart pengganti sesuai jendela replacement.`,
      });
      void broadcastRealtimeEvent("replacement_updated", { cycleId, userId });
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "Gagal membuat replacement", message });
    } finally {
      setBusy(false);
    }
  }

  function cartNumber(id: string) {
    return carts.find((cart) => cart.id === id)?.cart_number ?? "Cart tidak ditemukan";
  }

  function renderSessionStatus(session: ReplacementSessionRow) {
    if (session.status === "COMPLETED") {
      const resultCart = replacementCartByUser.get(session.user_id);
      return (
        <span className={`${styles.statusPill} ${styles.statusDone}`}>
          Selesai{resultCart ? ` → ${resultCart}` : ""}
        </span>
      );
    }
    if (session.status !== "OPEN") {
      return <span className={`${styles.statusPill} ${styles.statusDone}`}>{session.status}</span>;
    }
    const startMs = Date.parse(session.replacement_start);
    const endMs = Date.parse(session.replacement_end);
    if (now < startMs) {
      return <span className={`${styles.statusPill} ${styles.statusWait}`}>Terbuka · Menunggu jam</span>;
    }
    if (now < endMs) {
      return <span className={`${styles.statusPill} ${styles.statusAvail}`}>Berlangsung</span>;
    }
    return <span className={`${styles.statusPill} ${styles.statusDanger}`}>Waktu habis</span>;
  }

  const openCount = sessions.filter((s) => s.status === "OPEN").length;

  return (
    <>
      {toast ? <Toast {...toast} onClose={closeToast} /> : null}

      <div className={styles.workspaceCard}>
        <div className={styles.toolbar}>
          <div>
            <h3 className={styles.cardTitle} style={{ marginBottom: 2 }}>
              Daftar Sesi Replacement
            </h3>
            <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
              Sesi terbuka ditampilkan lebih dulu. Sesi selesai menyimpan jam historis dan cart penggantinya.
            </p>
          </div>
          <div className={styles.toolbarRight}>
            <span className="badge">{openCount} terbuka</span>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setError("");
                setDrawerOpen(true);
              }}
            >
              + Buat replacement
            </button>
          </div>
        </div>

        {sortedSessions.length === 0 ? (
          <div className={styles.emptyState}>
            <p>Belum ada sesi replacement pada siklus alokasi ini.</p>
            <button type="button" className="btn-secondary" onClick={() => setDrawerOpen(true)}>
              Buat replacement pertama
            </button>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.dataTable}>
              <thead>
                <tr>
                  <th>Pengguna</th>
                  <th>Cart asal</th>
                  <th>Jam pilihan (WIB)</th>
                  <th>Alasan</th>
                  <th>Status & Hasil</th>
                </tr>
              </thead>
              <tbody>
                {sortedSessions.map((session) => (
                  <tr key={session.id}>
                    <td>
                      <strong style={{ fontWeight: 600 }}>{userName(session.user_id)}</strong>
                    </td>
                    <td>
                      <span className={styles.monoCode}>{cartNumber(session.source_cart_id)}</span>
                    </td>
                    <td className="tabular">
                      <span className={styles.monoCode} style={{ fontWeight: 500 }}>
                        {formatJakartaTime(session.replacement_start)}–{formatJakartaTime(session.replacement_end)} WIB
                      </span>
                    </td>
                    <td>
                      <span style={{ color: "var(--text-secondary)", fontSize: 12.5 }}>{session.reason}</span>
                    </td>
                    <td>{renderSessionStatus(session)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Replacement Slide-over Drawer */}
      {drawerOpen ? (
        <div className={styles.drawerBackdrop} role="presentation" onMouseDown={() => setDrawerOpen(false)}>
          <aside
            className={styles.drawerPanel}
            role="dialog"
            aria-modal="true"
            aria-labelledby="replacement-drawer-title"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <header className={styles.drawerHeader}>
              <h2 id="replacement-drawer-title" className={styles.drawerTitle}>
                Buat sesi replacement
              </h2>
              <button
                type="button"
                className={styles.drawerClose}
                onClick={() => setDrawerOpen(false)}
                aria-label="Tutup formulir replacement"
              >
                ×
              </button>
            </header>

            <div className={styles.drawerBody}>
              <p className="muted" style={{ margin: 0 }}>
                Pilih pengguna yang cart awalnya tidak tersedia. Pengguna akan mendapat jendela khusus setelah sesi
                Regular berakhir.
              </p>

              {error ? <p className="form-error">{error}</p> : null}

              {unavailableCarts.length === 0 ? (
                <div className={styles.impactAlert}>
                  Belum ada cart berstatus <strong>Tidak tersedia</strong>. Tandai cart kendala terlebih dahulu di menu{" "}
                  <strong>Cart & alokasi</strong> sebelum membuat sesi replacement.
                </div>
              ) : null}

              <div className={styles.fieldStack}>
                <label className={styles.fieldLabel}>
                  Cari pengguna terdampak
                  <input
                    className={styles.fieldControl}
                    placeholder="Ketik nama atau email..."
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    disabled={busy}
                  />
                </label>

                <label className={styles.fieldLabel}>
                  Pengguna
                  <select
                    className={styles.fieldControl}
                    value={userId}
                    onChange={(e) => setUserId(e.target.value)}
                    disabled={busy}
                  >
                    <option value="">Pilih pengguna...</option>
                    {visibleEligibleUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} · {u.role}
                      </option>
                    ))}
                  </select>
                </label>

                <label className={styles.fieldLabel}>
                  Cart asal (Tidak tersedia)
                  <select
                    className={styles.fieldControl}
                    value={sourceCartId}
                    onChange={(e) => setSourceCartId(e.target.value)}
                    disabled={busy}
                  >
                    <option value="">Pilih nomor cart...</option>
                    {unavailableCarts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.cart_number}
                      </option>
                    ))}
                  </select>
                </label>

                <label className={styles.fieldLabel}>
                  Alasan pergantian
                  <input
                    className={styles.fieldControl}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Contoh: MAINTENANCE / Roda rusak"
                    disabled={busy}
                  />
                </label>

                <button
                  type="button"
                  className="btn-primary"
                  disabled={!userId || !sourceCartId || busy}
                  onClick={() => void createSession()}
                >
                  {busy ? "Menyimpan..." : "Simpan sesi replacement"}
                </button>
              </div>
            </div>
          </aside>
        </div>
      ) : null}
    </>
  );
}
