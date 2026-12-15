"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { PasswordInput } from "@/app/components/password-input";
import { BrandMark } from "@/app/components/brand-mark";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [tokenHash, setTokenHash] = useState<string | null>(null);
  const [hasSession, setHasSession] = useState(false);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    const params = new URLSearchParams(window.location.search);
    const urlTokenHash = params.get("token_hash")?.trim() || null;
    const urlType = params.get("type")?.trim() || null;
    const reason = params.get("reason")?.trim() || null;

    void supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      const active = Boolean(data.session);
      setHasSession(active);

      // Keep recovery token_hash unconsumed until the user submits the form
      // (immune to email link scanners and Gmail in-app browser PKCE loss).
      if (urlTokenHash && (!urlType || urlType === "recovery")) {
        setTokenHash(urlTokenHash);
        setChecking(false);
        return;
      }

      setChecking(false);
      if (!active) {
        setError(
          reason === "browser_mismatch"
            ? "Link reset dibuka di browser berbeda atau sudah dipakai/kedaluwarsa. Minta link baru lalu buka di browser yang sama."
            : "Link reset tidak valid atau sudah kedaluwarsa. Silakan minta link reset baru.",
        );
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (cancelled) return;
      const active = Boolean(session);
      setHasSession(active);
      setChecking(false);
      if (active) setError("");
    });

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, []);

  const ready = Boolean(tokenHash || hasSession);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    if (password.length < 8) {
      setError("Password minimal 8 karakter.");
      setLoading(false);
      return;
    }
    if (password !== confirmation) {
      setError("Konfirmasi password belum sama.");
      setLoading(false);
      return;
    }

    const supabase = createClient();

    // Exchange recovery token_hash only on real human form submission
    if (tokenHash && !hasSession) {
      const { error: otpError } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: "recovery",
      });
      if (otpError) {
        setError("Link reset sudah kedaluwarsa atau pernah digunakan. Minta link reset baru lalu coba lagi.");
        setTokenHash(null);
        setLoading(false);
        return;
      }
      setHasSession(true);
    }

    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) {
      setError("Password gagal diubah. Minta link reset baru lalu coba lagi.");
      setLoading(false);
      return;
    }

    await supabase.auth.signOut();
    router.replace("/login?reset=1");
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
        <h1>Buat password baru</h1>
        <p className="muted">Gunakan minimal 8 karakter yang mudah kamu ingat.</p>
        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            Password baru
            <PasswordInput
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              autoComplete="new-password"
              required
              disabled={!ready || loading}
            />
          </label>
          <label>
            Konfirmasi password
            <PasswordInput
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              minLength={8}
              autoComplete="new-password"
              required
              disabled={!ready || loading}
            />
          </label>
          {error ? <p className="form-error">{error}</p> : null}
          <button type="submit" disabled={checking || !ready || loading}>
            {checking ? "Memeriksa link..." : loading ? "Menyimpan..." : "Simpan password baru"}
          </button>
        </form>
        <p className="auth-switch">
          {!ready && !checking ? (
            <Link href="/forgot-password">Minta link reset baru</Link>
          ) : (
            <Link href="/login">Kembali ke login</Link>
          )}
        </p>
      </section>
    </main>
  );
}
