"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { BrandMark } from "@/app/components/brand-mark";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    setLoading(true);

    const supabase = createClient();
    const redirectTo = `${window.location.origin}/auth/confirm`;
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo });

    if (resetError) {
      setError("Link reset password gagal dikirim. Coba lagi nanti.");
    } else {
      setSuccess("Kalau email tersebut terdaftar, link reset password sudah dikirim.");
    }
    setLoading(false);
  }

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
        <h1>Lupa password</h1>
        <p className="muted">Masukkan email yang terhubung ke akunmu. Link reset akan dikirim ke email tersebut.</p>
        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            Email akun
            <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" placeholder="nama@email.com" autoComplete="email" required />
          </label>
          {error ? <p className="form-error">{error}</p> : null}
          {success ? <p className="form-success">{success}</p> : null}
          <button type="submit" disabled={loading}>{loading ? "Mengirim..." : "Kirim link reset"}</button>
        </form>
        <p className="auth-switch"><Link href="/login">Kembali ke login</Link></p>
      </section>
    </main>
  );
}
