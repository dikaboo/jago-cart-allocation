import { BrandMark } from "@/app/components/brand-mark";

export default function Loading() {
  return (
    <div>
      <header className="mitra-topbar-shell">
        <div className="mitra-topbar-inner">
          <div className="brand-lockup">
            <BrandMark />
            <span className="brand-lockup-text">
              <b>Jago Cart</b>
              <span className="brand-divider" aria-hidden="true">
                /
              </span>
              <span className="brand-depot">Depot Bekasi Selatan</span>
            </span>
          </div>

          <div className="loading-pill" role="status" aria-live="polite">
            <span className="loading-pill-dot" aria-hidden="true" />
            <span>Memuat armada...</span>
          </div>
        </div>
      </header>

      <main className="shell" aria-busy="true">
        <div className="skeleton-block skeleton-hero" />
        <div className="skeleton-metrics">
          <div className="skeleton-block skeleton-metric-card" />
          <div className="skeleton-block skeleton-metric-card" />
          <div className="skeleton-block skeleton-metric-card" />
        </div>
        <div className="skeleton-block skeleton-board" />
      </main>
    </div>
  );
}
