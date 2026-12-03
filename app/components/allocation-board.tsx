"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/app/components/confirm-dialog";
import { Toast, type ToastType } from "@/app/components/toast";
import { formatJakartaTime } from "@/app/lib/allocation";

type Cart = {
  id: string;
  cart_number: string;
  status: "ACTIVE" | "UNAVAILABLE";
  unavailable_reason?: "MAINTENANCE" | "DAMAGED" | "OTHER" | null;
};

type Allocation = {
  cart_id: string;
  user_id: string;
  user_name?: string;
  allocation_type: "REGULAR" | "DAILY" | "REPLACEMENT";
  status: "ALLOCATED" | "FINAL";
};

type Props = {
  cycleId: string | null;
  cycleStatus: "REGULAR_OPEN" | "TRANSITION" | "DAILY_OPEN" | "FINAL" | null;
  replacementSession: {
    id: string;
    status: "OPEN" | "COMPLETED" | "EXPIRED" | "CANCELLED";
    replacement_start: string;
    replacement_end: string;
  } | null;
  cycleLabel: string;
  role: "REGULAR" | "DAILY" | "ADMIN";
  carts: Cart[];
  allocations: Allocation[];
  currentUserId: string | null;
  isWindowOpen: boolean;
  allocationPaused: boolean;
  windowStart?: string | null;
  windowEnd?: string | null;
  demoMode?: boolean;
};

