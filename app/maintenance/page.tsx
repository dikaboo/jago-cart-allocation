export default function MaintenancePage() {
  return (
    <main className="maintenance-shell">
      <section className="maintenance-card">
        <div className="maintenance-icon" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V9Z" />
            <path d="M16 11h2a2 2 0 0 1 0 4h-2" />
            <path d="M8 5v2M12 5v2" />
          </svg>
        </div>
        <p
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: "0.06em",
            color: "#C91B29",
            marginBottom: 8,
          }}
        >
          JAGO CART · DEPOT BEKASI SELATAN
        </p>
        <h1>Sedang pemeliharaan sistem</h1>
        <p className="muted" style={{ marginBottom: 0 }}>
          Portal alokasi armada sedang disiapkan sebentar dan belum dapat diakses sementara waktu. Silakan coba kembali
          beberapa saat lagi.
        </p>
      </section>
    </main>
  );
}
