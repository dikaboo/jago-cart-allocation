"use client";

import { useCallback, useState } from "react";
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
  allocation_type: "REGULAR" | "DAILY";
  status: "ALLOCATED" | "FINAL";
};

type Props = {
  cycleId: string | null;
  cycleLabel: string;
  role: "REGULAR" | "DAILY" | "ADMIN";
  carts: Cart[];
  allocations: Allocation[];
  currentUserId: string | null;
  isWindowOpen: boolean;
};

export function AllocationBoard({
  cycleId,
  cycleLabel,
  role,
  carts,
  allocations,
  currentUserId,
  isWindowOpen,
}: Props) {
  const router = useRouter();
  const [busyCartId, setBusyCartId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<Cart | null>(null);
  const [optimisticAllocation, setOptimisticAllocation] = useState<Allocation | null>(null);
  const [optimisticCycleId, setOptimisticCycleId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: ToastType; title: string; message: string } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  const visibleAllocations = optimisticAllocation && optimisticCycleId === cycleId && !allocations.some((allocation) => allocation.cart_id === optimisticAllocation.cart_id)
    ? [...allocations, optimisticAllocation]
    : allocations;
  const allocationByCart = new Map(visibleAllocations.map((allocation) => [allocation.cart_id, allocation]));
  const ownAllocation = visibleAllocations.find((allocation) => allocation.user_id === currentUserId);
  const canAllocate = Boolean(cycleId && currentUserId && role !== "ADMIN" && isWindowOpen && !ownAllocation);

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
          allocation_type: role === "DAILY" ? "DAILY" : "REGULAR",
          status: "ALLOCATED",
          user_name: "Kamu",
        });
      }
      setToast({ type: "success", title: "Allocation berhasil", message: `Cart ${cart.cart_number} berhasil dipilih.` });
      router.refresh();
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
        <span>{role === "ADMIN" ? "Admin hanya memonitor" : ownAllocation ? "Pilihan kamu sudah tersimpan" : isWindowOpen ? "Pilih satu cart" : "Window belum dibuka"}</span>
      </div>

      {error ? <p className="form-error allocation-error">{error}</p> : null}

      <div className="cart-grid">
        {carts.map((cart) => {
          const allocation = allocationByCart.get(cart.id);
          const unavailable = cart.status === "UNAVAILABLE";
          const allocated = Boolean(allocation);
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
