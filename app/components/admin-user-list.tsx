"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/app/components/confirm-dialog";

type User = { id: string; employee_id: string | null; email: string | null; name: string; role: "REGULAR" | "DAILY" | "ADMIN"; status: "ACTIVE" | "INACTIVE" };

export function AdminUserList({ users, currentUserId }: { users: User[]; currentUserId: string }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [confirmation, setConfirmation] = useState<{ title: string; message: string; danger?: boolean; action: () => Promise<void> } | null>(null);

  function toggleStatus(user: User) {
    const nextStatus = user.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    setConfirmation({
      title: `${nextStatus === "ACTIVE" ? "Aktifkan" : "Nonaktifkan"} user?`,
      message: `${user.name} akan ${nextStatus === "ACTIVE" ? "diaktifkan kembali" : "dinonaktifkan"}.`,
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
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "Status user gagal diubah.");
        return;
      }
      router.refresh();
    } catch {
      setError("Koneksi bermasalah. Coba ulangi.");
    } finally {
      setBusyId(null);
    }
  }

  function deleteUser(user: User) {
    setConfirmation({
      title: `Hapus akun ${user.name}?`,
      message: "Jika user sudah punya riwayat allocation, akses login akan dicabut dan riwayat tetap disimpan.",
      danger: true,
      action: () => executeDeleteUser(user),
    });
  }

  async function executeDeleteUser(user: User) {
    setBusyId(user.id);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/admin/users/delete", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id }),
      });
      const result = await response.json() as { error?: string; message?: string };
      if (!response.ok) {
        setError(result.error ?? "Akun gagal dihapus.");
        return;
      }
      setSuccess(result.message ?? "Akun berhasil diproses.");
      router.refresh();
    } catch {
      setError("Koneksi bermasalah. Coba ulangi.");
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
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "Role user gagal diubah.");
        return;
      }
      setSuccess(`Role ${user.name} berhasil diubah menjadi ${roleLabel}.`);
      router.refresh();
    } catch {
      setError("Koneksi bermasalah. Coba ulangi.");
    } finally {
      setBusyId(null);
    }
  }

  function downloadCsv() {
    const csv = [["Email", "Nama", "Role", "Status"], ...users.map((user) => [user.email ?? user.employee_id ?? "", user.name, user.role, user.status])]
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
      <div className="user-list-toolbar">
        <span className="muted">Kelola status dan akses user</span>
        <button className="history-export" onClick={downloadCsv} type="button">Export CSV</button>
      </div>
      {error ? <p className="form-error allocation-error">{error}</p> : null}
      {success ? <p className="form-success allocation-error">{success}</p> : null}
      <div className="user-list">
        {users.map((user) => (
          <div className={`user-row ${user.status === "INACTIVE" ? "user-row-inactive" : ""}`} key={user.id}>
            <div className="avatar">{user.name.slice(0, 1)}</div>
            <div className="user-info"><strong>{user.name}</strong><span>{user.email ?? user.employee_id ?? "Tanpa email"} • {user.status}</span></div>
            <select
              className={`role user-role-select role-${user.role.toLowerCase()}`}
              value={user.role}
              disabled={busyId !== null || user.id === currentUserId}
              onChange={(event) => void changeRole(user, event.target.value as "REGULAR" | "DAILY" | "ADMIN")}
              aria-label={`Role ${user.name}`}
            >
              <option value="REGULAR">REGULAR</option>
              <option value="DAILY">DAILY</option>
              <option value="ADMIN">ADMIN</option>
            </select>
            {user.id !== currentUserId ? (
              <div className="user-row-actions">
                {user.role !== "ADMIN" ? <>
                  <button className="user-status-button" disabled={busyId !== null} onClick={() => void toggleStatus(user)} type="button">{user.status === "ACTIVE" ? "Nonaktifkan" : "Aktifkan"}</button>
                  <button className="user-delete-button" disabled={busyId !== null} onClick={() => void deleteUser(user)} type="button">Hapus</button>
                </> : null}
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <ConfirmDialog
        open={confirmation !== null}
        title={confirmation?.title ?? "Konfirmasi"}
        message={confirmation?.message ?? "Lanjutkan aksi ini?"}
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
