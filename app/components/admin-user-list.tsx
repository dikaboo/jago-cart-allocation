"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { ConfirmDialog } from "@/app/components/confirm-dialog";
import { Toast } from "@/app/components/toast";

type User = {
  id: string;
  employee_id: string | null;
  talenta_id: string | null;
  email: string | null;
  name: string;
  role: "REGULAR" | "DAILY" | "ADMIN";
  status: "ACTIVE" | "INACTIVE" | "PENDING";
};

type StatusFilter = "active" | "archived" | "all";

export function AdminUserList({
  users,
  currentUserId,
  canManageAdminRole,
}: {
  users: User[];
  currentUserId: string;
  canManageAdminRole: boolean;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [toast, setToast] = useState<{ type: "success" | "error"; title: string; message: string } | null>(null);
  const [confirmation, setConfirmation] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    danger?: boolean;
    action: () => Promise<void>;
  } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  const counts = useMemo(() => {
    const active = users.filter((u) => u.status === "ACTIVE" || u.status === "PENDING").length;
    const archived = users.filter((u) => u.status === "INACTIVE").length;
    return { active, archived, all: users.length };
  }, [users]);

  const sortedUsers = useMemo(
    () =>
      [...users].sort((a, b) => {
        const pendingFirst = Number(b.status === "PENDING") - Number(a.status === "PENDING");
        return pendingFirst || a.name.localeCompare(b.name, "id", { sensitivity: "base" });
      }),
    [users],
  );

  const visibleUsers = useMemo(() => {
    const byStatus = sortedUsers.filter((user) => {
      if (statusFilter === "active") return user.status === "ACTIVE" || user.status === "PENDING";
      if (statusFilter === "archived") return user.status === "INACTIVE";
      return true;
    });
    const query = search.trim().toLowerCase();
    if (!query) return byStatus;
    return byStatus.filter((user) =>
      [user.name, user.email ?? "", user.employee_id ?? "", user.talenta_id ?? ""].some((value) =>
        value.toLowerCase().includes(query),
      ),
    );
  }, [search, sortedUsers, statusFilter]);

  function toggleStatus(user: User) {
    const nextStatus = user.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const approvingPending = user.status === "PENDING";
    setConfirmation({
      title: approvingPending ? "Setujui pendaftaran?" : `${nextStatus === "ACTIVE" ? "Aktifkan" : "Nonaktifkan"} user?`,
      message: approvingPending
        ? `Pastikan nama dan Talenta ID ${user.talenta_id ?? "user ini"} sesuai data resmi. Setelah disetujui, ${user.name} bisa ikut alokasi cart.`
        : nextStatus === "INACTIVE"
          ? `${user.name} akan dinonaktifkan dan dipindah ke tab Arsip / Nonaktif. Talenta ID & emailnya tetap terkunci agar tidak bisa mendaftar ulang (cocok untuk sanksi/blacklist).`
          : `${user.name} akan diaktifkan kembali dan dapat mengikuti alokasi cart.`,
      confirmLabel: approvingPending ? "Ya, setujui" : nextStatus === "ACTIVE" ? "Aktifkan" : "Nonaktifkan",
      action: () => executeToggleStatus(user, nextStatus),
    });
  }

  async function executeToggleStatus(user: User, nextStatus: "ACTIVE" | "INACTIVE") {
    setBusyId(user.id);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/admin/users/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id, status: nextStatus }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Status user gagal diubah.";
        setError(message);
        setToast({ type: "error", title: "Status user gagal diubah", message });
        return;
      }
      setToast({
        type: "success",
        title: "Status user diperbarui",
        message: `${user.name} berhasil ${nextStatus === "ACTIVE" ? "diaktifkan" : "dipindah ke Arsip/Nonaktif"}.`,
      });
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "Status user gagal diubah", message });
    } finally {
      setBusyId(null);
    }
  }

  function revokeAccess(user: User) {
    setConfirmation({
      title: `Cabut akses ${user.name}?`,
      message:
        "Akses login akan dicabut dan akun dipindah ke tab Arsip/Nonaktif. Talenta ID tetap tersimpan di arsip (mencegah daftar ulang dengan Talenta ID yang sama).",
      confirmLabel: "Cabut akses",
      danger: true,
      action: () => executeDeleteUser(user, "REVOKE"),
    });
  }

  function permanentlyDeleteUser(user: User) {
    const isPending = user.status === "PENDING";
    setConfirmation({
      title: isPending ? `Tolak pendaftaran ${user.name}?` : `Hapus permanen ${user.name}?`,
      message: isPending
        ? `Pendaftaran ${user.name} (${user.talenta_id ?? "tanpa Talenta ID"}) akan ditolak dan akunnya langsung dihapus permanen dari sistem.`
        : `Akun ${user.name} beserta riwayat alokasi lamanya akan dihapus permanen dari database & login (tidak bisa dibatalkan). Gunakan ini untuk Mitra yang sudah resign permanen; untuk sanksi/blacklist cukup biarkan di Arsip/Nonaktif.`,
      confirmLabel: isPending ? "Tolak & hapus" : "Hapus permanen",
      danger: true,
      action: () => executeDeleteUser(user, "PERMANENT"),
    });
  }

  async function executeDeleteUser(user: User, mode: "REVOKE" | "PERMANENT") {
    setBusyId(user.id);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/admin/users/delete", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id, mode }),
      });
      const result = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) {
        const message = result.error ?? "Gagal memproses penghapusan akun.";
        setError(message);
        setToast({ type: "error", title: "Aksi gagal", message });
        return;
      }
      const message = result.message ?? "Akun berhasil diproses.";
      setSuccess(message);
      setToast({
        type: "success",
        title:
          mode === "PERMANENT"
            ? user.status === "PENDING"
              ? "Pendaftaran ditolak"
              : "Akun dihapus permanen"
            : "Akses dicabut",
        message,
      });
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "Aksi gagal", message });
    } finally {
      setBusyId(null);
    }
  }

  function changeRole(user: User, role: "REGULAR" | "DAILY" | "ADMIN") {
    const roleLabel = role === "ADMIN" ? "Admin" : role;
    setConfirmation({
      title: "Ubah role user?",
      message: `${user.name} akan diubah menjadi role ${roleLabel}.`,
      action: () => executeChangeRole(user, role),
    });
  }

  async function executeChangeRole(user: User, role: "REGULAR" | "DAILY" | "ADMIN") {
    const roleLabel = role === "ADMIN" ? "Admin" : role;
    setBusyId(user.id);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/admin/users/role", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id, role }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Role user gagal diubah.";
        setError(message);
        setToast({ type: "error", title: "Role user gagal diubah", message });
        return;
      }
      const message = `Role ${user.name} berhasil diubah menjadi ${roleLabel}.`;
      setSuccess(message);
      setToast({ type: "success", title: "Role user diperbarui", message });
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "Role user gagal diubah", message });
    } finally {
      setBusyId(null);
    }
  }

  function downloadCsv() {
    const csv = [
      ["Email", "Nama", "Talenta ID", "Role", "Status"],
      ...users.map((user) => [user.email ?? user.employee_id ?? "", user.name, user.talenta_id ?? "", user.role, user.status]),
    ]
      .map((line) => line.map((value) => `"${value.replaceAll('"', '""')}"`).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `jago-users-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      {toast ? <Toast {...toast} onClose={closeToast} /> : null}
      <div className="mitra-filter-pills" role="group" aria-label="Filter status pengguna" style={{ marginBottom: 12 }}>
        <button
          type="button"
          className="mitra-filter-pill"
          aria-pressed={statusFilter === "active"}
          onClick={() => setStatusFilter("active")}
        >
          Aktif & Menunggu ({counts.active})
        </button>
        <button
          type="button"
          className="mitra-filter-pill"
          aria-pressed={statusFilter === "archived"}
          onClick={() => setStatusFilter("archived")}
        >
          Arsip / Nonaktif ({counts.archived})
        </button>
        <button
          type="button"
          className="mitra-filter-pill"
          aria-pressed={statusFilter === "all"}
          onClick={() => setStatusFilter("all")}
        >
          Semua ({counts.all})
        </button>
      </div>

      <div className="user-list-toolbar">
        <input
          className="admin-search-input"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Cari nama, email, atau Talenta ID"
        />
        <span className="muted">
          {visibleUsers.length} dari {users.length} user
        </span>
        <button className="history-export" onClick={downloadCsv} type="button">
          Export CSV
        </button>
      </div>
      {error ? <p className="form-error allocation-error">{error}</p> : null}
      {success ? <p className="form-success allocation-error">{success}</p> : null}
      <div className="user-list">
        {visibleUsers.map((user) => (
          <div
            className={`user-row ${user.status === "INACTIVE" ? "user-row-inactive" : ""} ${user.status === "PENDING" ? "user-row-pending" : ""}`}
            key={user.id}
          >
            <div className="avatar">{user.name.slice(0, 1)}</div>
            <div className="user-info">
              <strong>{user.name}</strong>
              <span>
                {user.email ?? user.employee_id ?? "Tanpa email"} •{" "}
                {user.talenta_id ? `Talenta ${user.talenta_id}` : "Talenta ID belum dipetakan"} •{" "}
                {user.status === "PENDING" ? "MENUNGGU VERIFIKASI" : user.status === "INACTIVE" ? "ARSIP / NONAKTIF" : "AKTIF"}
              </span>
            </div>
            <select
              className={`role user-role-select role-${user.role.toLowerCase()}`}
              value={user.role}
              disabled={busyId !== null || user.id === currentUserId}
              onChange={(event) => void changeRole(user, event.target.value as "REGULAR" | "DAILY" | "ADMIN")}
              aria-label={`Role ${user.name}`}
            >
              <option value="REGULAR">REGULAR</option>
              <option value="DAILY">DAILY</option>
              {canManageAdminRole || user.role === "ADMIN" ? <option value="ADMIN">ADMIN</option> : null}
            </select>
            {user.id !== currentUserId ? (
              <div className="user-row-actions">
                {user.role !== "ADMIN" ? (
                  user.status === "PENDING" ? (
                    <>
                      <button
                        className="user-status-button"
                        disabled={busyId !== null}
                        onClick={() => void toggleStatus(user)}
                        type="button"
                      >
                        Setujui
                      </button>
                      <button
                        className="user-delete-button"
                        disabled={busyId !== null}
                        onClick={() => void permanentlyDeleteUser(user)}
                        type="button"
                      >
                        Tolak
                      </button>
                    </>
                  ) : user.status === "INACTIVE" ? (
                    <>
                      <button
                        className="user-status-button"
                        disabled={busyId !== null}
                        onClick={() => void toggleStatus(user)}
                        type="button"
                      >
                        Aktifkan lagi
                      </button>
                      <button
                        className="user-delete-button"
                        disabled={busyId !== null}
                        onClick={() => void permanentlyDeleteUser(user)}
                        type="button"
                      >
                        Hapus permanen
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        className="user-status-button"
                        disabled={busyId !== null}
                        onClick={() => void toggleStatus(user)}
                        type="button"
                      >
                        Nonaktifkan
                      </button>
                      <button
                        className="user-delete-button"
                        disabled={busyId !== null}
                        onClick={() => void revokeAccess(user)}
                        type="button"
                      >
                        Cabut akses
                      </button>
                    </>
                  )
                ) : null}
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {!visibleUsers.length ? (
        <p className="muted history-empty">
          {statusFilter === "archived"
            ? "Belum ada akun di Arsip / Nonaktif."
            : "User tidak ditemukan."}
        </p>
      ) : null}
      <ConfirmDialog
        open={confirmation !== null}
        title={confirmation?.title ?? "Konfirmasi"}
        message={confirmation?.message ?? "Lanjutkan aksi ini?"}
        confirmLabel={confirmation?.confirmLabel}
        danger={confirmation?.danger}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => {
          const action = confirmation?.action;
          setConfirmation(null);
          if (action) void action();
        }}
      />
    </>
  );
}
