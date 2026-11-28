"use client";

import { FormEvent, useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { PasswordInput } from "@/app/components/password-input";
import { Toast } from "@/app/components/toast";

export function AdminUserForm({ canManageAdminRole }: { canManageAdminRole: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [talentaId, setTalentaId] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<"REGULAR" | "DAILY" | "ADMIN">("REGULAR");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; title: string; message: string } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    setLoading(true);

    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, talentaId, name, role, password }),
      });
      const result = await response.json() as { error?: string; user?: { name: string } };

      if (!response.ok) {
        const message = result.error ?? "User gagal dibuat.";
        setError(message);
        setToast({ type: "error", title: "User gagal dibuat", message });
        return;
      }

      setEmail("");
      setTalentaId("");
      setName("");
      setRole("REGULAR");
      setPassword("");
      const message = `${result.user?.name ?? "User"} berhasil ditambahkan.`;
      setSuccess(message);
      setToast({ type: "success", title: "User berhasil ditambahkan", message });
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "User gagal dibuat", message });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="admin-user-box">
      {toast ? <Toast {...toast} onClose={closeToast} /> : null}
      <div className="admin-section-heading">
        <div>
          <p className="eyebrow">ADMIN ACTION</p>
          <h3>Tambah user</h3>
        </div>
        <span className="badge">1 langkah</span>
      </div>
      <form className="admin-user-form" onSubmit={handleSubmit}>
        <label>
          Email user
          <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" placeholder="nama@email.com" required />
        </label>
        <label>
          Talenta ID
          <input value={talentaId} onChange={(event) => setTalentaId(event.target.value)} placeholder="Contoh: TAL-001" required />
        </label>
        <label>
          Nama
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nama lengkap" required />
        </label>
        <label>
          Role
          <select value={role} onChange={(event) => setRole(event.target.value as typeof role)}>
            <option value="REGULAR">REGULAR</option>
            <option value="DAILY">DAILY</option>
            {canManageAdminRole ? <option value="ADMIN">ADMIN</option> : null}
          </select>
        </label>
        <label>
          Password awal
          <PasswordInput value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} placeholder="Minimal 8 karakter" required />
        </label>
        {error ? <p className="form-error">{error}</p> : null}
        {success ? <p className="form-success">{success}</p> : null}
        <button type="submit" disabled={loading}>{loading ? "Membuat user..." : "Tambah user"}</button>
      </form>
    </div>
  );
}
