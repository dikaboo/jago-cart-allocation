"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/app/components/confirm-dialog";

type Cart = {
  id: string;
  cart_number: string;
  status: "ACTIVE" | "UNAVAILABLE";
};

type Props = {
  carts: Cart[];
  allocations: Array<{ cart_id: string; user_name?: string }>;
};

export function AdminCartControls({ carts, allocations }: Props) {
  const router = useRouter();
  const allocated = new Map(allocations.map((allocation) => [allocation.cart_id, allocation.user_name]));
  const [reason, setReason] = useState<"MAINTENANCE" | "DAMAGED" | "OTHER">("MAINTENANCE");
  const [notes, setNotes] = useState("");
  const [busyCartId, setBusyCartId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<{ cart: Cart; message: string; activate: boolean } | null>(null);

  async function changeStatus(cart: Cart) {
    const isUnavailable = cart.status === "UNAVAILABLE";
    const hasAllocation = allocated.has(cart.id);
    const warning = hasAllocation && !isUnavailable
      ? " Cart ini sedang teralokasi. Allocation tetap disimpan dan akan ditandai affected."
      : "";
    const message = isUnavailable
      ? `${cart.cart_number} akan diaktifkan kembali. Lanjutkan?`
      : `${cart.cart_number} akan ditandai unavailable.${warning} Lanjutkan?`;

    setConfirmation({ cart, message, activate: isUnavailable });
  }

  async function confirmStatusChange() {
    if (!confirmation) return;
    const { cart, activate } = confirmation;
    setConfirmation(null);

    setBusyCartId(cart.id);
    setError("");

    try {
      const response = await fetch("/api/admin/carts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cartId: cart.id,
          status: activate ? "ACTIVE" : "UNAVAILABLE",
          reason: activate ? undefined : reason,
          notes: activate ? undefined : notes,
        }),
      });
      const result = await response.json() as { error?: string };

      if (!response.ok) {
        setError(result.error ?? "Status cart gagal diubah.");
        return;
      }

      setNotes("");
      router.refresh();
    } catch {
      setError("Koneksi bermasalah. Coba ulangi.");
    } finally {
      setBusyCartId(null);
    }
  }

  return (
    <div className="admin-cart-controls">
      <div className="allocation-help">
        <span>Admin control • {carts.length} cart</span>
        <span>Pilih cart untuk mengubah availability</span>
      </div>

      <div className="admin-cart-form">
        <label>
          Alasan unavailable
          <select value={reason} onChange={(event) => setReason(event.target.value as typeof reason)}>
            <option value="MAINTENANCE">Maintenance</option>
            <option value="DAMAGED">Rusak</option>
            <option value="OTHER">Lainnya</option>
          </select>
        </label>
        <label>
          Catatan (opsional)
          <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Contoh: roda depan rusak" />
        </label>
      </div>

      {error ? <p className="form-error allocation-error">{error}</p> : null}

      <div className="cart-grid">
        {carts.map((cart) => {
          const isUnavailable = cart.status === "UNAVAILABLE";
          const isAllocated = allocated.has(cart.id);
          const ownerName = allocated.get(cart.id);
          const className = [
            "cart-chip",
            isUnavailable ? "cart-chip-unavailable" : "",
            isAllocated ? "cart-chip-allocated" : "",
          ].filter(Boolean).join(" ");

          return (
            <button
              className={className}
              disabled={busyCartId !== null}
              key={cart.id}
              onClick={() => changeStatus(cart)}
              title={isUnavailable ? "Aktifkan kembali" : "Tandai unavailable"}
              type="button"
            >
              {cart.cart_number}
              <small>{isUnavailable ? "ACTIVATE" : isAllocated ? ownerName ?? "ALLOCATED" : "SET UNAVAILABLE"}</small>
            </button>
          );
        })}
      </div>
      <ConfirmDialog
        open={confirmation !== null}
        title={confirmation?.activate ? "Aktifkan kembali cart?" : "Tandai cart unavailable?"}
        message={confirmation?.message ?? "Lanjutkan aksi ini?"}
        danger={!confirmation?.activate}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => void confirmStatusChange()}
      />
    </div>
  );
}
