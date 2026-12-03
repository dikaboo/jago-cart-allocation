"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/app/components/confirm-dialog";
import { Toast } from "@/app/components/toast";
import { AdminUserForm } from "@/app/components/admin-user-form";
import { AdminTalentaMapping } from "@/app/components/admin-talenta-mapping";
import type { UserRow } from "@/app/lib/allocation";
import styles from "./admin-preview.module.css";

export type UserTabKey = "pending" | "all" | "talenta";

type Props = {
  users: UserRow[];
  currentUserId: string;
  canManageAdminRole: boolean;
  initialTab?: UserTabKey;
};

export function AdminUsersWorkspace({
  users,
  currentUserId,
  canManageAdminRole,
  initialTab,
}: Props) {
  const router = useRouter();
  const pendingCount = useMemo(() => users.filter((u) => u.status === "PENDING").length, [users]);
  const [tab, setTab] = useState<UserTabKey>(() => initialTab ?? (pendingCount > 0 ? "pending" : "all"));
  const [search, setSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [addDrawerOpen, setAddDrawerOpen] = useState(false);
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
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());

  const closeToast = useCallback(() => setToast(null), []);

  const sortedUsers = useMemo(
    () =>
      [...users].sort((a, b) => {
        const pDiff = Number(b.status === "PENDING") - Number(a.status === "PENDING");
        return pDiff || a.name.localeCompare(b.name, "id-ID", { sensitivity: "base" });
      }),
    [users],
  );

  const visibleUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortedUsers
      .filter((u) => (tab === "pending" ? u.status === "PENDING" : true))
      .filter(
        (u) =>
          !q ||
          [u.name, u.email ?? "", u.talenta_id ?? "", u.employee_id ?? ""].some((val) =>
            val.toLowerCase().includes(q),
          ),
      );
  }, [search, sortedUsers, tab]);

  const selectedUser = useMemo(
    () => (selectedUserId ? users.find((u) => u.id === selectedUserId) ?? null : null),
    [selectedUserId, users],
  );

  const closeDetailDrawer = useCallback(() => {
    const prevId = selectedUserId;
    setSelectedUserId(null);
    setDrawerError("");
    if (prevId) {
      window.requestAnimationFrame(() => rowRefs.current.get(prevId)?.focus());
    }
  }, [selectedUserId]);

  useEffect(() => {
    if (!selectedUserId && !addDrawerOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !confirmState) {
        if (addDrawerOpen) setAddDrawerOpen(false);
        else closeDetailDrawer();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [addDrawerOpen, closeDetailDrawer, confirmState, selectedUserId]);

  function downloadCsv() {
    const csv = [
      ["Email", "Nama", "Talenta ID", "Peran", "Status"],
      ...users.map((u) => [u.email ?? u.employee_id ?? "", u.name, u.talenta_id ?? "", u.role, u.status]),
    ]
      .map((line) => line.map((val) => `"${val.replaceAll('"', '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `jago-users-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function executeToggleStatus(user: UserRow, nextStatus: "ACTIVE" | "INACTIVE") {
    setBusy(true);
    setDrawerError("");
    try {
      const response = await fetch("/api/admin/users/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id, status: nextStatus }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Status pengguna gagal diperbarui.";
        setDrawerError(message);
        setToast({ type: "error", title: "Gagal memperbarui status", message });
        return;
      }
      setToast({
        type: "success",
        title: user.status === "PENDING" ? "Pengguna disetujui" : "Status diperbarui",
        message: `${user.name} kini berstatus ${nextStatus === "ACTIVE" ? "Aktif" : "Nonaktif"}.`,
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

  async function executeChangeRole(user: UserRow, role: UserRow["role"]) {
    setBusy(true);
    setDrawerError("");
    try {
      const response = await fetch("/api/admin/users/role", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id, role }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Peran pengguna gagal diubah.";
        setDrawerError(message);
        setToast({ type: "error", title: "Gagal mengubah peran", message });
        return;
      }
      setToast({
        type: "success",
        title: "Peran diperbarui",
        message: `${user.name} kini memiliki peran ${role}.`,
      });
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setDrawerError(message);
      setToast({ type: "error", title: "Gagal mengubah peran", message });
    } finally {
      setBusy(false);
    }
  }

  async function executeDeleteUser(user: UserRow) {
    setBusy(true);
    setDrawerError("");
    try {
      const response = await fetch("/api/admin/users/delete", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id }),
      });
      const result = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) {
        const message = result.error ?? "Akses login gagal dicabut.";
        setDrawerError(message);
        setToast({ type: "error", title: "Gagal mencabut akses", message });
        return;
      }
      setToast({
        type: "success",
        title: "Akses login dicabut",
        message: result.message ?? `Akses login ${user.name} berhasil dicabut.`,
      });
      closeDetailDrawer();
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setDrawerError(message);
      setToast({ type: "error", title: "Gagal mencabut akses", message });
    } finally {
      setBusy(false);
    }
  }

  function statusBadge(status: UserRow["status"]) {
    if (status === "PENDING") {
      return <span className={`${styles.statusPill} ${styles.statusWait}`}>Menunggu verifikasi</span>;
    }
    if (status === "INACTIVE") {
      return <span className={`${styles.statusPill} ${styles.statusDone}`}>Nonaktif</span>;
    }
    return <span className={`${styles.statusPill} ${styles.statusAvail}`}>Aktif</span>;
  }

  return (
    <>
      {toast ? <Toast {...toast} onClose={closeToast} /> : null}

      <div className={styles.workspaceCard}>
        <div className={styles.toolbar}>
          <div className={styles.filterTabs} role="tablist" aria-label="Kategori pengguna">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "pending"}
              className={`${styles.filterTab} ${tab === "pending" ? styles.filterTabActive : ""}`}
              onClick={() => setTab("pending")}
            >
              <span>Menunggu verifikasi</span>
              <span className={styles.filterCount}>{pendingCount}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "all"}
              className={`${styles.filterTab} ${tab === "all" ? styles.filterTabActive : ""}`}
              onClick={() => setTab("all")}
            >
              <span>Semua pengguna</span>
              <span className={styles.filterCount}>{users.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "talenta"}
              className={`${styles.filterTab} ${tab === "talenta" ? styles.filterTabActive : ""}`}
              onClick={() => setTab("talenta")}
            >
              <span>Mapping Talenta ID</span>
            </button>
          </div>

          <div className={styles.toolbarRight}>
            {tab !== "talenta" ? (
              <div className={styles.searchWrap}>
                <input
                  aria-label="Cari nama atau Talenta ID"
                  className={styles.searchInput}
                  placeholder="Cari nama, email, atau Talenta ID..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            ) : null}
            <button type="button" className="btn-secondary" onClick={downloadCsv} disabled={!users.length}>
              Ekspor CSV
            </button>
            <button type="button" className="btn-primary" onClick={() => setAddDrawerOpen(true)}>
              + Tambah pengguna
            </button>
          </div>
        </div>

        {tab === "talenta" ? (
          <div style={{ padding: 20 }}>
            <AdminTalentaMapping users={users} />
          </div>
        ) : visibleUsers.length === 0 ? (
          <div className={styles.emptyState}>
            {tab === "pending" && !search ? (
              <p>✓ Semua pendaftaran pengguna baru sudah diverifikasi.</p>
            ) : (
              <>
                <p>
                  Tidak ada pengguna yang cocok dengan kata kunci <strong>&ldquo;{search}&rdquo;</strong>.
                </p>
                <button type="button" className="btn-secondary" onClick={() => setSearch("")}>
                  Hapus filter
                </button>
              </>
            )}
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.dataTable}>
              <thead>
                <tr>
                  <th>Pengguna</th>
                  <th>Talenta ID</th>
                  <th>Peran</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {visibleUsers.map((u) => {
                  const initial = u.name.trim().charAt(0).toUpperCase() || "J";
                  const selected = selectedUserId === u.id;
                  return (
                    <tr
                      key={u.id}
                      ref={(node) => {
                        if (node) rowRefs.current.set(u.id, node);
                        else rowRefs.current.delete(u.id);
                      }}
                      tabIndex={0}
                      className={`${styles.dataRow} ${selected ? styles.dataRowSelected : ""}`}
                      onClick={() => {
                        setSelectedUserId(u.id);
                        setDrawerError("");
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedUserId(u.id);
                          setDrawerError("");
                        }
                      }}
                    >
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <span className="avatar" style={{ width: 30, height: 30, fontSize: 12 }}>
                            {initial}
                          </span>
                          <div>
                            <strong style={{ display: "block", fontWeight: 600 }}>{u.name}</strong>
                            <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                              {u.email ?? u.employee_id ?? "—"}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td>
                        {u.talenta_id ? (
                          <span className={styles.monoCode}>{u.talenta_id}</span>
                        ) : (
                          <span style={{ color: "var(--text-muted)", fontSize: 12.5 }}>Belum dipetakan</span>
                        )}
                      </td>
                      <td>
                        <span className={`role role-${u.role.toLowerCase()}`}>{u.role}</span>
                      </td>
                      <td>{statusBadge(u.status)}</td>
                      <td className={styles.rowActionHint}>
                        {u.status === "PENDING" ? "Verifikasi ›" : "Detail ›"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* User Detail & Verification Drawer */}
      {selectedUser ? (
        <div className={styles.drawerBackdrop} role="presentation" onMouseDown={closeDetailDrawer}>
          <aside
            className={styles.drawerPanel}
            role="dialog"
            aria-modal="true"
            aria-labelledby="user-drawer-title"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <header className={styles.drawerHeader}>
              <div className={styles.drawerTitleGroup}>
                <h2 id="user-drawer-title" className={styles.drawerTitle}>
                  {selectedUser.name}
                </h2>
                {statusBadge(selectedUser.status)}
              </div>
              <button
                type="button"
                className={styles.drawerClose}
                onClick={closeDetailDrawer}
                aria-label="Tutup detail pengguna"
              >
                ×
              </button>
            </header>

            <div className={styles.drawerBody}>
              {drawerError ? <p className="form-error">{drawerError}</p> : null}

              <section className={`${styles.drawerSection} ${styles.drawerSectionWhite}`}>
                <h3 className={styles.drawerSectionTitle}>Data Pencocokan Identitas</h3>
                <dl className={styles.kvList}>
                  <div className={styles.kvRow}>
                    <dt>Nama lengkap</dt>
                    <dd>{selectedUser.name}</dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Talenta ID</dt>
                    <dd className={styles.monoCode}>{selectedUser.talenta_id ?? "Belum diisi"}</dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Email / ID</dt>
                    <dd>{selectedUser.email ?? selectedUser.employee_id ?? "—"}</dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Peran saat ini</dt>
                    <dd>
                      <span className={`role role-${selectedUser.role.toLowerCase()}`}>{selectedUser.role}</span>
                    </dd>
                  </div>
                </dl>
              </section>

              {selectedUser.status === "PENDING" ? (
                <section className={styles.drawerSection}>
                  <h3 className={styles.drawerSectionTitle}>Verifikasi Pendaftaran</h3>
                  <div className={styles.impactAlert}>
                    Cocokkan <strong>Nama</strong> dan <strong>Talenta ID ({selectedUser.talenta_id ?? "—"})</strong>{" "}
                    dengan data resmi Talenta sebelum menyetujui akun.
                  </div>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={busy}
                    onClick={() =>
                      setConfirmState({
                        title: `Setujui pengguna ${selectedUser.name}?`,
                        confirmLabel: "Setujui pengguna",
                        message: `Pastikan Talenta ID ${selectedUser.talenta_id ?? "pengguna ini"} sudah sesuai. Setelah disetujui, ${selectedUser.name} dapat langsung mengikuti alokasi cart.`,
                        onConfirm: () => executeToggleStatus(selectedUser, "ACTIVE"),
                      })
                    }
                  >
                    {busy ? "Memproses..." : "Setujui pengguna"}
                  </button>
                </section>
              ) : null}

              {/* Role Management */}
              {!(selectedUser.role === "ADMIN" && !canManageAdminRole) && selectedUser.id !== currentUserId ? (
                <section className={styles.drawerSection}>
                  <h3 className={styles.drawerSectionTitle}>Peran & Akses</h3>
                  <label className={styles.fieldLabel}>
                    Ubah peran alokasi
                    <select
                      className={styles.fieldControl}
                      value={selectedUser.role}
                      disabled={busy}
                      onChange={(e) => {
                        const nextRole = e.target.value as UserRow["role"];
                        if (nextRole === selectedUser.role) return;
                        setConfirmState({
                          title: `Ubah peran ${selectedUser.name}?`,
                          confirmLabel: "Simpan peran",
                          message: `${selectedUser.name} akan diubah dari ${selectedUser.role} menjadi ${nextRole}.`,
                          onConfirm: () => executeChangeRole(selectedUser, nextRole),
                        });
                      }}
                    >
                      <option value="REGULAR">REGULAR</option>
                      <option value="DAILY">DAILY</option>
                      {canManageAdminRole ? <option value="ADMIN">ADMIN</option> : null}
                    </select>
                  </label>

                  {selectedUser.status !== "PENDING" ? (
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busy}
                      onClick={() => {
                        const nextStatus = selectedUser.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
                        setConfirmState({
                          title: `${nextStatus === "ACTIVE" ? "Aktifkan" : "Nonaktifkan"} ${selectedUser.name}?`,
                          confirmLabel: nextStatus === "ACTIVE" ? "Aktifkan pengguna" : "Nonaktifkan pengguna",
                          message: `${selectedUser.name} akan ${nextStatus === "ACTIVE" ? "diaktifkan kembali untuk alokasi" : "dinonaktifkan sementara"}.`,
                          onConfirm: () => executeToggleStatus(selectedUser, nextStatus),
                        });
                      }}
                    >
                      {selectedUser.status === "ACTIVE" ? "Nonaktifkan sementara" : "Aktifkan kembali"}
                    </button>
                  ) : null}

                  <button
                    type="button"
                    className="btn-danger"
                    disabled={busy}
                    onClick={() =>
                      setConfirmState({
                        title: `Cabut akses login ${selectedUser.name}?`,
                        confirmLabel: "Cabut akses",
                        danger: true,
                        message:
                          "Akses login akan dicabut, namun profil dan riwayat alokasi tetap disimpan agar audit tetap utuh.",
                        onConfirm: () => executeDeleteUser(selectedUser),
                      })
                    }
                  >
                    Cabut akses login
                  </button>
                </section>
              ) : (
                <p className="muted" style={{ margin: 0 }}>
                  {selectedUser.id === currentUserId
                    ? "Ini adalah akun yang sedang kamu gunakan saat ini."
                    : "Pengelolaan peran akun Admin dibatasi sesuai izin email."}
                </p>
              )}
            </div>
          </aside>
        </div>
      ) : null}

      {/* Add User Slide-over Drawer */}
      {addDrawerOpen ? (
        <div className={styles.drawerBackdrop} role="presentation" onMouseDown={() => setAddDrawerOpen(false)}>
          <aside
            className={styles.drawerPanel}
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-user-drawer-title"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <header className={styles.drawerHeader}>
              <h2 id="add-user-drawer-title" className={styles.drawerTitle}>
                Tambah pengguna baru
              </h2>
              <button
                type="button"
                className={styles.drawerClose}
                onClick={() => setAddDrawerOpen(false)}
                aria-label="Tutup formulir tambah pengguna"
              >
                ×
              </button>
            </header>
            <div className={styles.drawerBody}>
              <AdminUserForm canManageAdminRole={canManageAdminRole} />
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
