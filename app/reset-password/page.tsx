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
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    void supabase.auth.getSession().then(({ data }) => {
      if (!cancelled) {
        setReady(Boolean(data.session));
        if (!data.session) setError("Link reset tidak valid atau sudah kedaluwarsa.");
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!cancelled) {
        setReady(Boolean(session));
        if (session) setError("");
      }
    });

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, []);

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
        <p className="muted">Gunakan minimal 8 karakter.</p>
        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            Password baru
            <PasswordInput value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} autoComplete="new-password" required disabled={!ready || loading} />
          </label>
          <label>
            Konfirmasi password
            <PasswordInput value={confirmation} onChange={(event) => setConfirmation(event.target.value)} minLength={8} autoComplete="new-password" required disabled={!ready || loading} />
          </label>
          {error ? <p className="form-error">{error}</p> : null}
          <button type="submit" disabled={!ready || loading}>{loading ? "Menyimpan..." : "Simpan password baru"}</button>
        </form>
        <p className="auth-switch"><Link href="/login">Kembali ke login</Link></p>
      </section>
    </main>
  );
}
