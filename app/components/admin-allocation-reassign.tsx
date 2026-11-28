"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/app/components/confirm-dialog";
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

type Allocation = {
  id: string;
  cart_id: string;
  user_id: string;
  user_name?: string;
  allocation_type: "REGULAR" | "DAILY" | "REPLACEMENT";
  status: "ALLOCATED" | "FINAL";
};

type Props = {
  cycleId: string;
  users: User[];
  carts: Cart[];
  allocations: Allocation[];
};

export function AdminAllocationReassign({ cycleId, users, carts, allocations }: Props) {
  const router = useRouter();
  const [allocationId, setAllocationId] = useState("");
  const [targetUserId, setTargetUserId] = useState("");
  const [reason, setReason] = useState("ADMIN_REASSIGNMENT");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; title: string; message: string } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  const activeAllocations = useMemo(
    () => allocations.filter((allocation) => allocation.status === "ALLOCATED"),
    [allocations],
  );
  const selectedAllocation = activeAllocations.find((allocation) => allocation.id === allocationId) ?? null;
  const allocatedUserIds = useMemo(() => new Set(activeAllocations.map((allocation) => allocation.user_id)), [activeAllocations]);
  const eligibleUsers = useMemo(
    () => users.filter((user) => user.status === "ACTIVE" && user.role !== "ADMIN" && !allocatedUserIds.has(user.id)),
    [allocatedUserIds, users],
  );

  function cartNumber(cartId: string) {
    return carts.find((cart) => cart.id === cartId)?.cart_number ?? "Cart tidak ditemukan";
  }

  function userName(userId: string, fallback?: string) {
    return users.find((user) => user.id === userId)?.name ?? fallback ?? "User tidak ditemukan";
  }

  function selectAllocation(value: string) {
    setAllocationId(value);
    setTargetUserId("");
    setError("");
  }

  async function executeReassign() {
    if (!selectedAllocation || !targetUserId || busy) return;
    setBusy(true);
    setError("");

    try {
      const response = await fetch("/api/admin/reassign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId, allocationId, targetUserId, reason }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Reassign cart gagal dilakukan.";
        setError(message);
        setToast({ type: "error", title: "Reassign gagal", message });
        return;
      }

      await broadcastRealtimeEvent("allocation_updated", { cycleId, cartId: selectedAllocation.cart_id });
      setAllocationId("");
      setTargetUserId("");
      setReason("ADMIN_REASSIGNMENT");
      setToast({ type: "success", title: "Cart berhasil direassign", message: `${cartNumber(selectedAllocation.cart_id)} sekarang diberikan ke user yang benar.` });
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "Reassign gagal", message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-replacement-panel admin-reassign-panel">
      {toast ? <Toast {...toast} onClose={closeToast} /> : null}
      <div className="admin-section-heading">
        <div>
          <p className="eyebrow">TEMPORARY CORRECTION</p>
          <h3>Reassign cart</h3>
        </div>
        <span className="badge">{activeAllocations.length} allocation aktif</span>
      </div>
      <p className="muted">Gunakan hanya jika user salah memilih cart. Allocation lama tetap disimpan sebagai history.</p>

      <div className="admin-replacement-form">
        <label>
          Allocation yang dikoreksi
          <select value={allocationId} onChange={(event) => selectAllocation(event.target.value)} disabled={busy}>
            <option value="">Pilih cart dan user</option>
            {activeAllocations.map((allocation) => (
              <option key={allocation.id} value={allocation.id}>
                {cartNumber(allocation.cart_id)} · {userName(allocation.user_id, allocation.user_name)}
              </option>
            ))}
          </select>
        </label>
        <label>
          User yang benar
          <select value={targetUserId} onChange={(event) => setTargetUserId(event.target.value)} disabled={busy || !selectedAllocation}>
            <option value="">Pilih user tujuan</option>
            {eligibleUsers.map((user) => <option key={user.id} value={user.id}>{user.name} · {user.role}</option>)}
          </select>
        </label>
        <label>
          Alasan
          <input value={reason} onChange={(event) => setReason(event.target.value)} disabled={busy} placeholder="Contoh: salah pilih cart" />
        </label>
        <button className="window-action" disabled={!selectedAllocation || !targetUserId || busy} onClick={() => setConfirmationOpen(true)} type="button">
          {busy ? "Memproses..." : "Reassign sementara"}
        </button>
      </div>
      {selectedAllocation ? <p className="muted reassign-summary">{cartNumber(selectedAllocation.cart_id)}: {userName(selectedAllocation.user_id, selectedAllocation.user_name)} → {userName(targetUserId, "user tujuan belum dipilih")}</p> : null}
      {error ? <p className="form-error allocation-error">{error}</p> : null}

      <ConfirmDialog
        open={confirmationOpen}
        title="Reassign cart ini?"
        message={selectedAllocation ? `${cartNumber(selectedAllocation.cart_id)} akan dipindahkan dari ${userName(selectedAllocation.user_id, selectedAllocation.user_name)} ke ${userName(targetUserId)}. History lama tetap disimpan.` : "Lanjutkan koreksi allocation?"}
        danger
        onCancel={() => setConfirmationOpen(false)}
        onConfirm={() => {
          setConfirmationOpen(false);
          void executeReassign();
        }}
      />
    </section>
  );
}
