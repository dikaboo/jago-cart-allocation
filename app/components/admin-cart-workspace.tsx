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
  demoMode?: boolean;
};

type CsvHolderPreviewRow = {
  cartNumber: string;
  identifier: string;
  cart: CartRow | null;
  user: UserRow | null;
  issue: string | null;
  alreadySame: boolean;
};

function reasonDisplay(reason?: CartRow["unavailable_reason"]) {
  if (reason === "MAINTENANCE") return "Maintenance";
  if (reason === "DAMAGED") return "Rusak";
  return null;
}

function parseSimpleCsv(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) =>
      line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, "")),
    );
}

export function AdminCartWorkspace({
  cycleId,
  carts,
  allocations,
  users,
  initialFilter = "all",
  onFilterChange,
  demoMode = false,
}: Props) {
  const router = useRouter();
  const [internalFilter, setInternalFilter] = useState<CartFilterKey>(initialFilter);
  const filter = onFilterChange ? initialFilter : internalFilter;
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [search, setSearch] = useState("");
  const [selectedCartId, setSelectedCartId] = useState<string | null>(null);
  const [importDrawerOpen, setImportDrawerOpen] = useState(false);
  const [demoHolderOverrides, setDemoHolderOverrides] = useState<Record<string, string | null>>({});
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());

  // Drawer form states
  const [holderSearch, setHolderSearch] = useState("");
  const [holderUserId, setHolderUserId] = useState("");
  const [unavailReason, setUnavailReason] = useState<"MAINTENANCE" | "DAMAGED" | "OTHER">("MAINTENANCE");
  const [unavailNotes, setUnavailNotes] = useState("");
  const [assignUserSearch, setAssignUserSearch] = useState("");
  const [assignUserId, setAssignUserId] = useState("");
  const [assignReason, setAssignReason] = useState("ADMIN_MANUAL_ASSIGNMENT");
  const [reassignTargetUserId, setReassignTargetUserId] = useState("");
  const [reassignReason, setReassignReason] = useState("ADMIN_REASSIGNMENT");
  const [csvPreview, setCsvPreview] = useState<CsvHolderPreviewRow[]>([]);
  const [csvError, setCsvError] = useState("");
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

  const usersById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const effectiveCarts = useMemo(
    () =>
      carts.map((c) => {
        if (!(c.id in demoHolderOverrides)) return c;
        const nextUid = demoHolderOverrides[c.id];
        return {
          ...c,
          assigned_user_id: nextUid,
          assigned_user_name: nextUid ? usersById.get(nextUid)?.name ?? null : null,
        };
      }),
    [carts, demoHolderOverrides, usersById],
  );

  const holderCartByUserId = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of effectiveCarts) {
      if (c.assigned_user_id) map.set(c.assigned_user_id, c.cart_number);
    }
    return map;
  }, [effectiveCarts]);

  const allocationByCart = useMemo(() => {
    const map = new Map<string, AllocationRow>();
    allocations.forEach((allocation) => map.set(allocation.cart_id, allocation));
    return map;
  }, [allocations]);

  const activeAllocatedUserIds = useMemo(
    () => new Set(allocations.filter((a) => a.status === "ALLOCATED").map((a) => a.user_id)),
    [allocations],
  );

  const activeRegularUsers = useMemo(() => {
    const q = holderSearch.trim().toLowerCase();
    return users
      .filter((u) => u.status === "ACTIVE" && u.role === "REGULAR")
      .filter(
        (u) =>
          !q ||
          [u.name, u.email ?? "", u.talenta_id ?? "", u.employee_id ?? ""].some((v) =>
            v.toLowerCase().includes(q),
          ),
      )
      .sort((a, b) => a.name.localeCompare(b.name, "id-ID", { sensitivity: "base", numeric: true }));
  }, [holderSearch, users]);

  const eligibleUsers = useMemo(() => {
    const q = assignUserSearch.trim().toLowerCase();
    return users
      .filter((u) => u.status === "ACTIVE" && u.role !== "ADMIN" && !activeAllocatedUserIds.has(u.id))
      .filter(
        (u) =>
          !q ||
          [u.name, u.email ?? "", u.talenta_id ?? "", u.employee_id ?? ""].some((v) =>
            v.toLowerCase().includes(q),
          ),
      )
      .sort((a, b) => a.name.localeCompare(b.name, "id-ID", { sensitivity: "base", numeric: true }));
  }, [activeAllocatedUserIds, assignUserSearch, users]);

  const counts = useMemo(() => {
    let available = 0;
    let allocated = 0;
    let unavailable = 0;
    for (const cart of effectiveCarts) {
      const hasAlloc = allocationByCart.has(cart.id);
      if (cart.status === "UNAVAILABLE") unavailable += 1;
      else if (hasAlloc) allocated += 1;
      else available += 1;
    }
    return { all: effectiveCarts.length, available, allocated, unavailable };
  }, [allocationByCart, effectiveCarts]);

  const visibleCarts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return effectiveCarts.filter((cart) => {
      const alloc = allocationByCart.get(cart.id);
      const owner = alloc ? usersById.get(alloc.user_id) : undefined;
      const holder = cart.assigned_user_id ? usersById.get(cart.assigned_user_id) : undefined;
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
        cart.assigned_user_name ?? holder?.name ?? "",
        owner?.talenta_id ?? "",
        holder?.talenta_id ?? "",
        cart.notes ?? "",
        reasonDisplay(cart.unavailable_reason) ?? "",
      ].some((val) => val.toLowerCase().includes(q));
    });
  }, [allocationByCart, effectiveCarts, filter, search, usersById]);

  const selectedCart = useMemo(
    () => (selectedCartId ? effectiveCarts.find((c) => c.id === selectedCartId) ?? null : null),
    [effectiveCarts, selectedCartId],
  );
  const selectedAllocation = selectedCart ? allocationByCart.get(selectedCart.id) ?? null : null;
  const selectedOwner = selectedAllocation ? usersById.get(selectedAllocation.user_id) ?? null : null;
  const selectedHolder =
    selectedCart?.assigned_user_id ? usersById.get(selectedCart.assigned_user_id) ?? null : null;

  function openCartDrawer(cart: CartRow) {
    setSelectedCartId(cart.id);
    setHolderSearch("");
    setHolderUserId(cart.assigned_user_id ?? "");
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
    if (!selectedCartId && !importDrawerOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !confirmState) {
        if (importDrawerOpen) setImportDrawerOpen(false);
        else closeDrawer();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeDrawer, confirmState, importDrawerOpen, selectedCartId]);

  async function submitHolderChange(cart: CartRow, nextUserId: string | null) {
    setBusy(true);
    setDrawerError("");
    try {
      if (demoMode) {
        setDemoHolderOverrides((prev) => {
          const copy = { ...prev };
          if (nextUserId) {
            for (const c of effectiveCarts) {
              if (c.assigned_user_id === nextUserId && c.id !== cart.id) copy[c.id] = null;
            }
          }
          copy[cart.id] = nextUserId;
          return copy;
        });
        setHolderUserId(nextUserId ?? "");
        const targetName = nextUserId ? usersById.get(nextUserId)?.name : null;
        setToast({
          type: "success",
          title: nextUserId ? "Pemegang tetap diperbarui (Demo)" : "Pemegang tetap dikosongkan (Demo)",
          message: nextUserId
            ? `${cart.cart_number} sekarang menjadi cart pegangan ${targetName ?? "mitra"}.`
            : `${cart.cart_number} kini tidak memiliki pemegang tetap Regular.`,
        });
        return;
      }

      const response = await fetch("/api/admin/carts/holder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cartId: cart.id, userId: nextUserId }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Gagal memperbarui pemegang tetap cart.";
        setDrawerError(message);
        setToast({ type: "error", title: "Gagal menyimpan pemegang", message });
        return;
      }
      await broadcastRealtimeEvent("cart_updated", { cartId: cart.id });
      const targetName = nextUserId ? usersById.get(nextUserId)?.name : null;
      setToast({
        type: "success",
        title: nextUserId ? "Pemegang tetap disimpan" : "Pemegang tetap dilepas",
        message: nextUserId
          ? `${cart.cart_number} ditetapkan sebagai cart pegangan ${targetName ?? "mitra"}.`
          : `${cart.cart_number} berhasil dikosongkan (siap diisi pengganti baru).`,
      });
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setDrawerError(message);
      setToast({ type: "error", title: "Gagal menyimpan pemegang", message });
    } finally {
      setBusy(false);
    }
  }

  async function handleCsvUpload(file: File | undefined) {
    setCsvError("");
    setCsvPreview([]);
    if (!file) return;
    if (file.size > 1_000_000) {
      setCsvError("Ukuran file CSV maksimal 1 MB.");
      return;
    }

    try {
      const rows = parseSimpleCsv(await file.text());
      if (rows.length < 2) {
        setCsvError("CSV wajib memiliki baris header dan minimal 1 baris data.");
        return;
      }
      const headers = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
      const cartCol = headers.findIndex((h) => ["cart", "cartnumber", "nomorcart", "unit"].includes(h));
      const userCol = headers.findIndex((h) =>
        ["talentaid", "email", "employeeid", "identifier", "user"].includes(h),
      );

      if (cartCol < 0 || userCol < 0) {
        setCsvError("Header CSV harus memiliki kolom nomor_cart (atau cart_number) dan talenta_id (atau email).");
        return;
      }

      const preview: CsvHolderPreviewRow[] = rows.slice(1).map((cols) => {
        const cartNumber = (cols[cartCol] ?? "").toUpperCase();
        const identifier = cols[userCol] ?? "";
        const cart = effectiveCarts.find((c) => c.cart_number.toUpperCase() === cartNumber) ?? null;
        const normId = identifier.toLowerCase();
        const user =
          users.find(
            (u) =>
              u.talenta_id?.toLowerCase() === normId ||
              u.email?.toLowerCase() === normId ||
              u.employee_id?.toLowerCase() === normId,
          ) ?? null;

        if (!cart) return { cartNumber, identifier, cart: null, user, issue: "Nomor cart tidak ditemukan", alreadySame: false };
        if (!user) return { cartNumber, identifier, cart, user: null, issue: "Akun mitra tidak ditemukan", alreadySame: false };
        if (user.status !== "ACTIVE" || user.role !== "REGULAR") {
          return { cartNumber, identifier, cart, user, issue: `Harus akun REGULAR aktif (saat ini ${user.role}/${user.status})`, alreadySame: false };
        }
        if (cart.assigned_user_id === user.id) {
          return { cartNumber, identifier, cart, user, issue: null, alreadySame: true };
        }
        return { cartNumber, identifier, cart, user, issue: null, alreadySame: false };
      });

      setCsvPreview(preview);
    } catch {
      setCsvError("Gagal membaca file CSV.");
    }
  }

  async function submitBulkCsvHolders() {
    const ready = csvPreview.filter((r) => !r.issue && !r.alreadySame && r.cart && r.user);
    if (!ready.length || busy) return;
    setBusy(true);
    setCsvError("");

    try {
      if (demoMode) {
        setDemoHolderOverrides((prev) => {
          const next = { ...prev };
          ready.forEach((r) => {
            if (r.cart && r.user) next[r.cart.id] = r.user.id;
          });
          return next;
        });
        setCsvPreview([]);
        setImportDrawerOpen(false);
        setToast({
          type: "success",
          title: "Impor CSV berhasil (Demo)",
          message: `${ready.length} cart pegangan Regular berhasil dipetakan.`,
        });
        return;
      }

      const response = await fetch("/api/admin/carts/holder", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mappings: ready.map((r) => ({ cartId: r.cart!.id, userId: r.user!.id })),
        }),
      });
      const result = (await response.json()) as { error?: string; updated?: number };
      if (!response.ok) {
        setCsvError(result.error ?? "Impor gagal disimpan.");
        return;
      }

      setCsvPreview([]);
      setImportDrawerOpen(false);
      setToast({
        type: "success",
        title: "Impor pegangan selesai",
        message: `${result.updated ?? ready.length} pemegang tetap Regular berhasil diperbarui.`,
      });
      router.refresh();
    } catch {
      setCsvError("Koneksi bermasalah saat menyimpan impor CSV.");
    } finally {
      setBusy(false);
    }
  }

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

  const readyCsvCount = csvPreview.filter((r) => !r.issue && !r.alreadySame).length;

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
                placeholder="Cari BKS-017 atau nama mitra..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setCsvError("");
                setCsvPreview([]);
                setImportDrawerOpen(true);
              }}
            >
              Impor CSV Pegangan
            </button>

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
                  <th>Pemegang Tetap (Regular)</th>
                  <th>Pemakai Siklus Ini</th>
                  <th style={{ textAlign: "right" }}>Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {visibleCarts.map((cart) => {
                  const alloc = allocationByCart.get(cart.id);
                  const owner = alloc ? usersById.get(alloc.user_id) : undefined;
                  const holder = cart.assigned_user_id ? usersById.get(cart.assigned_user_id) : undefined;
                  const holderName = cart.assigned_user_name ?? holder?.name ?? null;
                  const isUnavail = cart.status === "UNAVAILABLE";
                  const reasonText = isUnavail ? reasonDisplay(cart.unavailable_reason) : null;
                  const selected = selectedCartId === cart.id;
                  const isSwappedToday =
                    Boolean(alloc && cart.assigned_user_id && alloc.user_id !== cart.assigned_user_id && alloc.allocation_type === "REGULAR");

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
                        {holderName ? (
                          <div>
                            <span style={{ fontWeight: 600 }}>{holderName}</span>
                            {holder?.talenta_id ? (
                              <span style={{ display: "block", fontSize: 11.5, color: "var(--text-secondary)" }}>
                                {holder.talenta_id}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span style={{ color: "var(--text-muted)", fontSize: 12.5 }}>Belum diatur</span>
                        )}
                      </td>
                      <td>
                        {alloc ? (
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <strong style={{ fontWeight: 600 }}>{alloc.user_name ?? owner?.name ?? "Mitra"}</strong>
                            <span className={`role role-${alloc.allocation_type.toLowerCase()}`}>
                              {isSwappedToday ? "⇄ Tukar sehari" : alloc.allocation_type}
                            </span>
                          </div>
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
                const holder = cart.assigned_user_id ? usersById.get(cart.assigned_user_id) : undefined;
                const holderName = cart.assigned_user_name ?? holder?.name ?? null;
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
                    ) : holderName ? (
                      <small style={{ color: "var(--text-secondary)" }}>Pegangan: {holderName}</small>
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

              {/* 1. Status & Current Allocation Context */}
              <section className={`${styles.drawerSection} ${styles.drawerSectionWhite}`}>
                <h3 className={styles.drawerSectionTitle}>Ringkasan Unit</h3>
                <dl className={styles.kvList}>
                  <div className={styles.kvRow}>
                    <dt>Kondisi unit</dt>
                    <dd>
                      {selectedCart.status === "UNAVAILABLE"
                        ? `Tidak tersedia${reasonDisplay(selectedCart.unavailable_reason) ? ` (${reasonDisplay(selectedCart.unavailable_reason)})` : ""}`
                        : "Aktif / Siap operasional"}
                    </dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Pemegang tetap Regular</dt>
                    <dd>
                      {selectedHolder
                        ? `${selectedHolder.name}${selectedHolder.talenta_id ? ` (${selectedHolder.talenta_id})` : ""}`
                        : selectedCart.assigned_user_name ?? "Belum diatur"}
                    </dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Pemakai siklus ini</dt>
                    <dd>
                      {selectedAllocation
                        ? `${selectedAllocation.user_name ?? selectedOwner?.name ?? "Mitra"} (${selectedAllocation.allocation_type})`
                        : "Belum dikonfirmasi"}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* 2. Editable Permanent Regular Holder (Resign / Replacement / Route Mapping) */}
              <section className={styles.drawerSection}>
                <h3 className={styles.drawerSectionTitle}>Pemegang Tetap Regular (Editable / Resign)</h3>
                <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
                  Mitra Regular hanya dapat mengonfirmasi cart pegangannya sendiri saat sesi Regular berlangsung. Ubah
                  di sini jika pemegang lama resign atau berganti rute.
                </p>
                <div className={styles.fieldStack}>
                  <label className={styles.fieldLabel}>
                    Cari mitra Regular
                    <input
                      className={styles.fieldControl}
                      placeholder="Ketik nama atau Talenta ID..."
                      value={holderSearch}
                      onChange={(e) => setHolderSearch(e.target.value)}
                      disabled={busy}
                    />
                  </label>
                  <label className={styles.fieldLabel}>
                    Pilih pemegang tetap untuk {selectedCart.cart_number}
                    <select
                      className={styles.fieldControl}
                      value={holderUserId}
                      onChange={(e) => setHolderUserId(e.target.value)}
                      disabled={busy}
                    >
                      <option value="">— Kosongkan pemegang tetap —</option>
                      {activeRegularUsers.map((u) => {
                        const existingCart = holderCartByUserId.get(u.id);
                        const suffix =
                          existingCart && existingCart !== selectedCart.cart_number
                            ? ` (saat ini pegang ${existingCart})`
                            : existingCart === selectedCart.cart_number
                              ? " (pemegang saat ini)"
                              : "";
                        return (
                          <option key={u.id} value={u.id}>
                            {u.name}
                            {u.talenta_id ? ` · ${u.talenta_id}` : ""}
                            {suffix}
                          </option>
                        );
                      })}
                    </select>
                  </label>

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ flex: 1 }}
                      disabled={busy || holderUserId === (selectedCart.assigned_user_id ?? "")}
                      onClick={() => {
                        const nextUid = holderUserId || null;
                        const nextUser = nextUid ? usersById.get(nextUid) : null;
                        setConfirmState({
                          title: nextUid
                            ? `Jadikan ${selectedCart.cart_number} pegangan ${nextUser?.name ?? "mitra"}?`
                            : `Kosongkan pemegang tetap ${selectedCart.cart_number}?`,
                          confirmLabel: nextUid ? "Simpan pemegang" : "Kosongkan pemegang",
                          message: nextUid
                            ? `${selectedCart.cart_number} akan dikunci khusus untuk ${nextUser?.name ?? "mitra ini"} pada sesi Regular berikutnya.`
                            : `Pemegang lama dilepas dari ${selectedCart.cart_number}. Unit ini siap dipasangkan ke mitra baru.`,
                          onConfirm: () => submitHolderChange(selectedCart, nextUid),
                        });
                      }}
                    >
                      {busy ? "Menyimpan..." : "Simpan pemegang tetap"}
                    </button>

                    {selectedCart.assigned_user_id ? (
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={busy}
                        onClick={() =>
                          setConfirmState({
                            title: `Lepas pemegang ${selectedCart.cart_number}?`,
                            confirmLabel: "Lepas pemegang",
                            danger: true,
                            message: `Gunakan ini bila ${selectedHolder?.name ?? "pemegang lama"} resign atau pindah peran. ${selectedCart.cart_number} akan menjadi tanpa pemegang tetap.`,
                            onConfirm: () => submitHolderChange(selectedCart, null),
                          })
                        }
                      >
                        Lepas (Resign)
                      </button>
                    ) : null}
                  </div>
                </div>
              </section>

              {/* 3. Contextual Cycle Allocation Actions (Manual Assign OR Reassign) */}
              {cycleId && selectedCart.status === "ACTIVE" && !selectedAllocation ? (
                <section className={styles.drawerSection}>
                  <h3 className={styles.drawerSectionTitle}>Tetapkan Siklus Malam Ini (Manual Override)</h3>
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
                      Pilih mitra ({eligibleUsers.length} belum dapat cart malam ini)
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
                      className="btn-secondary"
                      disabled={!assignUserId || busy}
                      onClick={() => {
                        const target = usersById.get(assignUserId);
                        setConfirmState({
                          title: `Tetapkan ${selectedCart.cart_number} malam ini?`,
                          confirmLabel: "Tetapkan cart",
                          message: `${selectedCart.cart_number} akan diberikan langsung ke ${target?.name ?? "mitra terpilih"} khusus untuk siklus ini.`,
                          onConfirm: () => submitManualAssign(selectedCart),
                        });
                      }}
                    >
                      {busy ? "Menyimpan..." : `Tetapkan ${selectedCart.cart_number} malam ini`}
                    </button>
                  </div>
                </section>
              ) : null}

              {cycleId && selectedAllocation && selectedAllocation.status === "ALLOCATED" ? (
                <section className={styles.drawerSection}>
                  <h3 className={styles.drawerSectionTitle}>Pindahkan Alokasi Siklus Ini (Reassign)</h3>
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
                          message: `${selectedCart.cart_number} akan dipindahkan dari ${selectedAllocation.user_name ?? selectedOwner?.name ?? "pengguna lama"} ke ${target?.name ?? "pengguna baru"} untuk siklus ini.`,
                          onConfirm: () => submitReassign(selectedCart, selectedAllocation),
                        });
                      }}
                    >
                      {busy ? "Memproses..." : "Pindahkan ke pengguna ini"}
                    </button>
                  </div>
                </section>
              ) : null}

              {/* 4. Availability / Maintenance Action */}
              <section className={styles.drawerSection}>
                <h3 className={styles.drawerSectionTitle}>Ubah Ketersediaan Unit</h3>
                {selectedCart.status === "ACTIVE" ? (
                  <div className={styles.fieldStack}>
                    {selectedAllocation ? (
                      <div className={`${styles.impactAlert} ${styles.impactAlertDanger}`}>
                        <strong>Dampak pada alokasi aktif:</strong> Cart ini sedang dialokasikan ke{" "}
                        <strong>{selectedAllocation.user_name ?? selectedOwner?.name ?? "mitra"}</strong>. Mengubah ke
                        Tidak tersedia akan menandai alokasi sebagai <em>terdampak (affected)</em>.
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
                            ? `${selectedCart.cart_number} sedang dipakai oleh ${selectedAllocation.user_name ?? selectedOwner?.name ?? "mitra"}. Alokasi akan ditandai terdampak.`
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
                      Unit ini sedang ditandai tidak tersedia. Aktifkan kembali bila perbaikan sudah selesai.
                    </p>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={busy}
                      onClick={() =>
                        setConfirmState({
                          title: `Aktifkan kembali ${selectedCart.cart_number}?`,
                          confirmLabel: "Aktifkan unit",
                          message: `${selectedCart.cart_number} akan kembali berstatus Tersedia.`,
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

      {/* Bulk CSV Import Drawer for Regular Home Carts */}
      {importDrawerOpen ? (
        <div className={styles.drawerBackdrop} role="presentation" onMouseDown={() => setImportDrawerOpen(false)}>
          <aside
            className={styles.drawerPanel}
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-holder-title"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <header className={styles.drawerHeader}>
              <h2 id="import-holder-title" className={styles.drawerTitle}>
                Impor CSV Pegangan Cart Regular
              </h2>
              <button
                type="button"
                className={styles.drawerClose}
                onClick={() => setImportDrawerOpen(false)}
                aria-label="Tutup impor CSV"
              >
                ×
              </button>
            </header>

            <div className={styles.drawerBody}>
              <p className="muted" style={{ margin: 0 }}>
                Unggah file CSV dengan 2 kolom header: <code>nomor_cart,talenta_id</code> (atau{" "}
                <code>cart_number,email</code>). Contoh baris: <code>BKS-017,JB-005-2026</code>.
              </p>

              <label className="admin-talenta-file-label">
                Pilih file CSV
                <input
                  type="file"
                  accept=".csv,text/csv"
                  disabled={busy}
                  onChange={(e) => void handleCsvUpload(e.target.files?.[0])}
                />
              </label>

              {csvError ? <p className="form-error">{csvError}</p> : null}

              {csvPreview.length > 0 ? (
                <>
                  <div className="admin-talenta-import-summary">
                    <span>Siap disimpan: {readyCsvCount}</span>
                    <span>Sudah sesuai: {csvPreview.filter((r) => r.alreadySame).length}</span>
                    <span>Kendala: {csvPreview.filter((r) => Boolean(r.issue)).length}</span>
                  </div>

                  <div className="admin-talenta-preview-wrap">
                    <table className="admin-talenta-preview">
                      <thead>
                        <tr>
                          <th>Cart</th>
                          <th>Mitra</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {csvPreview.map((row, idx) => (
                          <tr key={`${row.cartNumber}-${idx}`}>
                            <td className={styles.monoCode}>{row.cartNumber}</td>
                            <td>{row.user ? row.user.name : row.identifier}</td>
                            <td>
                              {row.issue ? (
                                <span style={{ color: "var(--status-danger-text)" }}>{row.issue}</span>
                              ) : row.alreadySame ? (
                                <span style={{ color: "var(--text-muted)" }}>Sudah sesuai</span>
                              ) : (
                                <span style={{ color: "var(--status-avail-text)", fontWeight: 600 }}>Siap</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <button
                    type="button"
                    className="btn-primary"
                    disabled={busy || readyCsvCount === 0}
                    onClick={() => void submitBulkCsvHolders()}
                  >
                    {busy ? "Menyimpan..." : `Simpan ${readyCsvCount} pegangan cart`}
                  </button>
                </>
              ) : null}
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
