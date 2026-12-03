"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/app/components/confirm-dialog";
import { Toast } from "@/app/components/toast";
import { broadcastRealtimeEvent } from "@/app/lib/realtime";
import type { AllocationRow, CartRow, UserRow } from "@/app/lib/allocation";
import styles from "./admin-preview.module.css";

export type CartFilterKey = "all" | "available" | "allocated" | "unavailable";

type Props = {
  cycleId: string | null;
  carts: CartRow[];
  allocations: AllocationRow[];
  users: UserRow[];
  initialFilter?: CartFilterKey;
  onFilterChange?: (nextFilter: CartFilterKey) => void;
};

function reasonDisplay(reason?: CartRow["unavailable_reason"]) {
  if (reason === "MAINTENANCE") return "Maintenance";
  if (reason === "DAMAGED") return "Rusak";
  return null;
}

export function AdminCartWorkspace({
  cycleId,
  carts,
  allocations,
  users,
  initialFilter = "all",
  onFilterChange,
}: Props) {
  const router = useRouter();
  const [internalFilter, setInternalFilter] = useState<CartFilterKey>(initialFilter);
  const filter = onFilterChange ? initialFilter : internalFilter;
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [search, setSearch] = useState("");
  const [selectedCartId, setSelectedCartId] = useState<string | null>(null);
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());

  // Drawer form states
  const [unavailReason, setUnavailReason] = useState<"MAINTENANCE" | "DAMAGED" | "OTHER">("MAINTENANCE");
  const [unavailNotes, setUnavailNotes] = useState("");
  const [assignUserSearch, setAssignUserSearch] = useState("");
  const [assignUserId, setAssignUserId] = useState("");
  const [assignReason, setAssignReason] = useState("ADMIN_MANUAL_ASSIGNMENT");
  const [reassignTargetUserId, setReassignTargetUserId] = useState("");
  const [reassignReason, setReassignReason] = useState("ADMIN_REASSIGNMENT");
  const [busy, setBusy] = useState(false);
  const [drawerError, setDrawerError] = useState("");
  const [toast, setToast] = useState<{ type: "success" | "error"; title: string; message: string } | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const closeToast = useCallback(() => setToast(null), []);

  function handleChangeFilter(next: CartFilterKey) {
    setInternalFilter(next);
    onFilterChange?.(next);
  }

  const allocationByCart = useMemo(() => {
    const map = new Map<string, AllocationRow>();
    allocations.forEach((allocation) => map.set(allocation.cart_id, allocation));
    return map;
  }, [allocations]);

  const usersById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const activeAllocatedUserIds = useMemo(
    () => new Set(allocations.filter((a) => a.status === "ALLOCATED").map((a) => a.user_id)),
    [allocations],
  );

  const eligibleUsers = useMemo(() => {
    const q = assignUserSearch.trim().toLowerCase();
    return users
      .filter((u) => u.status === "ACTIVE" && u.role !== "ADMIN" && !activeAllocatedUserIds.has(u.id))
      .filter((u) => !q || [u.name, u.email ?? "", u.talenta_id ?? "", u.employee_id ?? ""].some((v) => v.toLowerCase().includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name, "id-ID", { sensitivity: "base", numeric: true }));
  }, [activeAllocatedUserIds, assignUserSearch, users]);

  const counts = useMemo(() => {
    let available = 0;
    let allocated = 0;
    let unavailable = 0;
    for (const cart of carts) {
      const hasAlloc = allocationByCart.has(cart.id);
      if (cart.status === "UNAVAILABLE") unavailable += 1;
      else if (hasAlloc) allocated += 1;
      else available += 1;
    }
    return { all: carts.length, available, allocated, unavailable };
  }, [allocationByCart, carts]);

  const visibleCarts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return carts.filter((cart) => {
      const alloc = allocationByCart.get(cart.id);
      const owner = alloc ? usersById.get(alloc.user_id) : undefined;
      const isUnavail = cart.status === "UNAVAILABLE";
      const isAlloc = Boolean(alloc);
      const isAvail = !isUnavail && !isAlloc;

      if (filter === "available" && !isAvail) return false;
      if (filter === "allocated" && !isAlloc) return false;
      if (filter === "unavailable" && !isUnavail) return false;

      if (!q) return true;
      return [
        cart.cart_number,
        alloc?.user_name ?? owner?.name ?? "",
        owner?.talenta_id ?? "",
        cart.notes ?? "",
        reasonDisplay(cart.unavailable_reason) ?? "",
      ].some((val) => val.toLowerCase().includes(q));
    });
  }, [allocationByCart, carts, filter, search, usersById]);

  const selectedCart = useMemo(
    () => (selectedCartId ? carts.find((c) => c.id === selectedCartId) ?? null : null),
    [carts, selectedCartId],
  );
  const selectedAllocation = selectedCart ? allocationByCart.get(selectedCart.id) ?? null : null;
  const selectedOwner = selectedAllocation ? usersById.get(selectedAllocation.user_id) ?? null : null;

  function openCartDrawer(cart: CartRow) {
    setSelectedCartId(cart.id);
    setUnavailReason(cart.unavailable_reason ?? "MAINTENANCE");
    setUnavailNotes(cart.notes ?? "");
    setAssignUserSearch("");
    setAssignUserId("");
    setAssignReason("ADMIN_MANUAL_ASSIGNMENT");
    setReassignTargetUserId("");
    setReassignReason("ADMIN_REASSIGNMENT");
    setDrawerError("");
  }

  const closeDrawer = useCallback(() => {
    const previousId = selectedCartId;
    setSelectedCartId(null);
    setDrawerError("");
    if (previousId) {
      window.requestAnimationFrame(() => {
        rowRefs.current.get(previousId)?.focus();
      });
    }
  }, [selectedCartId]);

  useEffect(() => {
    if (!selectedCartId) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !confirmState) closeDrawer();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeDrawer, confirmState, selectedCartId]);

  async function submitStatusChange(cart: CartRow, activate: boolean) {
    setBusy(true);
    setDrawerError("");
    try {
      const response = await fetch("/api/admin/carts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cartId: cart.id,
          status: activate ? "ACTIVE" : "UNAVAILABLE",
          reason: activate ? undefined : unavailReason,
          notes: activate ? undefined : unavailNotes,
        }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Status cart gagal diubah.";
        setDrawerError(message);
        setToast({ type: "error", title: "Gagal memperbarui status", message });
        return;
      }
      await broadcastRealtimeEvent("cart_updated", { cartId: cart.id });
      setToast({
        type: "success",
        title: "Status cart diperbarui",
        message: `${cart.cart_number} kini berstatus ${activate ? "Tersedia" : "Tidak tersedia"}.`,
      });
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setDrawerError(message);
      setToast({ type: "error", title: "Gagal memperbarui status", message });
    } finally {
      setBusy(false);
    }
  }

  async function submitManualAssign(cart: CartRow) {
    if (!cycleId || !assignUserId) return;
    setBusy(true);
    setDrawerError("");
    try {
      const targetUser = usersById.get(assignUserId);
      const response = await fetch("/api/admin/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cycleId,
          userId: assignUserId,
          cartId: cart.id,
          reason: assignReason,
        }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Penugasan cart gagal disimpan.";
        setDrawerError(message);
        setToast({ type: "error", title: "Penugasan gagal", message });
        return;
      }
      setAssignUserId("");
      setToast({
        type: "success",
        title: "Cart berhasil ditetapkan",
        message: `${cart.cart_number} ditetapkan ke ${targetUser?.name ?? "pengguna"}.`,
      });
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setDrawerError(message);
      setToast({ type: "error", title: "Penugasan gagal", message });
    } finally {
      setBusy(false);
    }
  }

  async function submitReassign(cart: CartRow, allocation: AllocationRow) {
    if (!cycleId || !reassignTargetUserId) return;
    setBusy(true);
    setDrawerError("");
    try {
      const targetUser = usersById.get(reassignTargetUserId);
      const response = await fetch("/api/admin/reassign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cycleId,
          allocationId: allocation.id,
          targetUserId: reassignTargetUserId,
          reason: reassignReason,
        }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Pemindahan alokasi gagal dilakukan.";
        setDrawerError(message);
        setToast({ type: "error", title: "Pemindahan gagal", message });
        return;
      }
      await broadcastRealtimeEvent("allocation_updated", { cycleId, cartId: cart.id });
      setReassignTargetUserId("");
      setToast({
        type: "success",
        title: "Alokasi dipindahkan",
        message: `${cart.cart_number} dipindahkan ke ${targetUser?.name ?? "pengguna baru"}.`,
      });
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setDrawerError(message);
      setToast({ type: "error", title: "Pemindahan gagal", message });
    } finally {
      setBusy(false);
    }
  }

  const filterLabels: Array<[CartFilterKey, string, number]> = [
    ["all", "Semua", counts.all],
    ["available", "Tersedia", counts.available],
    ["allocated", "Terisi", counts.allocated],
    ["unavailable", "Tidak tersedia", counts.unavailable],
  ];

  return (
    <>
      {toast ? <Toast {...toast} onClose={closeToast} /> : null}

      <div className={styles.workspaceCard}>
        <div className={styles.toolbar}>
          <div className={styles.filterTabs} role="tablist" aria-label="Filter status cart">
            {filterLabels.map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                className={`${styles.filterTab} ${filter === key ? styles.filterTabActive : ""}`}
                onClick={() => handleChangeFilter(key)}
              >
                <span>{label}</span>
                <span className={styles.filterCount}>{count}</span>
              </button>
            ))}
          </div>

          <div className={styles.toolbarRight}>
            <div className={styles.searchWrap}>
              <input
                aria-label="Cari nomor cart atau nama pengguna"
                className={styles.searchInput}
                placeholder="Cari BKS-017 atau nama pengguna..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className={styles.viewSwitch} role="group" aria-label="Mode tampilan daftar cart">
              <button
                type="button"
                className={`${styles.viewSwitchBtn} ${viewMode === "table" ? styles.viewSwitchBtnActive : ""}`}
                onClick={() => setViewMode("table")}
              >
                Tabel
              </button>
              <button
                type="button"
                className={`${styles.viewSwitchBtn} ${viewMode === "grid" ? styles.viewSwitchBtnActive : ""}`}
                onClick={() => setViewMode("grid")}
              >
                Peta Grid
              </button>
            </div>
          </div>
        </div>

        {visibleCarts.length === 0 ? (
          <div className={styles.emptyState}>
            <p>
              Tidak ditemukan cart untuk filter ini
              {search ? (
                <>
                  {" "}
                  dengan kata kunci <strong>&ldquo;{search}&rdquo;</strong>
                </>
              ) : null}
              .
            </p>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setSearch("");
                handleChangeFilter("all");
              }}
            >
              Hapus filter
            </button>
          </div>
        ) : viewMode === "table" ? (
          <div className={styles.tableWrap}>
            <table className={styles.dataTable}>
              <thead>
                <tr>
                  <th>Nomor cart</th>
                  <th>Status</th>
                  <th>Pengguna</th>
                  <th>Jenis alokasi</th>
                  <th style={{ textAlign: "right" }}>Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {visibleCarts.map((cart) => {
                  const alloc = allocationByCart.get(cart.id);
                  const owner = alloc ? usersById.get(alloc.user_id) : undefined;
                  const isUnavail = cart.status === "UNAVAILABLE";
                  const reasonText = isUnavail ? reasonDisplay(cart.unavailable_reason) : null;
                  const selected = selectedCartId === cart.id;

                  return (
                    <tr
                      key={cart.id}
                      ref={(node) => {
                        if (node) rowRefs.current.set(cart.id, node);
                        else rowRefs.current.delete(cart.id);
                      }}
                      tabIndex={0}
                      className={`${styles.dataRow} ${selected ? styles.dataRowSelected : ""}`}
                      onClick={() => openCartDrawer(cart)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openCartDrawer(cart);
                        }
                      }}
                    >
                      <td>
                        <span className={styles.monoCode}>{cart.cart_number}</span>
                      </td>
                      <td>
                        {isUnavail ? (
                          <span className={`${styles.statusPill} ${styles.statusDanger}`}>
                            Tidak tersedia{reasonText ? ` · ${reasonText}` : ""}
                          </span>
                        ) : alloc ? (
                          <span className={`${styles.statusPill} ${styles.statusAlloc}`}>Terisi</span>
                        ) : (
                          <span className={`${styles.statusPill} ${styles.statusAvail}`}>Tersedia</span>
                        )}
                      </td>
                      <td>
                        {alloc ? (
                          <div>
                            <strong style={{ fontWeight: 600 }}>{alloc.user_name ?? owner?.name ?? "Mitra"}</strong>
                            {owner?.talenta_id ? (
                              <span style={{ display: "block", fontSize: 11.5, color: "var(--text-secondary)" }}>
                                {owner.talenta_id}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span style={{ color: "var(--text-muted)" }}>—</span>
                        )}
                      </td>
                      <td>
                        {alloc ? (
                          <span className={`role role-${alloc.allocation_type.toLowerCase()}`}>
                            {alloc.allocation_type}
                          </span>
                        ) : cart.notes ? (
                          <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>{cart.notes}</span>
                        ) : (
                          <span style={{ color: "var(--text-muted)" }}>—</span>
                        )}
                      </td>
                      <td className={styles.rowActionHint}>Kelola ›</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className={styles.gridPad}>
            <div className="cart-grid">
              {visibleCarts.map((cart) => {
                const alloc = allocationByCart.get(cart.id);
                const isUnavail = cart.status === "UNAVAILABLE";
                const reasonText = isUnavail ? reasonDisplay(cart.unavailable_reason) : null;
                const cls = [
                  "cart-chip",
                  isUnavail ? "cart-chip-unavailable" : "",
                  alloc && !isUnavail ? "cart-chip-allocated" : "",
                ]
                  .filter(Boolean)
                  .join(" ");

                return (
                  <button
                    key={cart.id}
                    ref={(node) => {
                      if (node) rowRefs.current.set(cart.id, node);
                      else rowRefs.current.delete(cart.id);
                    }}
                    type="button"
                    className={cls}
                    onClick={() => openCartDrawer(cart)}
                  >
                    {cart.cart_number}
                    {isUnavail ? (
                      <small>{reasonText ?? "Tidak tersedia"}</small>
                    ) : alloc ? (
                      <small>{alloc.user_name ?? "Terisi"}</small>
                    ) : (
                      <small style={{ color: "var(--status-avail-text)" }}>Tersedia</small>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Contextual Slide-over Drawer for Selected Cart */}
      {selectedCart ? (
        <div className={styles.drawerBackdrop} role="presentation" onMouseDown={closeDrawer}>
          <aside
            className={styles.drawerPanel}
            role="dialog"
            aria-modal="true"
            aria-labelledby="cart-drawer-title"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <header className={styles.drawerHeader}>
              <div className={styles.drawerTitleGroup}>
                <h2 id="cart-drawer-title" className={`${styles.drawerTitle} ${styles.drawerTitleMono}`}>
                  {selectedCart.cart_number}
                </h2>
                {selectedCart.status === "UNAVAILABLE" ? (
                  <span className={`${styles.statusPill} ${styles.statusDanger}`}>Tidak tersedia</span>
                ) : selectedAllocation ? (
                  <span className={`${styles.statusPill} ${styles.statusAlloc}`}>Terisi</span>
                ) : (
                  <span className={`${styles.statusPill} ${styles.statusAvail}`}>Tersedia</span>
                )}
              </div>
              <button
                type="button"
                className={styles.drawerClose}
                onClick={closeDrawer}
                aria-label="Tutup panel detail cart"
              >
                ×
              </button>
            </header>

            <div className={styles.drawerBody}>
              {drawerError ? <p className="form-error">{drawerError}</p> : null}

              {/* 1. Current Allocation Context */}
              <section className={`${styles.drawerSection} ${styles.drawerSectionWhite}`}>
                <h3 className={styles.drawerSectionTitle}>Status & Pengguna Saat Ini</h3>
                <dl className={styles.kvList}>
                  <div className={styles.kvRow}>
                    <dt>Kondisi unit</dt>
                    <dd>
                      {selectedCart.status === "UNAVAILABLE"
                        ? `Tidak tersedia${reasonDisplay(selectedCart.unavailable_reason) ? ` (${reasonDisplay(selectedCart.unavailable_reason)})` : ""}`
                        : "Aktif / Siap operasional"}
                    </dd>
                  </div>
                  {selectedCart.notes ? (
                    <div className={styles.kvRow}>
                      <dt>Catatan</dt>
                      <dd>{selectedCart.notes}</dd>
                    </div>
                  ) : null}
                  <div className={styles.kvRow}>
                    <dt>Pengguna siklus ini</dt>
                    <dd>
                      {selectedAllocation
                        ? `${selectedAllocation.user_name ?? selectedOwner?.name ?? "Mitra"} (${selectedAllocation.allocation_type})`
                        : "Belum ada pengguna"}
                    </dd>
                  </div>
                  {selectedOwner?.talenta_id ? (
                    <div className={styles.kvRow}>
                      <dt>Talenta ID</dt>
                      <dd className={styles.monoCode}>{selectedOwner.talenta_id}</dd>
                    </div>
                  ) : null}
                </dl>
              </section>

              {/* 2. Contextual Allocation Actions (Manual Assign OR Reassign) */}
              {cycleId && selectedCart.status === "ACTIVE" && !selectedAllocation ? (
                <section className={styles.drawerSection}>
                  <h3 className={styles.drawerSectionTitle}>Tetapkan ke Pengguna (Manual Assign)</h3>
                  <div className={styles.fieldStack}>
                    <label className={styles.fieldLabel}>
                      Cari mitra aktif
                      <input
                        className={styles.fieldControl}
                        placeholder="Ketik nama, email, atau Talenta ID..."
                        value={assignUserSearch}
                        onChange={(e) => setAssignUserSearch(e.target.value)}
                        disabled={busy}
                      />
                    </label>
                    <label className={styles.fieldLabel}>
                      Pilih mitra ({eligibleUsers.length} belum dapat cart)
                      <select
                        className={styles.fieldControl}
                        value={assignUserId}
                        onChange={(e) => setAssignUserId(e.target.value)}
                        disabled={busy}
                      >
                        <option value="">Pilih mitra tujuan...</option>
                        {eligibleUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} · {u.role}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={styles.fieldLabel}>
                      Catatan audit
                      <input
                        className={styles.fieldControl}
                        value={assignReason}
                        onChange={(e) => setAssignReason(e.target.value)}
                        disabled={busy}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={!assignUserId || busy}
                      onClick={() => {
                        const target = usersById.get(assignUserId);
                        setConfirmState({
                          title: `Tetapkan ${selectedCart.cart_number}?`,
                          confirmLabel: "Tetapkan cart",
                          message: `${selectedCart.cart_number} akan diberikan langsung ke ${target?.name ?? "mitra terpilih"} dan dicatat di audit log.`,
                          onConfirm: () => submitManualAssign(selectedCart),
                        });
                      }}
                    >
                      {busy ? "Menyimpan..." : `Tetapkan ${selectedCart.cart_number}`}
                    </button>
                  </div>
                </section>
              ) : null}

              {cycleId && selectedAllocation && selectedAllocation.status === "ALLOCATED" ? (
                <section className={styles.drawerSection}>
                  <h3 className={styles.drawerSectionTitle}>Pindahkan Alokasi (Reassign)</h3>
                  <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
                    Gunakan bila pengguna salah memilih cart. Riwayat lama tetap tersimpan untuk audit.
                  </p>
                  <div className={styles.fieldStack}>
                    <label className={styles.fieldLabel}>
                      Pengguna tujuan baru
                      <select
                        className={styles.fieldControl}
                        value={reassignTargetUserId}
                        onChange={(e) => setReassignTargetUserId(e.target.value)}
                        disabled={busy}
                      >
                        <option value="">Pilih mitra pengganti...</option>
                        {eligibleUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} · {u.role}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={styles.fieldLabel}>
                      Alasan koreksi
                      <input
                        className={styles.fieldControl}
                        value={reassignReason}
                        onChange={(e) => setReassignReason(e.target.value)}
                        disabled={busy}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={!reassignTargetUserId || busy}
                      onClick={() => {
                        const target = usersById.get(reassignTargetUserId);
                        setConfirmState({
                          title: `Pindahkan ${selectedCart.cart_number}?`,
                          confirmLabel: "Pindahkan alokasi",
                          danger: true,
                          message: `${selectedCart.cart_number} akan dipindahkan dari ${selectedAllocation.user_name ?? selectedOwner?.name ?? "pengguna lama"} ke ${target?.name ?? "pengguna baru"}.`,
                          onConfirm: () => submitReassign(selectedCart, selectedAllocation),
                        });
                      }}
                    >
                      {busy ? "Memproses..." : "Pindahkan ke pengguna ini"}
                    </button>
                  </div>
                </section>
              ) : null}

              {/* 3. Availability / Maintenance Action */}
              <section className={styles.drawerSection}>
                <h3 className={styles.drawerSectionTitle}>Ubah Ketersediaan Unit</h3>
                {selectedCart.status === "ACTIVE" ? (
                  <div className={styles.fieldStack}>
                    {selectedAllocation ? (
                      <div className={`${styles.impactAlert} ${styles.impactAlertDanger}`}>
                        <strong>Dampak pada alokasi aktif:</strong> Cart ini sedang dialokasikan ke{" "}
                        <strong>{selectedAllocation.user_name ?? selectedOwner?.name ?? "mitra"}</strong>. Mengubah ke
                        Tidak tersedia akan menandai alokasi sebagai <em>terdampak (affected)</em> untuk proses
                        replacement.
                      </div>
                    ) : null}
                    <label className={styles.fieldLabel}>
                      Alasan tidak tersedia
                      <select
                        className={styles.fieldControl}
                        value={unavailReason}
                        onChange={(e) => setUnavailReason(e.target.value as typeof unavailReason)}
                        disabled={busy}
                      >
                        <option value="MAINTENANCE">Maintenance (Perawatan)</option>
                        <option value="DAMAGED">Rusak</option>
                        <option value="OTHER">Lainnya</option>
                      </select>
                    </label>
                    <label className={styles.fieldLabel}>
                      Catatan kendala (opsional)
                      <input
                        className={styles.fieldControl}
                        placeholder="Contoh: roda depan aus, rem perlu stel"
                        value={unavailNotes}
                        onChange={(e) => setUnavailNotes(e.target.value)}
                        disabled={busy}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn-danger"
                      disabled={busy}
                      onClick={() =>
                        setConfirmState({
                          title: `Tandai ${selectedCart.cart_number} tidak tersedia?`,
                          confirmLabel: "Tandai tidak tersedia",
                          danger: true,
                          message: selectedAllocation
                            ? `${selectedCart.cart_number} sedang dipakai oleh ${selectedAllocation.user_name ?? selectedOwner?.name ?? "mitra"}. Alokasi akan ditandai terdampak (affected).`
                            : `${selectedCart.cart_number} tidak akan bisa dipilih sampai diaktifkan kembali.`,
                          onConfirm: () => submitStatusChange(selectedCart, false),
                        })
                      }
                    >
                      {busy ? "Menyimpan..." : "Tandai tidak tersedia"}
                    </button>
                  </div>
                ) : (
                  <div className={styles.fieldStack}>
                    <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
                      Unit ini sedang ditandai tidak tersedia. Aktifkan kembali bila perbaikan atau pengecekan sudah
                      selesai.
                    </p>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={busy}
                      onClick={() =>
                        setConfirmState({
                          title: `Aktifkan kembali ${selectedCart.cart_number}?`,
                          confirmLabel: "Aktifkan unit",
                          message: `${selectedCart.cart_number} akan kembali berstatus Tersedia dan dapat dipilih pada sesi alokasi.`,
                          onConfirm: () => submitStatusChange(selectedCart, true),
                        })
                      }
                    >
                      {busy ? "Menyimpan..." : "Aktifkan kembali unit"}
                    </button>
                  </div>
                )}
              </section>
            </div>
          </aside>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmState !== null}
        title={confirmState?.title ?? ""}
        message={confirmState?.message ?? ""}
        confirmLabel={confirmState?.confirmLabel ?? "Lanjutkan"}
        danger={confirmState?.danger}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          const run = confirmState?.onConfirm;
          setConfirmState(null);
          if (run) void run();
        }}
      />
    </>
  );
}
