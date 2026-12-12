import Link from "next/link";

export default function NotFound() {
  return (
    <main className="auth-shell">
      <section className="maintenance-card">
        <div style={{ display: "flex", justifyContent: "center", marginBottom: 16 }} aria-hidden="true">
          <svg width="104" height="72" viewBox="0 0 120 84" fill="none">
            <line x1="8" y1="74" x2="112" y2="74" stroke="#C9BBA8" strokeWidth="1.6" strokeLinecap="round" />
            <path
              d="M24 22C24 12 42 7 58 7C74 7 90 12 90 22H24Z"
              fill="#C85A32"
              stroke="#231A16"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <line x1="57" y1="22" x2="57" y2="36" stroke="#231A16" strokeWidth="2" />
            <rect x="28" y="36" width="54" height="26" rx="4" fill="#231A16" />
            <rect x="34" y="42" width="22" height="6" rx="1.5" fill="#F5EFE6" />
            <circle cx="71" cy="49" r="5" stroke="#D96B43" strokeWidth="1.8" />
            <path
              d="M82 46H94L100 62"
              stroke="#231A16"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M91 34H97L94 46"
              stroke="#231A16"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="40" cy="65" r="8" fill="#FAF6F0" stroke="#231A16" strokeWidth="2.5" />
            <circle cx="40" cy="65" r="2.5" fill="#C85A32" />
            <circle cx="99" cy="65" r="8" fill="#FAF6F0" stroke="#231A16" strokeWidth="2.5" />
            <circle cx="99" cy="65" r="2.5" fill="#C85A32" />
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
          404 · RUTE TIDAK DITEMUKAN
        </p>
        <h1 style={{ fontSize: 24, marginBottom: 8 }}>Halaman tidak tersedia</h1>
        <p className="muted" style={{ marginBottom: 0 }}>
          Alamat yang kamu buka tidak ditemukan di portal alokasi Jago Cart Depot Bekasi Selatan.
        </p>

        <Link href="/" className="auth-button-link">
          Kembali ke Papan Utama →
        </Link>
      </section>
    </main>
  );
}
