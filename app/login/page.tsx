"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { employeeIdToAuthEmail } from "@/lib/auth";
import { PasswordInput } from "@/app/components/password-input";
import { BrandMark } from "@/app/components/brand-mark";

export default function LoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [maintenanceNotice, setMaintenanceNotice] = useState(false);
  const [resetNotice, setResetNotice] = useState(false);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setMaintenanceNotice(new URLSearchParams(window.location.search).get("maintenance") === "1");
      setResetNotice(new URLSearchParams(window.location.search).get("reset") === "1");
    }, 0);
    return () => window.clearTimeout(timeout);
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    const supabase = createClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      // Keep legacy Employee ID login working for the existing dummy/Admin users.
      email: identifier.includes("@") ? identifier.trim().toLowerCase() : employeeIdToAuthEmail(identifier),
      password,
    });

    if (signInError) {
      setError("Employee ID atau password belum benar.");
      setLoading(false);
      return;
    }

    router.push("/");
    router.refresh();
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
        <h1>Masuk ke akun</h1>
        <p className="muted">Gunakan email terdaftar atau Employee ID untuk memilih dan memantau alokasi cart.</p>
        {maintenanceNotice ? <p className="maintenance-notice" role="status">Website sedang maintenance. Mohon bersabar yaa :)</p> : null}
        {resetNotice ? <p className="maintenance-notice" role="status">Password berhasil diubah. Silakan login kembali.</p> : null}

        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            Email atau Employee ID
            <input
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              placeholder="nama@email.com"
              autoComplete="username"
              required
            />
          </label>
          <label>
            Password
            <PasswordInput
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          {error ? <p className="form-error">{error}</p> : null}
          <button type="submit" disabled={loading}>
            {loading ? "Memproses..." : "Login"}
          </button>
        </form>

        <Link className="auth-link-button" href="/forgot-password">Lupa password?</Link>
        <p className="auth-switch">Jagoan baru? <Link href="/signup">Daftar di sini</Link></p>
      </section>
    </main>
  );
}
