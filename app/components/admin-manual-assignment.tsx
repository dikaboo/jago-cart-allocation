"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/app/components/confirm-dialog";
import { Toast } from "@/app/components/toast";

type User = {
  id: string;
  name: string;
  email: string | null;
  employee_id?: string | null;
  role: "REGULAR" | "DAILY" | "ADMIN";
  status: "ACTIVE" | "INACTIVE" | "PENDING";
};

type Cart = {
  id: string;
  cart_number: string;
  status: "ACTIVE" | "UNAVAILABLE";
};

type Allocation = {
  cart_id: string;
  user_id: string;
  status: "ALLOCATED" | "FINAL";
};

type Props = {
  cycleId: string;
  users: User[];
  carts: Cart[];
  allocations: Allocation[];
};

export function AdminManualAssignment({ cycleId, users, carts, allocations }: Props) {
  const router = useRouter();
  const [userSearch, setUserSearch] = useState("");
  const [cartSearch, setCartSearch] = useState("");
  const [userId, setUserId] = useState("");
  const [cartId, setCartId] = useState("");
  const [reason, setReason] = useState("ADMIN_MANUAL_ASSIGNMENT");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; title: string; message: string } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  const activeAllocationUserIds = useMemo(
    () => new Set(allocations.filter((allocation) => allocation.status === "ALLOCATED").map((allocation) => allocation.user_id)),
    [allocations],
  );
  const activeAllocationCartIds = useMemo(
    () => new Set(allocations.filter((allocation) => allocation.status === "ALLOCATED").map((allocation) => allocation.cart_id)),
    [allocations],
  );
  const eligibleUsers = useMemo(() => {
    const query = userSearch.trim().toLowerCase();
    return users
      .filter((user) => user.status === "ACTIVE" && user.role !== "ADMIN" && !activeAllocationUserIds.has(user.id))
      .filter((user) => !query || [user.name, user.email ?? "", user.employee_id ?? ""].some((value) => value.toLowerCase().includes(query)))
      .sort((a, b) => {
        const byName = a.name.trim().localeCompare(b.name.trim(), "id-ID", { sensitivity: "base", numeric: true });
        return byName || (a.employee_id ?? "").localeCompare(b.employee_id ?? "", "id-ID", { sensitivity: "base", numeric: true });
      });
  }, [activeAllocationUserIds, userSearch, users]);
  const availableCarts = useMemo(() => {
    const query = cartSearch.trim().toLowerCase();
    return carts
      .filter((cart) => cart.status === "ACTIVE" && !activeAllocationCartIds.has(cart.id))
      .filter((cart) => !query || cart.cart_number.toLowerCase().includes(query))
      .sort((a, b) => a.cart_number.localeCompare(b.cart_number, "id-ID", { numeric: true }));
  }, [activeAllocationCartIds, cartSearch, carts]);
  const selectedUser = users.find((user) => user.id === userId);
  const selectedCart = carts.find((cart) => cart.id === cartId);

  function selectUser(value: string) {
    setUserId(value);
    setError("");
  }

  function selectCart(value: string) {
    setCartId(value);
    setError("");
  }

  async function executeAssignment() {
    if (!userId || !cartId || busy) return;
    setBusy(true);
    setError("");

    try {
      const response = await fetch("/api/admin/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId, userId, cartId, reason }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Assign manual gagal dilakukan.";
        setError(message);
        setToast({ type: "error", title: "Assign manual gagal", message });
        return;
      }

      const message = `${selectedUser?.name ?? "Jagoan"} mendapatkan ${selectedCart?.cart_number ?? "cart"}.`;
      setUserId("");
      setCartId("");
      setReason("ADMIN_MANUAL_ASSIGNMENT");
      setToast({ type: "success", title: "Cart berhasil di-assign", message });
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "Assign manual gagal", message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-replacement-panel admin-manual-assign-panel">
      {toast ? <Toast {...toast} onClose={closeToast} /> : null}
      <div className="admin-section-heading">
        <div>
          <p className="eyebrow">ADMIN OVERRIDE</p>
          <h3>Assign jagoan ke cart</h3>
        </div>
        <span className="badge">Manual</span>
      </div>
      <p className="muted">Dipakai jika Admin perlu menentukan cart secara langsung. Jagoan dan cart yang sudah aktif teralokasi tidak akan muncul.</p>

      <div className="admin-manual-assign-form">
        <label>
          Cari jagoan
          <input value={userSearch} onChange={(event) => setUserSearch(event.target.value)} placeholder="Nama, email, atau employee ID" disabled={busy} />
        </label>
        <label>
          Cari cart
          <input value={cartSearch} onChange={(event) => setCartSearch(event.target.value)} placeholder="Contoh: BKS-001" disabled={busy} />
        </label>
        <label>
          Jagoan
          <select value={userId} onChange={(event) => selectUser(event.target.value)} disabled={busy}>
            <option value="">Pilih jagoan</option>
            {eligibleUsers.map((user) => <option key={user.id} value={user.id}>{user.name} · {user.role}</option>)}
          </select>
        </label>
        <label>
          Cart
          <select value={cartId} onChange={(event) => selectCart(event.target.value)} disabled={busy}>
            <option value="">Pilih cart aktif</option>
            {availableCarts.map((cart) => <option key={cart.id} value={cart.id}>{cart.cart_number}</option>)}
          </select>
        </label>
        <label>
          Catatan
          <input value={reason} onChange={(event) => setReason(event.target.value)} disabled={busy} placeholder="Contoh: penyesuaian operasional" />
        </label>
        <button className="window-action" disabled={!userId || !cartId || busy} onClick={() => setConfirmationOpen(true)} type="button">
          {busy ? "Memproses..." : "Assign cart"}
        </button>
      </div>
      {selectedUser && selectedCart ? <p className="muted reassign-summary">{selectedUser.name} → {selectedCart.cart_number}</p> : null}
      {error ? <p className="form-error allocation-error">{error}</p> : null}

      <ConfirmDialog
        open={confirmationOpen}
        title="Assign cart secara manual?"
        message={selectedUser && selectedCart ? `${selectedCart.cart_number} akan diberikan ke ${selectedUser.name}. Aksi ini tercatat di audit log.` : "Lanjutkan assign manual?"}
        onCancel={() => setConfirmationOpen(false)}
        onConfirm={() => {
          setConfirmationOpen(false);
          void executeAssignment();
        }}
      />
    </section>
  );
}
