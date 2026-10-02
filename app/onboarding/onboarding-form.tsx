"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

export function OnboardingForm({ name, email }: { name: string; email: string }) {
  const router = useRouter();
  const [role, setRole] = useState<"REGULAR" | "DAILY">("REGULAR");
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
        body: JSON.stringify({ role }),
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
        <p className="eyebrow">AKUN BERHASIL DIVERIFIKASI</p>
        <h1>Lengkapi akun</h1>
        <p className="muted"><strong>{name}</strong><br />{email}</p>
        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            Pilih role
            <select value={role} onChange={(event) => setRole(event.target.value as typeof role)}>
              <option value="REGULAR">REGULAR</option>
              <option value="DAILY">DAILY</option>
            </select>
          </label>
          {error ? <p className="form-error">{error}</p> : null}
          <button type="submit" disabled={loading}>{loading ? "Menyimpan..." : "Lanjut ke pilih cart"}</button>
        </form>
      </section>
    </main>
  );
}
