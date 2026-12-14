"use client";

import { useEffect } from "react";

export default function GlobalError({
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
    console.error("Global error boundary caught:", error);

    void fetch("/api/client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "app/global-error.tsx",
        message,
        digest: digest ?? undefined,
        path: typeof window !== "undefined" ? window.location.pathname : "/",
      }),
    }).catch(() => {});
  }, [digest, errObj?.message, error]);

  return (
    <html lang="id">
      <head>
        <title>Gangguan Sementara · Jago Cart</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: 20,
          background: "#141416",
          color: "#f5f5f6",
          fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        }}
      >
        <main
          style={{
            width: "100%",
            maxWidth: 420,
            padding: 28,
            borderRadius: 20,
            background: "#1c1c20",
            border: "1px solid #2e2e34",
            boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)",
          }}
        >
          <span
            style={{
              display: "inline-block",
              padding: "4px 10px",
              borderRadius: 999,
              background: "rgba(229, 35, 51, 0.16)",
              color: "#ff6b77",
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              marginBottom: 12,
            }}
          >
            JAGO CART · DEPOT BEKASI SELATAN
          </span>
          <h1 style={{ margin: "0 0 8px", fontSize: 22 }}>Terjadi gangguan sementara</h1>
          <p style={{ margin: "0 0 20px", color: "#a1a1aa", fontSize: 14, lineHeight: 1.55 }}>
            Silakan muat ulang halaman. Jika kendala terus muncul, hubungi Admin Depot.
          </p>
          {digest ? (
            <p style={{ margin: "0 0 18px", color: "#71717a", fontSize: 12 }}>
              Ref: <code>{digest}</code>
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => retry()}
            style={{
              width: "100%",
              padding: "12px 16px",
              borderRadius: 12,
              border: 0,
              background: "#e52333",
              color: "#ffffff",
              fontSize: 14,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Muat Ulang Halaman
          </button>
        </main>
      </body>
    </html>
  );
}
