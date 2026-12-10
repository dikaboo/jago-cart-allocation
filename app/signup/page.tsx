"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { PasswordInput } from "@/app/components/password-input";
import { BrandMark } from "@/app/components/brand-mark";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [talentaId, setTalentaId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedTalentaId = talentaId.trim().toUpperCase();
    const supabase = createClient();
    const { data, error: signupError } = await supabase.auth.signUp({
      email: normalizedEmail,
      password,
      options: {
        data: { full_name: name.trim(), talenta_id: normalizedTalentaId },
        emailRedirectTo: `${window.location.origin}/confirm-signup`,
      },
    });

    if (signupError) {
      setError("Pendaftaran gagal atau email tersebut sudah terdaftar. Periksa data lalu coba lagi.");
      setLoading(false);
      return;
    }

    if (data.session) {
      router.push("/onboarding");
      router.refresh();
      return;
    }

    window.sessionStorage.setItem("signup_email", normalizedEmail);
    router.push(`/confirm-signup?email=${encodeURIComponent(normalizedEmail)}`);
  }

  const previewName = name.trim() ? name.trim() : "Nama Calon Mitra";
  const previewTalenta = talentaId.trim() ? talentaId.trim().toUpperCase() : "TALENTA-ID";

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <div className="auth-brand">
          <BrandMark light />
          <div className="auth-brand-meta">
            <strong>Jago Cart</strong>
            <span>Depot Bekasi Selatan</span>
          </div>
        </div>
        <h1>Daftar akun mitra</h1>
        <p className="muted">
          Akun baru memerlukan verifikasi email dan pencocokan Talenta ID oleh Admin sebelum aktif memilih cart.
        </p>

        {/* Live Jagoan Pass Preview Strip */}
        <div className="signup-id-preview" aria-live="off">
          <div className="signup-id-preview-meta">
            <small>Pratinjau Kartu Mitra</small>
            <strong>{previewName}</strong>
          </div>
          <span className="signup-id-preview-code">{previewTalenta}</span>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            Nama lengkap
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Nama sesuai Talenta"
              autoComplete="name"
              required
              maxLength={120}
            />
          </label>
          <label>
            Email aktif
            <input
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              type="email"
              placeholder="nama@email.com"
              autoComplete="email"
              required
            />
          </label>
          <label>
            Talenta ID
            <input
              value={talentaId}
              onChange={(event) => setTalentaId(event.target.value.toUpperCase())}
              placeholder="Contoh: JB-005-2025 atau JKMG-008-2025"
              autoComplete="off"
              maxLength={100}
              pattern="^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$"
              title="Masukkan Talenta ID dengan format yang valid."
              required
            />
          </label>
          <label>
            Password
            <PasswordInput
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              placeholder="Minimal 8 karakter"
              autoComplete="new-password"
              required
            />
          </label>
          <p className="auth-note">
            Talenta ID yang sudah terhubung tidak bisa dipakai untuk membuat akun kedua. Admin akan memverifikasi nama
            dan ID sebelum akun aktif.
          </p>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="submit" disabled={loading}>
            {loading ? "Membuat akun..." : "Daftarkan Kartu Mitra →"}
          </button>
        </form>

        <p className="auth-switch">
          Sudah punya akun? <Link href="/login">Masuk di sini</Link>
        </p>
      </section>
    </main>
  );
}
