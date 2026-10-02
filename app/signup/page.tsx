"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { PasswordInput } from "@/app/components/password-input";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    setLoading(true);

    const supabase = createClient();
    const { data, error: signupError } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        data: { full_name: name.trim() },
        emailRedirectTo: `${window.location.origin}/confirm-signup`,
      },
    });

    if (signupError) {
      setError(signupError.message);
      setLoading(false);
      return;
    }

    if (data.session) {
      router.push("/onboarding");
      router.refresh();
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    window.sessionStorage.setItem("signup_email", normalizedEmail);
    router.push(`/confirm-signup?email=${encodeURIComponent(normalizedEmail)}`);
  }

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <p className="eyebrow">JAGO CART ALLOCATION</p>
        <h1>Daftar akun</h1>

        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            Nama lengkap
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nama kamu" autoComplete="name" required />
          </label>
          <label>
            Email aktif
            <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" placeholder="nama@email.com" autoComplete="email" required />
          </label>
          <label>
            Password
            <PasswordInput value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} placeholder="Minimal 8 karakter" autoComplete="new-password" required />
          </label>
          {error ? <p className="form-error">{error}</p> : null}
          {success ? <p className="form-success">{success}</p> : null}
          <button type="submit" disabled={loading}>{loading ? "Membuat akun..." : "Daftar"}</button>
        </form>

        <p className="auth-switch">Sudah punya akun? <Link href="/login">Login di sini</Link></p>
      </section>
    </main>
  );
}
