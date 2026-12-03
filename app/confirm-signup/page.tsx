"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { BrandMark } from "@/app/components/brand-mark";

export default function ConfirmSignupPage() {
  const router = useRouter();
  const [email, setEmail] = useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("email") ?? window.sessionStorage.getItem("signup_email") ?? "";
  });
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    setLoading(true);

    const supabase = createClient();
    const { error: verifyError } = await supabase.auth.verifyOtp({
      email: email.trim().toLowerCase(),
      token: token.trim(),
      type: "email",
    });

    if (verifyError) {
      setError("Kode salah atau sudah kedaluwarsa. Coba minta kode baru.");
      setLoading(false);
      return;
    }

    window.sessionStorage.removeItem("signup_email");
    router.replace("/onboarding");
    router.refresh();
  }

  async function resendCode() {
    setError("");
    setSuccess("");
    setResending(true);
    const supabase = createClient();
    const { error: resendError } = await supabase.auth.resend({
      type: "signup",
      email: email.trim().toLowerCase(),
    });
    if (resendError) setError("Kode verifikasi belum bisa dikirim ulang. Coba lagi beberapa saat.");
    else setSuccess("Kode verifikasi baru sudah dikirim.");
    setResending(false);
  }

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <div className="auth-brand">
          <BrandMark light />
          <div className="auth-brand-meta">
            <strong>Jago Cart · Verifikasi Email</strong>
            <span>Depot Bekasi Selatan</span>
          </div>
        </div>
        <h1>Masukkan kode</h1>
        <p className="muted">Kode verifikasi sudah dikirim ke email kamu.</p>

        <form onSubmit={handleSubmit} className="auth-form">
          {email ? <p className="auth-note">Kode dikirim ke <strong>{email}</strong></p> : (
            <label>
              Email
              <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" required />
            </label>
          )}
          <label>
            Kode verifikasi
            <input value={token} onChange={(event) => setToken(event.target.value.replace(/\D/g, ""))} inputMode="numeric" autoComplete="one-time-code" placeholder="Masukkan kode dari email" minLength={6} required />
          </label>
          {error ? <p className="form-error">{error}</p> : null}
          {success ? <p className="form-success">{success}</p> : null}
          <button type="submit" disabled={loading}>{loading ? "Memverifikasi..." : "Verifikasi email"}</button>
        </form>

        <button className="auth-link-button" onClick={resendCode} type="button" disabled={resending || !email}>
          {resending ? "Mengirim..." : "Kirim ulang kode"}
        </button>
        <p className="auth-switch"><Link href="/signup">Kembali ke daftar</Link></p>
      </section>
    </main>
  );
}
