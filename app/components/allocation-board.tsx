"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/app/components/confirm-dialog";
import { Toast, type ToastType } from "@/app/components/toast";

type Cart = {
  id: string;
  cart_number: string;
  status: "ACTIVE" | "UNAVAILABLE";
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
}: Props) {
  const router = useRouter();
  const [busyCartId, setBusyCartId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<Cart | null>(null);
  const [optimisticAllocation, setOptimisticAllocation] = useState<Allocation | null>(null);
  const [optimisticCycleId, setOptimisticCycleId] = useState<string | null>(null);
  const [liveTaken, setLiveTaken] = useState<{ cycleId: string; cartIds: string[] } | null>(null);
  const [liveCycle, setLiveCycle] = useState<{ id: string; status: Props["cycleStatus"]; regular_start: string; regular_end: string; daily_start: string; daily_end: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());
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
      if (!nextCycle?.id || nextCycle.id !== cycleId || !nextCycle.status || !nextCycle.regular_start || !nextCycle.regular_end || !nextCycle.daily_start || !nextCycle.daily_end) return;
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

  const visibleAllocations = optimisticAllocation && optimisticCycleId === cycleId && !allocations.some((allocation) => allocation.cart_id === optimisticAllocation.cart_id)
    ? [...allocations, optimisticAllocation]
    : allocations;
  const allocationByCart = new Map(visibleAllocations.map((allocation) => [allocation.cart_id, allocation]));
  const ownAllocation = visibleAllocations.find((allocation) => allocation.user_id === currentUserId);
  const activeLiveCycle = liveCycle?.id === cycleId ? liveCycle : null;
  const effectiveStatus = activeLiveCycle?.status ?? cycleStatus;
  const effectiveWindowStart = replacementSession
    ? replacementSession.replacement_start
    : role === "DAILY" ? activeLiveCycle?.daily_start ?? windowStart : activeLiveCycle?.regular_start ?? windowStart;
  const effectiveWindowEnd = replacementSession
    ? replacementSession.replacement_end
    : role === "DAILY" ? activeLiveCycle?.daily_end ?? windowEnd : activeLiveCycle?.regular_end ?? windowEnd;
  const timedWindowOpen = allocationPaused || effectiveStatus === "FINAL"
    ? false
    : effectiveWindowStart && effectiveWindowEnd
      ? now >= Date.parse(effectiveWindowStart) && now < Date.parse(effectiveWindowEnd)
      : isWindowOpen;
  const replacementOpen = replacementSession?.status === "OPEN";
  const canAllocate = Boolean(cycleId && currentUserId && role !== "ADMIN" && !allocationPaused && timedWindowOpen && !ownAllocation && (!replacementSession || replacementOpen));

  async function handleSelect(cart: Cart) {
    if (!cycleId || !canAllocate || busyCartId) return;

    setConfirmation(cart);
  }

  async function confirmAllocation() {
    if (!cycleId || !confirmation) return;
    const cart = confirmation;
    setConfirmation(null);

    setBusyCartId(cart.id);
    setError("");

    try {
      const response = await fetch("/api/allocations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId, cartId: cart.id }),
      });
      const result = await response.json() as { error?: string; debug?: string };

      if (!response.ok) {
        const message = result.debug ? `${result.error ?? "Allocation gagal."} Detail: ${result.debug}` : result.error ?? "Allocation gagal.";
        setError(message);
        setToast({ type: "error", title: "Allocation gagal", message });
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
      setToast({ type: "success", title: "Allocation berhasil", message: `Cart ${cart.cart_number} berhasil dipilih.` });
      // The optimistic state updates the cart immediately; refresh in the
      // background so summary counters catch up without delaying the click.
      window.setTimeout(() => router.refresh(), 1000);
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "Allocation gagal", message });
    } finally {
      setBusyCartId(null);
    }
  }

  return (
    <div>
      {toast ? <Toast {...toast} onClose={closeToast} /> : null}
      <div className="allocation-help">
        <span>{cycleId ? cycleLabel : "Belum ada cycle"}</span>
        <span>{role === "ADMIN" ? "Admin hanya memonitor" : replacementSession ? (replacementOpen && timedWindowOpen ? "Pilih cart pengganti" : "Menunggu Replacement Window") : allocationPaused ? "Menunggu user terdampak selesai memilih" : ownAllocation ? "Pilihan kamu sudah tersimpan" : timedWindowOpen ? "Pilih satu cart" : "Window belum dibuka"}</span>
      </div>

      {error ? <p className="form-error allocation-error">{error}</p> : null}

      <div className="cart-grid">
        {carts.map((cart) => {
          const allocation = allocationByCart.get(cart.id);
          const unavailable = cart.status === "UNAVAILABLE";
          const liveAllocated = liveTaken?.cycleId === cycleId && liveTaken.cartIds.includes(cart.id);
          const allocated = Boolean(allocation) || liveAllocated;
          const own = allocation?.user_id === currentUserId;
          const disabled = unavailable || allocated || !canAllocate;
          const className = [
            "cart-chip",
            unavailable ? "cart-chip-unavailable" : "",
            allocated ? "cart-chip-allocated" : "",
            own ? "cart-chip-own" : "",
          ].filter(Boolean).join(" ");

          return (
            <button
              className={className}
              disabled={disabled}
              key={cart.id}
              onClick={() => handleSelect(cart)}
              title={unavailable ? "Unavailable" : allocated ? (own ? "Cart kamu" : `Dipakai oleh ${allocation?.user_name ?? "user lain"}`) : "Pilih cart ini"}
              type="button"
            >
              {cart.cart_number}
              {unavailable ? <small>UNAVAILABLE</small> : own ? <small>YOU</small> : allocated ? <small>{allocation?.user_name ?? "TAKEN"}</small> : null}
            </button>
          );
        })}
      </div>
      <ConfirmDialog
        open={confirmation !== null}
        title={`Pilih ${confirmation?.cart_number ?? "cart"}?`}
        message="Cart akan dialokasikan ke kamu dan pilihan ini tidak bisa diganti untuk cycle ini."
        onCancel={() => setConfirmation(null)}
        onConfirm={() => void confirmAllocation()}
      />
    </div>
  );
}