export function AllocationBoard({
  cycleId,
  cycleStatus,
  replacementSession,
  cycleLabel,
  role,
  carts,
  allocations,
  currentUserId,
  isWindowOpen,
  allocationPaused,
  windowStart,
  windowEnd,
  demoMode = false,
}: Props) {
  const router = useRouter();
  const [busyCartId, setBusyCartId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<Cart | null>(null);
  const [optimisticAllocation, setOptimisticAllocation] = useState<Allocation | null>(null);
  const [optimisticCycleId, setOptimisticCycleId] = useState<string | null>(null);
  const [liveTaken, setLiveTaken] = useState<{ cycleId: string; cartIds: string[] } | null>(null);
  const [liveCycle, setLiveCycle] = useState<{
    id: string;
    status: Props["cycleStatus"];
    regular_start: string;
    regular_end: string;
    daily_start: string;
    daily_end: string;
  } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [search, setSearch] = useState("");
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [toast, setToast] = useState<{ type: ToastType; title: string; message: string } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    function handleAllocationCreated(event: Event) {
      const customEvent = event as CustomEvent<{ cartId?: string; cycleId?: string }>;
      const { cartId, cycleId: eventCycleId } = customEvent.detail ?? {};
      if (!cartId || eventCycleId !== cycleId) return;
      setLiveTaken((current) => {
        const cartIds = current?.cycleId === eventCycleId ? current.cartIds : [];
        return cartIds.includes(cartId) ? current : { cycleId: eventCycleId, cartIds: [...cartIds, cartId] };
      });
    }

    window.addEventListener("allocation-created", handleAllocationCreated);
    return () => window.removeEventListener("allocation-created", handleAllocationCreated);
  }, [cycleId]);

  useEffect(() => {
    function handleCycleUpdated(event: Event) {
      const customEvent = event as CustomEvent<{
        id?: string;
        status?: Props["cycleStatus"];
        regular_start?: string;
        regular_end?: string;
        daily_start?: string;
        daily_end?: string;
      } | null>;
      const nextCycle = customEvent.detail;
      if (
        !nextCycle?.id ||
        nextCycle.id !== cycleId ||
        !nextCycle.status ||
        !nextCycle.regular_start ||
        !nextCycle.regular_end ||
        !nextCycle.daily_start ||
        !nextCycle.daily_end
      ) {
        return;
      }
      setLiveCycle({
        id: nextCycle.id,
        status: nextCycle.status,
        regular_start: nextCycle.regular_start,
        regular_end: nextCycle.regular_end,
        daily_start: nextCycle.daily_start,
        daily_end: nextCycle.daily_end,
      });
    }

    window.addEventListener("cycle-updated", handleCycleUpdated);
    return () => window.removeEventListener("cycle-updated", handleCycleUpdated);
  }, [cycleId]);

  const visibleAllocations = useMemo(
    () =>
      optimisticAllocation &&
      optimisticCycleId === cycleId &&
      !allocations.some((allocation) => allocation.cart_id === optimisticAllocation.cart_id)
        ? [...allocations, optimisticAllocation]
        : allocations,
    [allocations, cycleId, optimisticAllocation, optimisticCycleId],
  );
  const allocationByCart = useMemo(
    () => new Map(visibleAllocations.map((allocation) => [allocation.cart_id, allocation])),
    [visibleAllocations],
  );
  const ownAllocation = visibleAllocations.find((allocation) => allocation.user_id === currentUserId);
  const ownCart = ownAllocation ? carts.find((cart) => cart.id === ownAllocation.cart_id) : null;
  const activeLiveCycle = liveCycle?.id === cycleId ? liveCycle : null;
  const effectiveStatus = activeLiveCycle?.status ?? cycleStatus;
  const effectiveWindowStart = replacementSession
    ? replacementSession.replacement_start
    : role === "DAILY"
      ? activeLiveCycle?.daily_start ?? windowStart
      : activeLiveCycle?.regular_start ?? windowStart;
  const effectiveWindowEnd = replacementSession
    ? replacementSession.replacement_end
    : role === "DAILY"
      ? activeLiveCycle?.daily_end ?? windowEnd
      : activeLiveCycle?.regular_end ?? windowEnd;
  const timedWindowOpen =
    allocationPaused || effectiveStatus === "FINAL"
      ? false
      : effectiveWindowStart && effectiveWindowEnd
        ? now >= Date.parse(effectiveWindowStart) && now < Date.parse(effectiveWindowEnd)
        : isWindowOpen;
  const replacementOpen = replacementSession?.status === "OPEN";
  const canAllocate = Boolean(
    cycleId &&
      currentUserId &&
      role !== "ADMIN" &&
      !allocationPaused &&
      timedWindowOpen &&
      !ownAllocation &&
      (!replacementSession || replacementOpen),
  );

  const availableCount = useMemo(
    () =>
      carts.filter((cart) => {
        const isLiveTaken = liveTaken?.cycleId === cycleId && liveTaken.cartIds.includes(cart.id);
        return cart.status === "ACTIVE" && !allocationByCart.has(cart.id) && !isLiveTaken;
      }).length,
    [allocationByCart, carts, cycleId, liveTaken],
  );

  const filteredCarts = useMemo(() => {
    const query = search.trim().toLowerCase();
    return carts.filter((cart) => {
      const allocation = allocationByCart.get(cart.id);
      const isLiveTaken = liveTaken?.cycleId === cycleId && liveTaken.cartIds.includes(cart.id);
      const isAvailable = cart.status === "ACTIVE" && !allocation && !isLiveTaken;
      if (onlyAvailable && !isAvailable && allocation?.user_id !== currentUserId) {
        return false;
      }
      if (!query) return true;
      return (
        cart.cart_number.toLowerCase().includes(query) ||
        (allocation?.user_name ?? "").toLowerCase().includes(query)
      );
    });
  }, [allocationByCart, carts, currentUserId, cycleId, liveTaken, onlyAvailable, search]);

  async function handleSelect(cart: Cart) {
    if (!cycleId || !canAllocate || busyCartId) return;
    setConfirmation(cart);
  }

  async function confirmAllocation() {
    if (!cycleId || !confirmation) return;
    const cart = confirmation;
    setConfirmation(null);

    if (demoMode) {
      if (currentUserId) {
        setOptimisticCycleId(cycleId);
        setOptimisticAllocation({
          cart_id: cart.id,
          user_id: currentUserId,
          allocation_type: replacementSession ? "REPLACEMENT" : role === "DAILY" ? "DAILY" : "REGULAR",
          status: "ALLOCATED",
          user_name: "Kamu",
        });
      }
      setToast({
        type: "success",
        title: "Cart berhasil diamankan (Demo)",
        message: `${cart.cart_number} tercatat sebagai cart kamu pada simulasi ini.`,
      });
      return;
    }

    setBusyCartId(cart.id);
    setError("");

    try {
      const response = await fetch("/api/allocations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId, cartId: cart.id }),
      });
      const result = (await response.json()) as { error?: string; debug?: string };

      if (!response.ok) {
        const message = result.debug
          ? `${result.error ?? "Alokasi gagal."} Detail: ${result.debug}`
          : result.error ?? "Alokasi gagal.";
        setError(message);
        setToast({ type: "error", title: "Gagal memilih cart", message });
        return;
      }

      if (currentUserId) {
        setOptimisticCycleId(cycleId);
        setOptimisticAllocation({
          cart_id: cart.id,
          user_id: currentUserId,
          allocation_type: replacementSession ? "REPLACEMENT" : role === "DAILY" ? "DAILY" : "REGULAR",
          status: "ALLOCATED",
          user_name: "Kamu",
        });
      }
      setToast({
        type: "success",
        title: "Cart berhasil diamankan",
        message: `${cart.cart_number} sudah tercatat sebagai cart kamu untuk siklus ini.`,
      });
      window.setTimeout(() => router.refresh(), 1000);
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "Gagal memilih cart", message });
    } finally {
      setBusyCartId(null);
    }
  }

  return (
    <div>
      {toast ? <Toast {...toast} onClose={closeToast} /> : null}

      {ownAllocation && ownCart ? (
        <div className="mitra-ticket" role="status">
          <div>
            <p className="eyebrow" style={{ color: "var(--status-avail-text)", marginBottom: 2 }}>
              CART KAMU SIKLUS INI
            </p>
            <div className="mitra-ticket-code">{ownCart.cart_number}</div>
            <p className="muted" style={{ margin: 0 }}>
              Tercatat melalui jalur <strong>{ownAllocation.allocation_type}</strong>
            </p>
          </div>
          <span className="badge badge-green">✓ Terkonfirmasi</span>
        </div>
      ) : null}

      {replacementSession && replacementOpen && !ownAllocation ? (
        <div className="mitra-replacement-banner" role="status">
          <div>
            <strong>Sesi Replacement Khusus Kamu</strong>
            <span style={{ fontSize: 12.5 }}>
              Jadwal pilih pengganti:{" "}
              <b className="tabular">
                {formatJakartaTime(replacementSession.replacement_start)}–
                {formatJakartaTime(replacementSession.replacement_end)} WIB
              </b>
            </span>
          </div>
          <span className="badge">{timedWindowOpen ? "Sedang dibuka" : "Menunggu jadwal"}</span>
        </div>
      ) : null}

      <div className="allocation-help">
        <span>{cycleId ? cycleLabel : "Belum ada jadwal alokasi"}</span>
        <span>
          {role === "ADMIN"
            ? "Mode pemantauan Admin"
            : replacementSession
              ? replacementOpen && timedWindowOpen
                ? "Silakan pilih cart pengganti"
                : "Menunggu jadwal Replacement"
              : allocationPaused
                ? "Menunggu sesi Replacement selesai"
                : ownAllocation
                  ? "Pilihan kamu sudah tersimpan"
                  : timedWindowOpen
                    ? "Ketuk satu cart tersedia untuk memilih"
                    : "Jendela pemilihan belum dibuka"}
        </span>
      </div>

      <div className="mitra-board-toolbar">
        <input
          aria-label="Cari nomor cart"
          className="mitra-board-search"
          placeholder="Cari nomor cart (mis. BKS-017)..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <div className="mitra-filter-pills" role="group" aria-label="Filter tampilan cart">
          <button
            type="button"
            className="mitra-filter-pill"
            aria-pressed={!onlyAvailable}
            onClick={() => setOnlyAvailable(false)}
          >
            Semua ({carts.length})
          </button>
          <button
            type="button"
            className="mitra-filter-pill"
            aria-pressed={onlyAvailable}
            onClick={() => setOnlyAvailable(true)}
          >
            Tersedia ({availableCount})
          </button>
        </div>
      </div>

      {error ? <p className="form-error allocation-error">{error}</p> : null}

      {filteredCarts.length === 0 ? (
        <div className="history-empty">
          <p className="muted" style={{ marginBottom: 10 }}>
            Tidak ada cart yang cocok dengan pencarian <strong>&ldquo;{search || "Tersedia"}&rdquo;</strong>.
          </p>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setSearch("");
              setOnlyAvailable(false);
            }}
          >
            Hapus filter
          </button>
        </div>
      ) : (
        <div className="cart-grid">
          {filteredCarts.map((cart) => {
            const allocation = allocationByCart.get(cart.id);
            const unavailable = cart.status === "UNAVAILABLE";
            const liveAllocated = liveTaken?.cycleId === cycleId && liveTaken.cartIds.includes(cart.id);
            const allocated = Boolean(allocation) || liveAllocated;
            const own = allocation?.user_id === currentUserId;
            const isBusy = busyCartId === cart.id;
            const disabled = unavailable || allocated || !canAllocate || Boolean(busyCartId);
            const reasonLabel =
              cart.unavailable_reason === "MAINTENANCE"
                ? "Maintenance"
                : cart.unavailable_reason === "DAMAGED"
                  ? "Rusak"
                  : "Tidak tersedia";
            const className = [
              "cart-chip",
              unavailable ? "cart-chip-unavailable" : "",
              allocated && !own ? "cart-chip-allocated" : "",
              liveAllocated && !allocation ? "cart-chip-live" : "",
              own ? "cart-chip-own" : "",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <button
                className={className}
                disabled={disabled}
                key={cart.id}
                onClick={() => handleSelect(cart)}
                title={
                  unavailable
                    ? reasonLabel
                    : allocated
                      ? own
                        ? "Cart milik kamu"
                        : `Terisi: ${allocation?.user_name ?? "Mitra lain"}`
                      : "Pilih cart ini"
                }
                type="button"
              >
                {isBusy ? "..." : cart.cart_number}
                {unavailable ? (
                  <small>{reasonLabel}</small>
                ) : own ? (
                  <small>Cart Kamu</small>
                ) : allocated ? (
                  <small>{allocation?.user_name ?? "Terisi"}</small>
                ) : (
                  <small style={{ color: "var(--status-avail-text)" }}>Tersedia</small>
                )}
              </button>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={confirmation !== null}
        title={`Ambil ${confirmation?.cart_number ?? "cart"}?`}
        confirmLabel="Ya, ambil cart ini"
        message={`Cart ${confirmation?.cart_number ?? ""} akan ditetapkan untuk kamu pada siklus ini dan tidak dapat ditukar sendiri setelah disimpan.`}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => void confirmAllocation()}
      />
    </div>
  );
}
