"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { LogoutButton } from "@/app/components/logout-button";
import { ThemeToggle } from "@/app/components/theme-toggle";
import { useIosScrollHideNav } from "@/app/lib/use-ios-scroll-nav";

type MobileTab = "denah" | "info" | "riwayat" | "akun";
const TAB_ORDER: MobileTab[] = ["denah", "info", "riwayat", "akun"];

type Props = {
  userName: string;
  userRole: "REGULAR" | "DAILY" | "ADMIN";
  userIdentifier: string;
  incomingSwapCount: number;
  hasAnnouncement: boolean;
  headerNode: ReactNode;
  topbarNode: ReactNode;
  announcementNode: ReactNode;
  pushBannerNode: ReactNode;
  summaryNode: ReactNode;
  boardNode: ReactNode;
  historyNode: ReactNode;
  footerNode: ReactNode;
};

export function MitraAppShell({
  userName,
  userRole,
  userIdentifier,
  incomingSwapCount,
  hasAnnouncement,
  headerNode,
  topbarNode,
  announcementNode,
  pushBannerNode,
  summaryNode,
  boardNode,
  historyNode,
  footerNode,
}: Props) {
  const [tab, setTab] = useState<MobileTab>("denah");
  const activeTabIndex = Math.max(0, TAB_ORDER.indexOf(tab));
  useIosScrollHideNav(tab);

  const handleTabChange = (next: MobileTab) => {
    setTab(next);
    if (typeof window !== "undefined" && window.scrollY > 24) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <div className="mitra-app-root" data-mobile-tab={tab}>
      {headerNode}

      <main className="shell mitra-shell-main">
        <div className="mitra-pane mitra-pane-denah mitra-pane-info">{topbarNode}</div>

        <div className="mitra-pane mitra-pane-denah mitra-pane-info">{announcementNode}</div>

        <div className="mitra-pane mitra-pane-info">{pushBannerNode}</div>

        <div className="mitra-pane mitra-pane-info">{summaryNode}</div>

        <div className="mitra-pane mitra-pane-denah">{boardNode}</div>

        <div className="mitra-pane mitra-pane-riwayat">{historyNode}</div>

        {/* Mobile-only Native Account / Profile Tab */}
        <section className="mitra-pane mitra-pane-akun mitra-mobile-only" aria-label="Profil akun">
          <div className="panel mitra-account-card">
            <div className="mitra-account-head">
              <div className="mitra-account-avatar" aria-hidden="true">
                {userName.trim().slice(0, 2).toUpperCase()}
              </div>
              <div>
                <span className={`role role-${userRole.toLowerCase()}`}>{userRole}</span>
                <h2 style={{ margin: "6px 0 2px", fontSize: "1.15rem" }}>{userName}</h2>
                <p className="muted tabular" style={{ margin: 0, fontSize: "0.85rem" }}>
                  {userIdentifier}
                </p>
              </div>
            </div>

            <div className="mitra-account-rows">
              <div className="mitra-account-row">
                <div>
                  <strong>Tema Tampilan</strong>
                  <span className="muted">Ganti mode terang atau Obsidian gelap</span>
                </div>
                <ThemeToggle />
              </div>

              <div className="mitra-account-row">
                <div>
                  <strong>Depot Operasional</strong>
                  <span className="muted">Jago Coffee · Depot Bekasi Selatan</span>
                </div>
                <span className="badge">Aktif</span>
              </div>
            </div>

            <div style={{ marginTop: 18 }}>
              <LogoutButton />
            </div>
          </div>
        </section>

        <div className="mitra-desktop-footer">{footerNode}</div>
      </main>

      {/* Native-Style Mobile Bottom Navigation Bar */}
      <nav className="mitra-bottom-nav" aria-label="Navigasi utama mobile">
        <span
          className="mitra-bottom-indicator"
          aria-hidden="true"
          style={
            {
              "--tab-index": activeTabIndex,
              "--tab-count": 4,
            } as CSSProperties
          }
        />
        <button
          type="button"
          className={`mitra-bottom-tab ${tab === "denah" ? "is-active" : ""}`}
          aria-current={tab === "denah" ? "page" : undefined}
          onClick={() => handleTabChange("denah")}
        >
          <span className="mitra-bottom-icon">
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="7" height="7" rx="1.8" />
              <rect x="14" y="3" width="7" height="7" rx="1.8" />
              <rect x="3" y="14" width="7" height="7" rx="1.8" />
              <rect x="14" y="14" width="7" height="7" rx="1.8" />
            </svg>
            {incomingSwapCount > 0 ? <i className="mitra-bottom-badge">{incomingSwapCount}</i> : null}
          </span>
          <span>Denah</span>
        </button>

        <button
          type="button"
          className={`mitra-bottom-tab ${tab === "info" ? "is-active" : ""}`}
          aria-current={tab === "info" ? "page" : undefined}
          onClick={() => handleTabChange("info")}
        >
          <span className="mitra-bottom-icon">
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {hasAnnouncement ? <i className="mitra-bottom-dot" /> : null}
          </span>
          <span>Info</span>
        </button>

        <button
          type="button"
          className={`mitra-bottom-tab ${tab === "riwayat" ? "is-active" : ""}`}
          aria-current={tab === "riwayat" ? "page" : undefined}
          onClick={() => handleTabChange("riwayat")}
        >
          <span className="mitra-bottom-icon">
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span>Riwayat</span>
        </button>

        <button
          type="button"
          className={`mitra-bottom-tab ${tab === "akun" ? "is-active" : ""}`}
          aria-current={tab === "akun" ? "page" : undefined}
          onClick={() => handleTabChange("akun")}
        >
          <span className="mitra-bottom-icon">
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 20c1.4-3.6 4.4-5.5 8-5.5s6.6 1.9 8 5.5" strokeLinecap="round" />
            </svg>
          </span>
          <span>Akun</span>
        </button>
      </nav>
    </div>
  );
}
