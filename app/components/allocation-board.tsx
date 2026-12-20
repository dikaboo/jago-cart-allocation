"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/app/components/confirm-dialog";
import { DepotParkingMap, type ParkingMapSlotState } from "@/app/components/depot-parking-map";
import { Toast, type ToastType } from "@/app/components/toast";
import { formatJakartaTime, type RiderOffDayRow, type SwapRequestRow } from "@/app/lib/allocation";
import { broadcastRealtimeEvent } from "@/app/lib/realtime";

type Cart = {
  id: string;
  cart_number: string;
  status: "ACTIVE" | "UNAVAILABLE";
  unavailable_reason?: "MAINTENANCE" | "DAMAGED" | "OTHER" | null;
  assigned_user_id?: string | null;
  assigned_user_name?: string | null;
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
  swapRequests?: SwapRequestRow[];
  offDays?: RiderOffDayRow[];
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
  swapRequests = [],
  offDays = [],
  currentUserId,
  isWindowOpen,
  allocationPaused,
  windowStart,
  windowEnd,
  demoMode = false,
}: Props) {
  const router = useRouter();
  const [busyCartId, setBusyCartId] = useState<string | null>(null);
  const [swapBusy, setSwapBusy] = useState(false);
  const [offDayBusy, setOffDayBusy] = useState(false);
  const [offDayModalOpen, setOffDayModalOpen] = useState(false);
  const [offDayReason, setOffDayReason] = useState("");
  const [demoOffDay, setDemoOffDay] = useState<RiderOffDayRow | null>(null);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<Cart | null>(null);
  const [swapTargetCart, setSwapTargetCart] = useState<Cart | null>(null);
  const [swapNote, setSwapNote] = useState("");
  const [optimisticAllocation, setOptimisticAllocation] = useState<Allocation | null>(null);
  const [optimisticCycleId, setOptimisticCycleId] = useState<string | null>(null);
  const [demoSwaps, setDemoSwaps] = useState<SwapRequestRow[]>(swapRequests);
  const [liveTaken, setLiveTaken] = useState<{ cycleId: string; cartIds: string[] } | null>(null);
  const [liveCycle, setLiveCycle] = useState<{
    id: string;
    status: Props["cycleStatus"];
    regular_start: string;
    regular_end: string;
    daily_start: string;
    daily_end: string;
  } | null>(null);
  const [windowNow, setWindowNow] = useState(() => Date.now());
  const [search, setSearch] = useState("");
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [viewMode, setViewMode] = useState<"map" | "grid">("map");
  const [toast, setToast] = useState<{ type: ToastType; title: string; message: string } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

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
      optimisticCycleId === cycleId
        ? [...allocations.filter((a) => a.user_id !== optimisticAllocation.user_id && a.cart_id !== optimisticAllocation.cart_id), optimisticAllocation]
        : allocations,
    [allocations, cycleId, optimisticAllocation, optimisticCycleId],
  );
  const allocationByCart = useMemo(
    () => new Map(visibleAllocations.map((allocation) => [allocation.cart_id, allocation])),
    [visibleAllocations],
  );
  const cartsById = useMemo(() => new Map(carts.map((c) => [c.id, c])), [carts]);

  const ownAllocation = visibleAllocations.find((allocation) => allocation.user_id === currentUserId);
  const ownCart = ownAllocation ? cartsById.get(ownAllocation.cart_id) ?? null : null;
  const homeCart = useMemo(
    () => (currentUserId ? carts.find((c) => c.assigned_user_id === currentUserId) ?? null : null),
    [carts, currentUserId],
  );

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
        ? windowNow >= Date.parse(effectiveWindowStart) && windowNow < Date.parse(effectiveWindowEnd)
        : isWindowOpen;

  // Boundary-only window watcher: checks every 1s in JS, but ONLY triggers a React
  // re-render at the exact second the session opens or closes (0 idle re-renders/min).
  useEffect(() => {
    if (allocationPaused || effectiveStatus === "FINAL" || !effectiveWindowStart || !effectiveWindowEnd) {
      return;
    }
    const startMs = Date.parse(effectiveWindowStart);
    const endMs = Date.parse(effectiveWindowEnd);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return;

    let lastOpen = Date.now() >= startMs && Date.now() < endMs;
    const timer = window.setInterval(() => {
      const currentMs = Date.now();
      const nextOpen = currentMs >= startMs && currentMs < endMs;
      if (nextOpen !== lastOpen) {
        lastOpen = nextOpen;
        setWindowNow(currentMs);
      }
    }, 1_000);

    return () => window.clearInterval(timer);
  }, [allocationPaused, effectiveStatus, effectiveWindowEnd, effectiveWindowStart]);
  const replacementOpen = replacementSession?.status === "OPEN";
  const isRegularNormalMode = role === "REGULAR" && !replacementOpen;
  const hasHomeCartLock = Boolean(isRegularNormalMode && homeCart);

  const effectiveOffDays = useMemo(
    () => (demoMode ? (demoOffDay ? [demoOffDay] : offDays) : offDays),
    [demoMode, demoOffDay, offDays],
  );
  const offDayUserIds = useMemo(() => new Set(effectiveOffDays.map((o) => o.user_id)), [effectiveOffDays]);
  const ownOffDay = useMemo(
    () => effectiveOffDays.find((o) => o.user_id === currentUserId) ?? null,
    [currentUserId, effectiveOffDays],
  );
  const canDeclareOffDay = Boolean(
    cycleId &&
      currentUserId &&
      role === "REGULAR" &&
      effectiveStatus !== "FINAL" &&
      !ownAllocation &&
      !ownOffDay,
  );

  const canAllocate = Boolean(
    cycleId &&
      currentUserId &&
      role !== "ADMIN" &&
      !allocationPaused &&
      timedWindowOpen &&
      !ownAllocation &&
      !ownOffDay &&
      (!replacementSession || replacementOpen),
  );

  // Swap requests (incoming & outgoing)
  const effectiveSwaps = demoMode ? demoSwaps : swapRequests;
  const incomingSwaps = useMemo(
    () => effectiveSwaps.filter((s) => s.status === "PENDING" && s.target_user_id === currentUserId),
    [currentUserId, effectiveSwaps],
  );
  const outgoingSwap = useMemo(
    () => effectiveSwaps.find((s) => s.status === "PENDING" && s.requester_user_id === currentUserId) ?? null,
    [currentUserId, effectiveSwaps],
  );

  const myEffectiveSwapCart = ownCart ?? homeCart;
  const canRequestSwap = Boolean(
    isRegularNormalMode &&
      timedWindowOpen &&
      myEffectiveSwapCart &&
      myEffectiveSwapCart.status === "ACTIVE" &&
      !ownOffDay &&
      !outgoingSwap,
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
      if (onlyAvailable && !isAvailable && allocation?.user_id !== currentUserId && cart.id !== homeCart?.id) {
        return false;
      }
      if (!query) return true;
      return (
        cart.cart_number.toLowerCase().includes(query) ||
        (allocation?.user_name ?? "").toLowerCase().includes(query) ||
        (cart.assigned_user_name ?? "").toLowerCase().includes(query)
      );
    });
  }, [allocationByCart, carts, currentUserId, cycleId, homeCart?.id, liveTaken, onlyAvailable, search]);

  function handleChipClick(cart: Cart) {
    if (!cycleId || busyCartId || swapBusy) return;

    // If REGULAR user has a Home Cart lock during Regular window:
    if (hasHomeCartLock) {
      if (cart.id === homeCart?.id) {
        if (canAllocate && cart.status === "ACTIVE") setConfirmation(cart);
        return;
      }

      // Clicking another Regular holder's active cart offers Mutual Swap!
      const cartOwnerId = allocationByCart.get(cart.id)?.user_id ?? cart.assigned_user_id;
      if (canRequestSwap && cart.status === "ACTIVE" && cartOwnerId && cartOwnerId !== currentUserId) {
        setSwapNote("");
        setSwapTargetCart(cart);
      }
      return;
    }

    // Normal Daily / Replacement / Unmapped Regular selection
    if (canAllocate && cart.status === "ACTIVE" && !allocationByCart.has(cart.id)) {
      // Prevent unmapped user from clicking someone else's reserved home cart during Regular
      if (isRegularNormalMode && cart.assigned_user_id && cart.assigned_user_id !== currentUserId) {
        return;
      }
      setConfirmation(cart);
    }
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
        title: "Cart berhasil dikonfirmasi (Demo)",
        message: `${cart.cart_number} tercatat sebagai cart kamu untuk siklus ini.`,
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

  async function submitSwapRequest() {
    if (!cycleId || !swapTargetCart || !myEffectiveSwapCart || swapBusy) return;
    setSwapBusy(true);
    setError("");

    try {
      if (demoMode && currentUserId) {
        const ownerName =
          allocationByCart.get(swapTargetCart.id)?.user_name ??
          swapTargetCart.assigned_user_name ??
          "Mitra Regular";
        const newReq: SwapRequestRow = {
          id: `demo-swap-${Date.now()}`,
          allocation_cycle_id: cycleId,
          requester_user_id: currentUserId,
          requester_user_name: "Kamu",
          requester_cart_id: myEffectiveSwapCart.id,
          requester_cart_number: myEffectiveSwapCart.cart_number,
          target_user_id: swapTargetCart.assigned_user_id ?? "other-user",
          target_user_name: ownerName,
          target_cart_id: swapTargetCart.id,
          target_cart_number: swapTargetCart.cart_number,
          note: swapNote || null,
          status: "PENDING",
          created_at: new Date().toISOString(),
        };
        setDemoSwaps((prev) => [newReq, ...prev]);
        setSwapTargetCart(null);
        setSwapNote("");
        setToast({
          type: "success",
          title: "Ajakan tukar dikirim (Demo)",
          message: `Menunggu persetujuan ${ownerName} untuk menukar ${myEffectiveSwapCart.cart_number} ↔ ${swapTargetCart.cart_number}.`,
        });
        return;
      }

      const response = await fetch("/api/swaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cycleId,
          targetCartId: swapTargetCart.id,
          note: swapNote,
        }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "Gagal mengirim ajakan tukar cart.");
        setToast({ type: "error", title: "Gagal mengajukan tukar", message: result.error ?? "Coba lagi." });
        return;
      }

      await broadcastRealtimeEvent("swap_updated", { cycleId });
      setSwapTargetCart(null);
      setSwapNote("");
      setToast({
        type: "success",
        title: "Ajakan tukar terkirim",
        message: `Permintaan tukar ke ${swapTargetCart.cart_number} sudah dikirim. Menunggu persetujuan pemiliknya.`,
      });
      router.refresh();
    } catch {
      setToast({ type: "error", title: "Gagal mengajukan tukar", message: "Koneksi bermasalah." });
    } finally {
      setSwapBusy(false);
    }
  }

  async function respondSwap(
    swap: SwapRequestRow,
    decision: "ACCEPT" | "ACCEPT_LEND" | "REJECT" | "CANCEL",
  ) {
    if (swapBusy) return;
    setSwapBusy(true);
    setError("");

    try {
      if (demoMode) {
        setDemoSwaps((prev) =>
          prev.map((s) =>
            s.id === swap.id
              ? {
                  ...s,
                  status:
                    decision === "ACCEPT" || decision === "ACCEPT_LEND"
                      ? "ACCEPTED"
                      : decision === "REJECT"
                        ? "REJECTED"
                        : "CANCELLED",
                }
              : s,
          ),
        );
        if (decision === "ACCEPT" && currentUserId && cycleId) {
          setOptimisticCycleId(cycleId);
          setOptimisticAllocation({
            cart_id: swap.requester_cart_id,
            user_id: currentUserId,
            allocation_type: "REGULAR",
            status: "ALLOCATED",
            user_name: "Kamu",
          });
        } else if (decision === "ACCEPT_LEND") {
          setOptimisticAllocation(null);
        }
        setToast({
          type: "success",
          title:
            decision === "ACCEPT"
              ? "Tukar cart disetujui! (Demo)"
              : decision === "ACCEPT_LEND"
                ? "Cart berhasil dipinjamkan! (Demo)"
                : decision === "REJECT"
                  ? "Ajakan ditolak"
                  : "Pengajuan dibatalkan",
          message:
            decision === "ACCEPT"
              ? `Untuk siklus besok kamu memakai ${swap.requester_cart_number ?? "cart tukaran"} (berlaku 1 hari).`
              : decision === "ACCEPT_LEND"
                ? `${swap.requester_user_name ?? "Mitra"} memakai ${swap.target_cart_number ?? "cart kamu"} besok, kamu tercatat libur, dan ${swap.requester_cart_number ?? "cart asal"} bebas untuk anak Daily.`
                : "Status cart kamu tetap tidak berubah.",
        });
        return;
      }

      const response = await fetch("/api/swaps", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: swap.id, decision }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setToast({ type: "error", title: "Gagal memproses permintaan", message: result.error ?? "Coba lagi." });
        return;
      }

      if (cycleId) await broadcastRealtimeEvent("swap_updated", { cycleId });
      setToast({
        type: "success",
        title:
          decision === "ACCEPT"
            ? "Tukar cart berhasil!"
            : decision === "ACCEPT_LEND"
              ? "Cart dipinjamkan (Kamu Libur Besok)"
              : decision === "REJECT"
                ? "Ajakan ditolak"
                : "Pengajuan dibatalkan",
        message:
          decision === "ACCEPT"
            ? "Pertukaran sah untuk siklus ini. Besok malam kembali ke cart pegangan masing-masing."
            : decision === "ACCEPT_LEND"
              ? "Unit dipinjamkan untuk 1 hari ini dan cart asal peminjam tetap terbuka untuk sesi Daily."
              : "Tidak ada perubahan pada cart kamu.",
      });
      router.refresh();
    } catch {
      setToast({ type: "error", title: "Koneksi bermasalah", message: "Coba ulangi beberapa saat lagi." });
    } finally {
      setSwapBusy(false);
    }
  }

  async function submitOffDay() {
    if (!cycleId || offDayBusy) return;
    setOffDayBusy(true);
    try {
      if (demoMode && currentUserId) {
        setDemoOffDay({
          id: `demo-off-${Date.now()}`,
          allocation_cycle_id: cycleId,
          user_id: currentUserId,
          cart_id: homeCart?.id ?? null,
          reason: offDayReason.trim() || null,
          created_at: new Date().toISOString(),
        });
        setOffDayModalOpen(false);
        setOffDayReason("");
        setToast({
          type: "success",
          title: "Status Libur Tercatat (Demo)",
          message: homeCart
            ? `${homeCart.cart_number} dilepas untuk 1 siklus ini. Cart pegangan tetapmu aman untuk besoknya.`
            : "Status liburmu tercatat untuk siklus ini.",
        });
        return;
      }

      const response = await fetch("/api/off-day", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId, reason: offDayReason.trim() || undefined }),
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setToast({ type: "error", title: "Gagal mencatat libur", message: result.error ?? "Coba lagi." });
        return;
      }

      setOffDayModalOpen(false);
      setOffDayReason("");
      await broadcastRealtimeEvent("off_day_updated", { cycleId });
      setToast({
        type: "success",
        title: "Status Libur Tercatat",
        message: homeCart
          ? `${homeCart.cart_number} dilepas khusus untuk siklus ini agar bisa dipakai rekan lain. Besoknya tetap milikmu.`
          : "Status liburmu tercatat untuk siklus ini.",
      });
      router.refresh();
    } catch {
      setToast({ type: "error", title: "Koneksi bermasalah", message: "Coba ulangi beberapa saat lagi." });
    } finally {
      setOffDayBusy(false);
    }
  }

  async function cancelOffDay() {
    if (!cycleId || offDayBusy) return;
    setOffDayBusy(true);
    try {
      if (demoMode) {
        setDemoOffDay(null);
        setToast({
          type: "success",
          title: "Status Libur Dibatalkan (Demo)",
          message: "Kamu bisa kembali mengonfirmasi cart peganganmu.",
        });
        return;
      }

      const response = await fetch("/api/off-day", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId }),
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setToast({ type: "error", title: "Tidak dapat dibatalkan", message: result.error ?? "Coba lagi." });
        return;
      }

      await broadcastRealtimeEvent("off_day_updated", { cycleId });
      setToast({
        type: "success",
        title: "Status Libur Dibatalkan",
        message: "Kamu kembali aktif dan dapat mengonfirmasi cart peganganmu.",
      });
      router.refresh();
    } catch {
      setToast({ type: "error", title: "Koneksi bermasalah", message: "Coba ulangi beberapa saat lagi." });
    } finally {
      setOffDayBusy(false);
    }
  }

  const isSwappedAllocation = Boolean(ownCart && homeCart && ownCart.id !== homeCart.id);

  return (
    <div>
      {toast ? <Toast {...toast} onClose={closeToast} /> : null}

      {/* 1. Incoming Swap Requests Requiring Consent */}
      {incomingSwaps.map((swap) => {
        const reqCartNum = swap.requester_cart_number ?? cartsById.get(swap.requester_cart_id)?.cart_number ?? "Cart";
        const tgtCartNum = swap.target_cart_number ?? cartsById.get(swap.target_cart_id)?.cart_number ?? "Cart";
        const reqName =
          swap.requester_user_name ?? cartsById.get(swap.requester_cart_id)?.assigned_user_name ?? "Mitra Regular";

        return (
          <div key={swap.id} className="swap-banner swap-banner-incoming" role="region" aria-label="Permintaan tukar cart">
            <div>
              <p className="eyebrow" style={{ color: "var(--status-wait-text)", marginBottom: 4 }}>
                🔄 AJAKAN TUKAR / PINJAM CART 1 HARI
              </p>
              <strong style={{ fontSize: 14.5, display: "block", marginBottom: 4 }}>
                {reqName} ({reqCartNum}) ingin memakai <span className="tabular">{tgtCartNum}</span> milikmu
              </strong>
              <p className="muted" style={{ margin: 0 }}>
                Pilih <strong>Tukar Pakai</strong> bila kamu juga jalan besok, atau <strong>Pinjamkan Saja</strong> bila
                kamu libur besok (supaya {reqCartNum} tetap kosong untuk anak Daily).
                {swap.note ? (
                  <>
                    <br />
                    Catatan: <em>&ldquo;{swap.note}&rdquo;</em>
                  </>
                ) : null}
              </p>
            </div>
            <div className="swap-banner-actions">
              <button
                type="button"
                className="btn-secondary"
                disabled={swapBusy}
                onClick={() => void respondSwap(swap, "REJECT")}
              >
                Tolak
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={swapBusy}
                onClick={() => void respondSwap(swap, "ACCEPT_LEND")}
              >
                Pinjamkan (Saya Libur)
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={swapBusy}
                onClick={() => void respondSwap(swap, "ACCEPT")}
              >
                {swapBusy ? "Memproses..." : `Tukar Pakai (${reqCartNum})`}
              </button>
            </div>
          </div>
        );
      })}

      {/* 2. Outgoing Pending Swap Request */}
      {outgoingSwap ? (
        <div className="swap-banner" role="status">
          <div>
            <p className="eyebrow" style={{ marginBottom: 3 }}>
              ⏳ MENUNGGU PERSETUJUAN PIHAK KEDUA
            </p>
            <strong style={{ fontSize: 13.5 }}>
              Ajakan tukar{" "}
              <span className="tabular">
                {outgoingSwap.requester_cart_number ?? cartsById.get(outgoingSwap.requester_cart_id)?.cart_number} ↔{" "}
                {outgoingSwap.target_cart_number ?? cartsById.get(outgoingSwap.target_cart_id)?.cart_number}
              </span>{" "}
              sedang menunggu jawaban{" "}
              {outgoingSwap.target_user_name ?? cartsById.get(outgoingSwap.target_cart_id)?.assigned_user_name ?? "pemilik cart"}.
            </strong>
          </div>
          <button
            type="button"
            className="btn-secondary"
            disabled={swapBusy}
            onClick={() => void respondSwap(outgoingSwap, "CANCEL")}
          >
            Batalkan
          </button>
        </div>
      ) : null}

      {/* 3. Confirmed Ticket OR Regular Home Cart Card */}
      {ownAllocation && ownCart ? (
        <div className="mitra-ticket" role="status">
          <div>
            <p className="eyebrow" style={{ color: "var(--status-avail-text)", marginBottom: 2 }}>
              CART KAMU SIKLUS INI
            </p>
            <div className="mitra-ticket-code">{ownCart.cart_number}</div>
            <p className="muted" style={{ margin: 0 }}>
              {isSwappedAllocation ? (
                <>
                  Hasil <strong>Tukar Cart 1 Hari</strong> (cart pegangan tetapmu: <strong>{homeCart?.cart_number}</strong>)
                </>
              ) : (
                <>
                  Tercatat melalui jalur <strong>{ownAllocation.allocation_type}</strong>
                  {canRequestSwap ? " · Ketuk cart mitra Regular lain di bawah jika ingin mengajukan tukar 1 hari." : ""}
                </>
              )}
            </p>
          </div>
          <span className="badge badge-green">✓ Terkonfirmasi</span>
        </div>
      ) : ownOffDay ? (
        <div className="off-day-card" role="status">
          <div>
            <p className="eyebrow" style={{ color: "var(--status-wait-text)", marginBottom: 2 }}>
              STATUS: LIBUR UNTUK SIKLUS INI
            </p>
            <div className="mitra-ticket-code" style={{ color: "var(--text-primary)", fontSize: 22 }}>
              {homeCart ? `${homeCart.cart_number} Dilepas (1 Hari)` : "Tercatat Libur"}
            </div>
            <p className="muted" style={{ margin: 0 }}>
              {homeCart
                ? `Unit ${homeCart.cart_number} dibuka sementara agar bisa dipinjam rekan lain untuk siklus ini. Status cart pegangan tetapmu untuk hari berikutnya tetap aman.`
                : "Kamu tercatat libur untuk siklus ini."}
              {ownOffDay.reason ? (
                <>
                  <br />
                  Catatan: <em>&ldquo;{ownOffDay.reason}&rdquo;</em>
                </>
              ) : null}
            </p>
          </div>
          {effectiveStatus !== "FINAL" ? (
            <button
              type="button"
              className="btn-secondary"
              disabled={offDayBusy}
              onClick={() => void cancelOffDay()}
            >
              {offDayBusy ? "Memproses..." : "Batalkan Libur"}
            </button>
          ) : null}
        </div>
      ) : hasHomeCartLock && homeCart ? (
        homeCart.status === "UNAVAILABLE" ? (
          <div className="mitra-replacement-banner" role="status">
            <div>
              <strong>Cart Pegangan Kamu ({homeCart.cart_number}) Sedang Tidak Tersedia</strong>
              <span style={{ fontSize: 12.5 }}>
                Unit {homeCart.cart_number} sedang dalam perawatan/kendala. Kamu akan memilih unit cadangan pada{" "}
                <strong>Sesi Replacement</strong>.
              </span>
            </div>
            <span className="badge">Kendala Unit</span>
          </div>
        ) : (
          <div className="home-cart-card">
            <div>
              <p className="eyebrow" style={{ color: "var(--action-link)", marginBottom: 2 }}>
                CART PEGANGAN TETAP KAMU (ANTI SALAH KLIK)
              </p>
              <div className="mitra-ticket-code" style={{ color: "var(--text-primary)" }}>
                {homeCart.cart_number}
              </div>
              <p className="muted" style={{ margin: 0 }}>
                {timedWindowOpen
                  ? "Konfirmasi 1 klik untuk memakai cart peganganmu besok, atau lepas 1 hari bila kamu libur."
                  : "Tombol konfirmasi terbuka saat Sesi Regular dimulai. Jika besok libur, kamu sudah bisa lepas cart dari sekarang."}
              </p>
            </div>
            <div className="home-cart-actions">
              <button
                type="button"
                className="btn-primary"
                disabled={!canAllocate || Boolean(busyCartId)}
                onClick={() => handleChipClick(homeCart)}
              >
                {busyCartId === homeCart.id ? "Menyimpan..." : `✓ Konfirmasi ${homeCart.cart_number}`}
              </button>
              {canDeclareOffDay ? (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={offDayBusy}
                  onClick={() => {
                    setOffDayReason("");
                    setOffDayModalOpen(true);
                  }}
                >
                  Besok Saya Libur
                </button>
              ) : null}
            </div>
          </div>
        )
      ) : null}

      {/* 4. Replacement Session Banner */}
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
            : hasHomeCartLock
              ? timedWindowOpen
                ? "Cart lain dikunci · Ketuk cart mitra Regular lain untuk Ajukan Tukar 1 Hari"
                : "Menunggu sesi Regular dibuka"
              : replacementSession
                ? replacementOpen && timedWindowOpen
                  ? "Silakan pilih cart pengganti yang tersedia"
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
          aria-label="Cari nomor cart atau nama pemegang"
          className="mitra-board-search"
          placeholder="Cari nomor cart atau nama mitra (mis. BKS-042)..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <div className="mitra-toolbar-controls">
          <div className="mitra-filter-pills" role="group" aria-label="Mode tampilan cart">
            <button
              type="button"
              className="mitra-filter-pill"
              aria-pressed={viewMode === "map"}
              onClick={() => setViewMode("map")}
            >
              Denah Parkir
            </button>
            <button
              type="button"
              className="mitra-filter-pill"
              aria-pressed={viewMode === "grid"}
              onClick={() => setViewMode("grid")}
            >
              Daftar
            </button>
          </div>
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
      ) : viewMode === "map" ? (
        (() => {
          const matchingIds = new Set(filteredCarts.map((c) => c.id));
          const hasFilterActive = Boolean(search.trim()) || onlyAvailable;
          const mapSlots: ParkingMapSlotState[] = carts.map((cart) => {
            const allocation = allocationByCart.get(cart.id);
            const unavailable = cart.status === "UNAVAILABLE";
            const liveAllocated = liveTaken?.cycleId === cycleId && liveTaken.cartIds.includes(cart.id);
            const allocated = Boolean(allocation) || liveAllocated;
            const own = allocation?.user_id === currentUserId;
            const isMyHome = homeCart?.id === cart.id;
            const isBusy = busyCartId === cart.id;
            const holderName = allocation?.user_name ?? cart.assigned_user_name ?? null;
            const ownerId = allocation?.user_id ?? cart.assigned_user_id ?? null;
            const holderIsOff = Boolean(cart.assigned_user_id && offDayUserIds.has(cart.assigned_user_id));

            const isSwappableTarget = Boolean(
              hasHomeCartLock &&
                canRequestSwap &&
                !unavailable &&
                ownerId &&
                ownerId !== currentUserId,
            );

            const isLockedOtherHome = Boolean(
              isRegularNormalMode &&
                cart.assigned_user_id &&
                cart.assigned_user_id !== currentUserId &&
                !holderIsOff,
            );

            const isSelectableNormal = Boolean(
              !hasHomeCartLock && canAllocate && !unavailable && !allocated && !isLockedOtherHome,
            );

            const isSelectableHome = Boolean(hasHomeCartLock && isMyHome && canAllocate && !unavailable && !allocated);
            const interactive = isSelectableHome || isSwappableTarget || isSelectableNormal;
            const disabled = !interactive || Boolean(busyCartId) || swapBusy || offDayBusy;

            const reasonLabel =
              cart.unavailable_reason === "MAINTENANCE"
                ? "Maintenance"
                : cart.unavailable_reason === "DAMAGED"
                  ? "Rusak"
                  : "Tidak tersedia";

            return {
              cart,
              unavailable,
              allocated,
              own,
              isMyHome,
              isBusy,
              holderName,
              holderIsOff,
              isSwappableTarget,
              isLockedOtherHome,
              interactive,
              disabled,
              reasonLabel,
              dimmed: hasFilterActive && !matchingIds.has(cart.id),
            };
          });

          return <DepotParkingMap slots={mapSlots} onSelectCart={handleChipClick} />;
        })()
      ) : (
        <div className="cart-grid">
          {filteredCarts.map((cart) => {
            const allocation = allocationByCart.get(cart.id);
            const unavailable = cart.status === "UNAVAILABLE";
            const liveAllocated = liveTaken?.cycleId === cycleId && liveTaken.cartIds.includes(cart.id);
            const allocated = Boolean(allocation) || liveAllocated;
            const own = allocation?.user_id === currentUserId;
            const isMyHome = homeCart?.id === cart.id;
            const isBusy = busyCartId === cart.id;
            const holderName = allocation?.user_name ?? cart.assigned_user_name ?? null;
            const ownerId = allocation?.user_id ?? cart.assigned_user_id ?? null;
            const holderIsOff = Boolean(cart.assigned_user_id && offDayUserIds.has(cart.assigned_user_id));

            const isSwappableTarget = Boolean(
              hasHomeCartLock &&
                canRequestSwap &&
                !unavailable &&
                ownerId &&
                ownerId !== currentUserId,
            );

            const isSelectableNormal = Boolean(
              !hasHomeCartLock &&
                canAllocate &&
                !unavailable &&
                !allocated &&
                !(
                  isRegularNormalMode &&
                  cart.assigned_user_id &&
                  cart.assigned_user_id !== currentUserId &&
                  !holderIsOff
                ),
            );

            const isSelectableHome = Boolean(hasHomeCartLock && isMyHome && canAllocate && !unavailable && !allocated);

            const interactive = isSelectableHome || isSwappableTarget || isSelectableNormal;
            const disabled = !interactive || Boolean(busyCartId) || swapBusy || offDayBusy;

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
              own || (isMyHome && !ownAllocation && !unavailable) ? "cart-chip-own" : "",
              isSwappableTarget ? "cart-chip-swappable" : "",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <button
                className={className}
                disabled={disabled}
                key={cart.id}
                onClick={() => handleChipClick(cart)}
                title={
                  unavailable
                    ? reasonLabel
                    : own
                      ? "Cart kamu siklus ini"
                      : isMyHome
                        ? "Cart pegangan tetap kamu"
                        : isSwappableTarget
                          ? `Ajukan tukar cart 1 hari dengan ${holderName ?? cart.cart_number}`
                          : holderName
                            ? `Pegangan/Dipakai: ${holderName}`
                            : "Tersedia"
                }
                type="button"
              >
                {isBusy ? "..." : cart.cart_number}
                {unavailable ? (
                  <small>{reasonLabel}</small>
                ) : own ? (
                  <small>Cart Kamu</small>
                ) : isMyHome ? (
                  <small>Peganganmu</small>
                ) : isSwappableTarget ? (
                  <small style={{ color: "var(--action-link)" }}>⇄ {holderName ?? "Tukar"}</small>
                ) : allocated ? (
                  <small>{allocation?.user_name ?? "Terisi"}</small>
                ) : holderIsOff ? (
                  <small style={{ color: "var(--status-avail-text)" }}>Dilepas (Libur)</small>
                ) : holderName && isRegularNormalMode ? (
                  <small>🔒 {holderName}</small>
                ) : (
                  <small style={{ color: "var(--status-avail-text)" }}>Tersedia</small>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Confirm Own Cart Dialog */}
      <ConfirmDialog
        open={confirmation !== null}
        title={`Konfirmasi pakai ${confirmation?.cart_number ?? "cart"}?`}
        confirmLabel="Ya, konfirmasi cart"
        message={
          hasHomeCartLock
            ? `${confirmation?.cart_number ?? ""} adalah cart pegangan tetap kamu dan akan dicatat untuk keberangkatan besok.`
            : `Cart ${confirmation?.cart_number ?? ""} akan ditetapkan untuk kamu pada siklus ini.`
        }
        onCancel={() => setConfirmation(null)}
        onConfirm={() => void confirmAllocation()}
      />

      {/* Mutual Swap Request Modal */}
      {swapTargetCart && myEffectiveSwapCart ? (
        <div className="confirm-backdrop" role="presentation" onMouseDown={() => setSwapTargetCart(null)}>
          <section
            className="confirm-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="swap-modal-title"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="confirm-icon" aria-hidden="true">
              ⇄
            </div>
            <div className="confirm-content">
              <p className="eyebrow">TUKAR ATAU PINJAM CART (1 HARI)</p>
              <h3 id="swap-modal-title">
                Ajukan ke {swapTargetCart.cart_number} (Cartmu: {myEffectiveSwapCart.cart_number})?
              </h3>
              <p style={{ marginBottom: 14 }}>
                Permintaan akan dikirim ke{" "}
                <strong>
                  {allocationByCart.get(swapTargetCart.id)?.user_name ??
                    swapTargetCart.assigned_user_name ??
                    "pemilik cart"}
                </strong>
                . Pemilik dapat memilih <strong>Tukar Pakai</strong> (bila sama-sama jalan) atau{" "}
                <strong>Pinjamkan Saja</strong> (bila dia libur besok).
              </p>

              <label
                style={{
                  display: "grid",
                  gap: 6,
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: "var(--text-primary)",
                }}
              >
                Catatan singkat (opsional)
                <input
                  value={swapNote}
                  onChange={(e) => setSwapNote(e.target.value)}
                  maxLength={140}
                  placeholder="Contoh: besok titik mangkal dekat area BKS-042"
                  style={{
                    width: "100%",
                    minHeight: 40,
                    padding: "8px 12px",
                    borderRadius: 8,
                    border: "1px solid var(--border-subtle)",
                  }}
                />
              </label>
            </div>

            <div className="confirm-actions">
              <button className="confirm-cancel" type="button" onClick={() => setSwapTargetCart(null)}>
                Batal
              </button>
              <button
                className="confirm-submit"
                type="button"
                disabled={swapBusy}
                onClick={() => void submitSwapRequest()}
              >
                {swapBusy ? "Mengirim..." : "Kirim ajakan tukar"}
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {/* Self-Declare Off-Day Modal */}
      {offDayModalOpen ? (
        <div className="confirm-backdrop" role="presentation" onMouseDown={() => setOffDayModalOpen(false)}>
          <section
            className="confirm-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="off-day-modal-title"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="confirm-icon" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="4" width="18" height="18" rx="3" />
                <path d="M16 2v4M8 2v4M3 10h18" strokeLinecap="round" />
                <path d="m9 15 2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <div className="confirm-content">
              <p className="eyebrow">LEPAS CART 1 HARI (LIBUR)</p>
              <h3 id="off-day-modal-title">
                Tandai besok libur{homeCart ? ` & lepas ${homeCart.cart_number}` : ""}?
              </h3>
              <p style={{ marginBottom: 14 }}>
                {homeCart ? (
                  <>
                    Unit <strong>{homeCart.cart_number}</strong> akan langsung dibuka agar bisa dipinjam rekan lain
                    khusus untuk siklus ini. <strong>Cart pegangan tetapmu untuk hari berikutnya tetap aman.</strong>
                  </>
                ) : (
                  "Kamu akan tercatat libur untuk siklus ini."
                )}
              </p>

              <label
                style={{
                  display: "grid",
                  gap: 6,
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: "var(--text-primary)",
                }}
              >
                Catatan singkat (opsional)
                <input
                  value={offDayReason}
                  onChange={(e) => setOffDayReason(e.target.value)}
                  maxLength={140}
                  placeholder="Contoh: izin keluarga / jadwal libur mingguan"
                  style={{
                    width: "100%",
                    minHeight: 40,
                    padding: "8px 12px",
                    borderRadius: 8,
                    border: "1px solid var(--border-subtle)",
                  }}
                />
              </label>
            </div>

            <div className="confirm-actions">
              <button className="confirm-cancel" type="button" onClick={() => setOffDayModalOpen(false)}>
                Batal
              </button>
              <button
                className="confirm-submit"
                type="button"
                disabled={offDayBusy}
                onClick={() => void submitOffDay()}
              >
                {offDayBusy ? "Menyimpan..." : "Ya, besok saya libur"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
