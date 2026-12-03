"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { BrandMark } from "@/app/components/brand-mark";

export function OnboardingForm({ name, email, initialTalentaId = "" }: { name: string; email: string; initialTalentaId?: string }) {
  const router = useRouter();
  const [role, setRole] = useState<"REGULAR" | "DAILY">("REGULAR");
  const [talentaId, setTalentaId] = useState(initialTalentaId);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      const response = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, talentaId }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "Profile gagal disimpan.");
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setError("Koneksi bermasalah. Coba ulangi.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <div className="auth-brand">
          <BrandMark light />
          <div className="auth-brand-meta">
            <strong>Jago Cart · Verifikasi Email Berhasil</strong>
            <span>Depot Bekasi Selatan</span>
          </div>
        </div>
        <h1>Lengkapi pendaftaran</h1>
        <p className="muted"><strong>{name}</strong><br />{email}</p>
        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            Talenta ID
            <input
              value={talentaId}
              onChange={(event) => setTalentaId(event.target.value.toUpperCase())}
              placeholder="Contoh: JB-005-2025 atau JKMG-008-2025"
              autoComplete="off"
              maxLength={100}
              required
            />
          </label>
          <label>
            Pilih role
            <select value={role} onChange={(event) => setRole(event.target.value as typeof role)}>
              <option value="REGULAR">REGULAR</option>
              <option value="DAILY">DAILY</option>
            </select>
          </label>
          <p className="auth-note">Talenta ID dari formulir daftar sudah terisi. Admin akan mencocokkan nama dan ID sebelum akun diaktifkan.</p>
          {error ? <p className="form-error">{error}</p> : null}
          <button type="submit" disabled={loading || !talentaId.trim()}>{loading ? "Mengirim pendaftaran..." : "Kirim untuk verifikasi"}</button>
        </form>
      </section>
    </main>
  );
}
