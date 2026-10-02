"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { PasswordInput } from "@/app/components/password-input";

export function AdminUserForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<"REGULAR" | "DAILY" | "ADMIN">("REGULAR");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    setLoading(true);

    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, name, role, password }),
      });
      const result = await response.json() as { error?: string; user?: { name: string } };

      if (!response.ok) {
        setError(result.error ?? "User gagal dibuat.");
        return;
      }

      setEmail("");
      setName("");
      setRole("REGULAR");
      setPassword("");
      setSuccess(`${result.user?.name ?? "User"} berhasil ditambahkan.`);
      router.refresh();
    } catch {
      setError("Koneksi bermasalah. Coba ulangi.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="admin-user-box">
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
          Nama
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nama lengkap" required />
        </label>
        <label>
          Role
          <select value={role} onChange={(event) => setRole(event.target.value as typeof role)}>
            <option value="REGULAR">REGULAR</option>
            <option value="DAILY">DAILY</option>
            <option value="ADMIN">ADMIN</option>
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
