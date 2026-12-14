"use client";

import { useEffect } from "react";
import Link from "next/link";
import { BrandMark } from "@/app/components/brand-mark";

export default function RouteError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  const errObj = error instanceof Error ? (error as Error & { digest?: string }) : null;
  const digest = errObj?.digest ?? null;

  useEffect(() => {
    const message = errObj?.message ?? String(error);
    console.error("Route error boundary caught:", error);

    void fetch("/api/client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "app/error.tsx",
        message,
        digest: digest ?? undefined,
        path: typeof window !== "undefined" ? window.location.pathname : "/",
      }),
    }).catch(() => {});
  }, [digest, errObj?.message, error]);

  return (
    <main className="auth-shell">
      <section className="auth-card" role="alert">
        <div className="auth-brand">
          <BrandMark light />
          <div className="auth-brand-meta">
            <strong>Jago Cart</strong>
            <span>Depot Bekasi Selatan</span>
          </div>
        </div>

        <span className="badge" style={{ marginBottom: 12 }}>
          Gangguan Sementara
        </span>
        <h1>Halaman gagal dimuat</h1>
        <p className="muted" style={{ marginBottom: 18 }}>
          Koneksi sempat terputus atau terjadi kendala sementara di perangkatmu. Data alokasi kamu tetap aman.
        </p>

        {digest ? (
          <p className="muted tabular" style={{ fontSize: 12, marginBottom: 18 }}>
            Kode referensi: <code>{digest}</code>
          </p>
        ) : null}

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button type="button" className="btn-primary" onClick={() => retry()}>
            Coba Muat Ulang
          </button>
          <Link href="/" className="btn-secondary">
            Kembali ke Beranda
          </Link>
        </div>
      </section>
    </main>
  );
}
