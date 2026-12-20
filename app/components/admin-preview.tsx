"use client";

import { memo, startTransition, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import {
  formatJakartaTime,
  type AllocationRow,
  type CartRow,
  type CycleRow,
  type DepotAnnouncement,
  type ReplacementSession,
  type RiderOffDayRow,
  type UserRow,
} from "@/app/lib/allocation";
import { AdminAnnouncementPanel } from "./admin-announcement-panel";
import { AdminCartWorkspace, type CartFilterKey } from "./admin-cart-workspace";
import { AdminCycleControls } from "./admin-cycle-controls";
import { AdminReplacementControls } from "./admin-replacement-controls";
import { AdminUsersWorkspace, type UserTabKey } from "./admin-users-workspace";
import { AdminAllocationHistory, type AllocationHistoryRow } from "./admin-allocation-history";
import { BrandMark } from "./brand-mark";
import { LogoutButton } from "./logout-button";
import { ThemeToggle } from "./theme-toggle";
import { PushReminderBanner } from "./push-reminder-banner";
import { RealtimeRefresh } from "./realtime-refresh";
import { useIosScrollHideNav } from "@/app/lib/use-ios-scroll-nav";
import styles from "./admin-preview.module.css";

const MemoAdminCartWorkspace = memo(AdminCartWorkspace);
const MemoAdminUsersWorkspace = memo(AdminUsersWorkspace);
const MemoAdminCycleControls = memo(AdminCycleControls);
const MemoAdminReplacementControls = memo(AdminReplacementControls);
const MemoAdminAllocationHistory = memo(AdminAllocationHistory);

const sections = {
  beranda: "Beranda",
  jadwal: "Jadwal sesi",
  cart: "Cart & alokasi",
  replacement: "Replacement",
  pengguna: "Pengguna",
  riwayat: "Riwayat",
} as const;

type Section = keyof typeof sections;

type Props = {
  section?: string;
  initialCartFilter?: string;
  envLabel?: string;
  name: string;
  currentUserId: string;
  canManageAdmin: boolean;
  date: string;
  cycle: CycleRow | null;
  phase: string;
  carts: CartRow[];
  allocations: AllocationRow[];
  users: UserRow[];
  replacementSessions: ReplacementSession[];
  activeAnnouncement?: DepotAnnouncement | null;
  offDays?: RiderOffDayRow[];
  historyRows?: AllocationHistoryRow[];
  queueError?: string | null;
  demoMode?: boolean;
  onDemoUpdateCycle?: (next: {
    regular_start: string;
    regular_end: string;
    daily_start: string;
    daily_end: string;
    finalization_time: string;
  }) => void;
};

function parseSection(val?: string | null): Section {
  if (val && val in sections) return val as Section;
  return "beranda";
}

function parseCartFilter(val?: string | null): CartFilterKey {
  if (val === "available" || val === "allocated" || val === "unavailable") return val;
  return "all";
}

function NavIcon({ name, className }: { name: Section; className?: string }) {
  switch (name) {
    case "beranda":
      return (
        <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7">
          <rect x="2.5" y="2.5" width="6.2" height="6.2" rx="1.5" />
          <rect x="11.3" y="2.5" width="6.2" height="6.2" rx="1.5" />
          <rect x="2.5" y="11.3" width="6.2" height="6.2" rx="1.5" />
          <rect x="11.3" y="11.3" width="6.2" height="6.2" rx="1.5" />
        </svg>
      );
    case "jadwal":
      return (
        <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7">
          <circle cx="10" cy="10" r="7.2" />
          <path d="M10 6v4.3l2.8 1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "cart":
      return (
        <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7">
          <path d="M2.5 4.5h2.2l1.6 8.2h8.8l1.4-6H5.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="7.5" cy="15.8" r="1.2" fill="currentColor" />
          <circle cx="14" cy="15.8" r="1.2" fill="currentColor" />
        </svg>
      );
    case "replacement":
      return (
        <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7">
          <path d="M15.5 6.5H4.5m0 0L7.5 3.5M4.5 6.5L7.5 9.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M4.5 13.5h11m0 0l-3-3m3 3l-3 3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "pengguna":
      return (
        <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7">
          <circle cx="10" cy="6.8" r="3.2" />
          <path d="M4 16.8c.9-2.8 3.2-4.3 6-4.3s5.1 1.5 6 4.3" strokeLinecap="round" />
        </svg>
      );
    case "riwayat":
      return (
        <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7">
          <path d="M4 5.5h12M4 10h12M4 14.5h8" strokeLinecap="round" />
        </svg>
      );
  }
}

function formatRemaining(ms: number) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) return `${hours}j ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, "0")}d`;
  return `${seconds} detik`;
}

export function AdminPreview(props: Props) {
  const router = useRouter();
  const [active, setActive] = useState<Section>(() => parseSection(props.section));
  const [visualTab, setVisualTab] = useState<Section>(() => parseSection(props.section));
  const [cartFilter, setCartFilter] = useState<CartFilterKey>(() => parseCartFilter(props.initialCartFilter));
  const [userTab, setUserTab] = useState<UserTabKey | undefined>(undefined);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const navFrameRef = useRef<number | null>(null);
  useIosScrollHideNav(`${active}-${mobileMenuOpen ? "open" : "closed"}`);

  // Only tick the 1-second live countdown when Beranda is visible so heavy tabs
  // (140 carts / 140+ users) never get re-rendered every second on mobile.
  useEffect(() => {
    if (active !== "beranda") return;
    const id = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, [active]);

  useEffect(() => {
    return () => {
      if (navFrameRef.current !== null) {
        window.cancelAnimationFrame(navFrameRef.current);
      }
    };
  }, []);

  useEffect(() => {
    function onPopState() {
      const params = new URLSearchParams(window.location.search);
      const next = parseSection(params.get("bagian"));
      setVisualTab(next);
      startTransition(() => {
        setActive(next);
        setCartFilter(parseCartFilter(params.get("filter")));
      });
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigateTo = useCallback(
    (nextSection: Section, opts?: { cartFilter?: CartFilterKey; userTab?: UserTabKey }) => {
      // 1. Immediately slide the bottom-nav Liquid Glass pill & close drawer (frame 0)
      setVisualTab(nextSection);
      setMobileMenuOpen(false);

      // 2. Yield 1 animation frame so Safari iOS paints & launches the 120Hz pill glide
      //    BEFORE React mounts heavy 140-cart / 140-user DOM subtrees.
      if (navFrameRef.current !== null) {
        window.cancelAnimationFrame(navFrameRef.current);
      }
      navFrameRef.current = window.requestAnimationFrame(() => {
        navFrameRef.current = null;
        startTransition(() => {
          setActive(nextSection);
          if (opts?.cartFilter) setCartFilter(opts.cartFilter);
          else if (nextSection === "cart" && active !== "cart") setCartFilter("all");
          if (opts?.userTab) setUserTab(opts.userTab);
        });
        if (window.scrollY > 0) {
          window.scrollTo({ top: 0, behavior: "instant" });
        }
      });

      const params = new URLSearchParams(window.location.search);
      if (nextSection === "beranda") {
        params.delete("bagian");
        params.delete("filter");
      } else {
        params.set("bagian", nextSection);
        if (nextSection === "cart" && opts?.cartFilter && opts.cartFilter !== "all") {
          params.set("filter", opts.cartFilter);
        } else {
          params.delete("filter");
        }
      }
      const basePath = window.location.pathname || "/";
      const qs = params.toString();
      window.history.pushState(null, "", qs ? `${basePath}?${qs}` : basePath);
    },
    [active],
  );

  const handleCartFilterSync = useCallback((nextFilter: CartFilterKey) => {
    setCartFilter(nextFilter);
    const basePath = window.location.pathname || "/";
    const params = new URLSearchParams(window.location.search);
    params.set("bagian", "cart");
    if (nextFilter === "all") params.delete("filter");
    else params.set("filter", nextFilter);
    window.history.replaceState(null, "", `${basePath}?${params.toString()}`);
  }, []);

  // Metrics & counts
  const allocatedCartIds = useMemo(() => new Set(props.allocations.map((a) => a.cart_id)), [props.allocations]);
  const total = props.carts.length;
  const available = useMemo(
    () => props.carts.filter((c) => c.status === "ACTIVE" && !allocatedCartIds.has(c.id)).length,
    [allocatedCartIds, props.carts],
  );
  const unavailable = useMemo(
    () => props.carts.filter((c) => c.status === "UNAVAILABLE").length,
    [props.carts],
  );
  const allocated = allocatedCartIds.size;
  const capacityPct = total > 0 ? Math.round((allocated / total) * 100) : 0;

  const openSessions = useMemo(
    () => props.replacementSessions.filter((s) => s.status === "OPEN").length,
    [props.replacementSessions],
  );
  const pendingUsers = useMemo(
    () => props.users.filter((u) => u.status === "PENDING").length,
    [props.users],
  );

  const cycle = props.cycle;

  // Today vs Cycle date clarity
  const todayJakarta = useMemo(() => {
    const d = new Date(now);
    const isoJakarta = d.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
    const readable = d.toLocaleDateString("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Asia/Jakarta",
    });
    return { isoJakarta, readable };
  }, [now]);

  const isDifferentCycleDate = Boolean(cycle && cycle.allocation_date !== todayJakarta.isoJakarta);

  // Live Operational Cycle Hero State
  const cycleHero = useMemo(() => {
    if (!cycle) {
      return {
        tone: "idle" as const,
        headline: "Belum ada jadwal alokasi aktif",
        subline: "Atur jadwal sesi untuk memulai siklus pemilihan cart berikutnya.",
        activeStep: -1,
        replEndIso: null as string | null,
      };
    }

    const regStart = Date.parse(cycle.regular_start);
    const regEnd = Date.parse(cycle.regular_end);
    const dailyStart = Date.parse(cycle.daily_start);
    const dailyEnd = Date.parse(cycle.daily_end);
    const fin = Date.parse(cycle.finalization_time);
    const replEnd = Math.min(regEnd + 30 * 60_000, fin);
    const replEndIso = new Date(replEnd).toISOString();

    if (cycle.status === "FINAL" || now >= fin) {
      return {
        tone: "idle" as const,
        headline: "Siklus alokasi selesai",
        subline: `Ditutup pada pukul ${formatJakartaTime(cycle.finalization_time)} WIB`,
        activeStep: 4,
        replEndIso,
      };
    }

    if (now < regStart) {
      const rem = regStart - now;
      return {
        tone: rem <= 15 * 60_000 ? ("warn" as const) : ("idle" as const),
        headline: "Menunggu sesi Regular dibuka",
        subline: `Pilihan Regular dibuka pukul ${formatJakartaTime(cycle.regular_start)} WIB · mulai dalam ${formatRemaining(rem)}`,
        activeStep: 0,
        replEndIso,
      };
    }

    if (now >= regStart && now < regEnd) {
      const rem = regEnd - now;
      return {
        tone: rem <= 15 * 60_000 ? ("warn" as const) : ("open" as const),
        headline: "Sesi Regular berlangsung",
        subline: `Pilihan Regular ditutup pukul ${formatJakartaTime(cycle.regular_end)} WIB · sisa ${formatRemaining(rem)}`,
        activeStep: 0,
        replEndIso,
      };
    }

    if (now >= regEnd && now < replEnd && openSessions > 0) {
      const rem = replEnd - now;
      return {
        tone: rem <= 10 * 60_000 ? ("warn" as const) : ("open" as const),
        headline: "Sesi Replacement berlangsung",
        subline: `Pilihan pengganti ditutup pukul ${formatJakartaTime(replEndIso)} WIB · sisa ${formatRemaining(rem)}`,
        activeStep: 1,
        replEndIso,
      };
    }

    if (now < dailyStart) {
      const rem = dailyStart - now;
      return {
        tone: rem <= 15 * 60_000 ? ("warn" as const) : ("idle" as const),
        headline: "Transisi menuju sesi Daily",
        subline: `Pilihan Daily dibuka pukul ${formatJakartaTime(cycle.daily_start)} WIB · mulai dalam ${formatRemaining(rem)}`,
        activeStep: 1,
        replEndIso,
      };
    }

    if (now >= dailyStart && now < dailyEnd) {
      const rem = dailyEnd - now;
      return {
        tone: rem <= 15 * 60_000 ? ("warn" as const) : ("open" as const),
        headline: "Sesi Daily berlangsung",
        subline: `Pilihan Daily ditutup pukul ${formatJakartaTime(cycle.daily_end)} WIB · sisa ${formatRemaining(rem)}`,
        activeStep: 2,
        replEndIso,
      };
    }

    const rem = fin - now;
    return {
      tone: "warn" as const,
      headline: "Menunggu finalisasi siklus",
      subline: `Batas finalisasi pukul ${formatJakartaTime(cycle.finalization_time)} WIB · sisa ${formatRemaining(rem)}`,
      activeStep: 3,
      replEndIso,
    };
  }, [cycle, now, openSessions]);

  const navItems: Array<{ key: Section; label: string; badge?: number }> = [
    { key: "beranda", label: "Beranda" },
    { key: "jadwal", label: "Jadwal sesi" },
    { key: "cart", label: "Cart & alokasi" },
    { key: "replacement", label: "Replacement", badge: openSessions > 0 ? openSessions : undefined },
    { key: "pengguna", label: "Pengguna", badge: pendingUsers > 0 ? pendingUsers : undefined },
    { key: "riwayat", label: "Riwayat" },
  ];

  const userInitial = props.name.trim().charAt(0).toUpperCase() || "A";

  return (
    <div className={styles.workspace}>
      {!props.demoMode ? <RealtimeRefresh includeUsers /> : null}

      {/* Topbar */}
      <header className={styles.bar}>
        <div className={styles.barLeft}>
          <button
            type="button"
            className={styles.menuToggle}
            aria-label="Buka menu navigasi"
            onClick={() => setMobileMenuOpen(true)}
          >
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M3 5.5h14M3 10h14M3 14.5h14" strokeLinecap="round" />
            </svg>
          </button>

          <div className={styles.brandGroup}>
            <BrandMark />
            <span className={styles.brandName}>Jago Cart</span>
            <span className={styles.brandSep} aria-hidden="true">
              /
            </span>
            <span className={styles.depotName}>Depot Bekasi Selatan</span>
            <span className={styles.mobileActiveTitle}>· {sections[active]}</span>
          </div>
        </div>

        <div className={styles.barRight}>
          <span className={styles.envBadge} title="Environment aktif">
            <span className={styles.envDot} />
            {props.envLabel ?? "Testing"}
          </span>
          <div className={styles.accountChip}>
            <span className={styles.accountAvatar} aria-hidden="true">
              {userInitial}
            </span>
            <span>{props.name}</span>
          </div>
          <ThemeToggle darkBar />
          {!props.demoMode ? <LogoutButton dark /> : null}
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen ? (
        <div className={styles.mobileNavBackdrop} role="presentation" onMouseDown={() => setMobileMenuOpen(false)}>
          <nav
            aria-label="Menu navigasi ponsel"
            className={styles.mobileNavSheet}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className={styles.mobileNavHeader}>
              <strong style={{ fontSize: 14 }}>Depot Bekasi Selatan</strong>
              <button
                type="button"
                className={styles.drawerClose}
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Tutup menu"
              >
                ×
              </button>
            </div>
            {navItems.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`${styles.navItem} ${active === item.key ? styles.navItemActive : ""}`}
                aria-current={active === item.key ? "page" : undefined}
                onClick={() => navigateTo(item.key)}
              >
                <span className={styles.navItemLeft}>
                  <NavIcon name={item.key} className={styles.navIcon} />
                  <span>{item.label}</span>
                </span>
                {item.badge ? <span className={styles.navBadge}>{item.badge}</span> : null}
              </button>
            ))}
          </nav>
        </div>
      ) : null}

      <div className={styles.layout}>
        {/* Desktop Sticky Sidebar */}
        <nav aria-label="Menu admin" className={styles.nav}>
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`${styles.navItem} ${active === item.key ? styles.navItemActive : ""}`}
              aria-current={active === item.key ? "page" : undefined}
              onClick={() => navigateTo(item.key)}
            >
              <span className={styles.navItemLeft}>
                <NavIcon name={item.key} className={styles.navIcon} />
                <span>{item.label}</span>
              </span>
              {item.badge ? <span className={styles.navBadge}>{item.badge}</span> : null}
            </button>
          ))}
        </nav>

        {/* Main Workspace Canvas */}
        <main className={styles.main}>
          <div key={active} className={styles.viewStage}>
            <div className={styles.pageHeader}>
              <div>
                <p className={styles.dateMeta}>
                  {todayJakarta.readable}
                  {isDifferentCycleDate ? (
                    <>
                      {" "}
                      · Alokasi untuk <strong>{props.date}</strong>
                    </>
                  ) : null}
                </p>
                <h1 className={styles.pageTitle}>{sections[active]}</h1>
              </div>
            </div>

            {active === "beranda" ? (
              <>
                {/* 1. Top Priority: Cycle Status & Next Deadline */}
                <section
                  aria-label="Status jadwal siklus saat ini"
                  className={`${styles.heroBanner} ${
                    cycleHero.tone === "open"
                      ? styles.heroBannerOpen
                      : cycleHero.tone === "warn"
                        ? styles.heroBannerWarn
                        : ""
                  }`}
                >
                  <div className={styles.heroTop}>
                    <div>
                      <div className={styles.heroStatusRow}>
                        <span
                          className={`${styles.liveDot} ${
                            cycleHero.tone === "warn"
                              ? styles.liveDotWarn
                              : cycleHero.tone === "idle"
                                ? styles.liveDotIdle
                                : ""
                          }`}
                        />
                        <h2 className={styles.heroTitle}>{cycleHero.headline}</h2>
                        {cycle ? <span className="badge">{props.date}</span> : null}
                      </div>
                      <p className={styles.heroSub}>{cycleHero.subline}</p>
                    </div>

                    <button
                      type="button"
                      className={cycle ? "btn-secondary" : "btn-primary"}
                      onClick={() => navigateTo("jadwal")}
                    >
                      {cycle ? "Lihat jadwal" : "Atur jadwal sesi"}
                    </button>
                  </div>

                  {cycle ? (
                    <div className={styles.stepper} aria-label="Tahapan siklus pemilihan">
                      {[
                        {
                          label: "Regular",
                          time: `${formatJakartaTime(cycle.regular_start)}–${formatJakartaTime(cycle.regular_end)}`,
                        },
                        {
                          label: "Replacement",
                          time: `${formatJakartaTime(cycle.regular_end)}–${
                            cycleHero.replEndIso ? formatJakartaTime(cycleHero.replEndIso) : formatJakartaTime(cycle.daily_start)
                          }`,
                        },
                        {
                          label: "Daily",
                          time: `${formatJakartaTime(cycle.daily_start)}–${formatJakartaTime(cycle.daily_end)}`,
                        },
                        {
                          label: "Finalisasi",
                          time: `${formatJakartaTime(cycle.finalization_time)} WIB`,
                        },
                      ].map((step, idx) => {
                        const isDone = cycleHero.activeStep > idx;
                        const isCurrent = cycleHero.activeStep === idx;
                        return (
                          <div key={step.label} className={styles.stepItem}>
                            <div
                              className={`${styles.stepBar} ${
                                isDone ? styles.stepBarDone : isCurrent ? styles.stepBarActive : ""
                              }`}
                            />
                            <div className={`${styles.stepLabel} ${isCurrent ? styles.stepLabelActive : ""}`}>
                              <span>{step.label}</span>
                              <span>{step.time}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </section>

                {/* 2. Web Push Reminder Quick Card on Beranda */}
                <PushReminderBanner role="ADMIN" demoMode={props.demoMode} />

                {/* 2b. Depot Broadcast Announcement Panel */}
                <AdminAnnouncementPanel
                  announcement={props.activeAnnouncement ?? null}
                  demoMode={props.demoMode}
                />

                {/* 2c. Self-Declared Off-Day Summary (if any Regular riders released carts) */}
                {props.offDays && props.offDays.length > 0 ? (
                  <div className="admin-offday-strip" role="status">
                    <div>
                      <strong>{props.offDays.length} Mitra Regular tercatat libur untuk siklus ini</strong>
                      <span className="muted" style={{ fontSize: "0.84rem", display: "block" }}>
                        Cart pegangan mereka otomatis dibuka sementara agar bisa dipinjam rekan lain hari ini.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => navigateTo("cart", { cartFilter: "available" })}
                      style={{ fontSize: "0.82rem", padding: "7px 12px" }}
                    >
                      Lihat cart tersedia
                    </button>
                  </div>
                ) : null}

                {/* 3. Interactive Cart Summary Cards */}
                <section aria-label="Ringkasan ketersediaan cart" className={styles.metricGrid}>
                  <button
                    type="button"
                    className={styles.metricCard}
                    onClick={() => navigateTo("cart", { cartFilter: "available" })}
                  >
                    <div className={styles.metricHead}>
                      <span>Cart tersedia</span>
                      <span className={styles.metricChevron}>›</span>
                    </div>
                    <div className={styles.metricValueRow}>
                      <span className={`${styles.metricNumber} ${styles.metricNumberAvail}`}>{available}</span>
                      <span className={styles.metricTotal}>dari {total}</span>
                    </div>
                    <div className={styles.metricFoot}>
                      <span>Siap dipilih mitra</span>
                      <span style={{ color: "var(--action-link)", fontWeight: 600 }}>Lihat daftar</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    className={styles.metricCard}
                    onClick={() => navigateTo("cart", { cartFilter: "allocated" })}
                  >
                    <div className={styles.metricHead}>
                      <span>Terisi</span>
                      <span className={styles.metricChevron}>›</span>
                    </div>
                    <div className={styles.metricValueRow}>
                      <span className={styles.metricNumber}>{allocated}</span>
                      <span className={styles.metricTotal}>{capacityPct}% kapasitas</span>
                    </div>
                    <div>
                      <div className={styles.capacityTrack} aria-hidden="true">
                        <div className={styles.capacityFill} style={{ width: `${Math.min(100, capacityPct)}%` }} />
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    className={styles.metricCard}
                    onClick={() => navigateTo("cart", { cartFilter: "unavailable" })}
                  >
                    <div className={styles.metricHead}>
                      <span>Tidak tersedia</span>
                      <span className={styles.metricChevron}>›</span>
                    </div>
                    <div className={styles.metricValueRow}>
                      <span className={`${styles.metricNumber} ${unavailable > 0 ? styles.metricNumberDanger : ""}`}>
                        {unavailable}
                      </span>
                      <span className={styles.metricTotal}>unit</span>
                    </div>
                    <div className={styles.metricFoot}>
                      <span>{unavailable > 0 ? "Periksa kendala unit" : "Tidak ada kendala aktif"}</span>
                      <span style={{ color: "var(--action-link)", fontWeight: 600 }}>Buka filter</span>
                    </div>
                  </button>
                </section>

                {/* 3. Action Queue & Schedule Reference */}
                <div className={styles.twoCol}>
                  <section className={styles.card}>
                    <div className={styles.cardHead}>
                      <h2 className={styles.cardTitle}>Perlu ditindaklanjuti</h2>
                    </div>

                    {props.queueError ? (
                      <div className={styles.queueError} role="alert">
                        <span>! Antrean gagal dimuat: {props.queueError}</span>
                        <button type="button" className="btn-secondary" onClick={() => router.refresh()}>
                          Coba lagi
                        </button>
                      </div>
                    ) : openSessions === 0 && pendingUsers === 0 ? (
                      <div className={styles.queueDone}>
                        <span className={styles.queueDoneIcon} aria-hidden="true">
                          ✓
                        </span>
                        <span>Semua permintaan sudah ditangani. Tidak ada antrean yang menunggu tindakan admin.</span>
                      </div>
                    ) : (
                      <div className={styles.queueList}>
                        {openSessions > 0 ? (
                          <button
                            type="button"
                            className={styles.queueItem}
                            onClick={() => navigateTo("replacement")}
                          >
                            <span className={styles.queueItemLeft}>
                              <span className={`${styles.queueIcon} ${styles.queueIconWarn}`}>⇄</span>
                              <span className={styles.queueText}>
                                <strong>{openSessions} replacement terbuka</strong>
                                <span>Mitra terdampak menunggu atau sedang dalam jadwal pilih pengganti</span>
                              </span>
                            </span>
                            <span className={styles.queueRight}>Tinjau ›</span>
                          </button>
                        ) : null}

                        {pendingUsers > 0 ? (
                          <button
                            type="button"
                            className={styles.queueItem}
                            onClick={() => navigateTo("pengguna", { userTab: "pending" })}
                          >
                            <span className={styles.queueItemLeft}>
                              <span className={`${styles.queueIcon} ${styles.queueIconWarn}`}>!</span>
                              <span className={styles.queueText}>
                                <strong>{pendingUsers} pendaftaran menunggu verifikasi</strong>
                                <span>Cocokkan Nama & Talenta ID untuk mengaktifkan akun</span>
                              </span>
                            </span>
                            <span className={styles.queueRight}>Verifikasi ›</span>
                          </button>
                        ) : null}
                      </div>
                    )}
                  </section>

                  <section className={styles.card}>
                    <div className={styles.cardHead}>
                      <h2 className={styles.cardTitle}>Jadwal pemilihan (WIB)</h2>
                      <button
                        type="button"
                        className="auth-link-button"
                        style={{ margin: 0 }}
                        onClick={() => navigateTo("jadwal")}
                      >
                        Ubah jadwal →
                      </button>
                    </div>

                    {cycle ? (
                      <dl className={styles.scheduleRows}>
                        <div className={styles.scheduleRow}>
                          <dt>Regular</dt>
                          <dd>
                            {formatJakartaTime(cycle.regular_start)}–{formatJakartaTime(cycle.regular_end)}
                          </dd>
                        </div>
                        <div className={styles.scheduleRow}>
                          <dt>Replacement</dt>
                          <dd>
                            {formatJakartaTime(cycle.regular_end)}–
                            {cycleHero.replEndIso
                              ? formatJakartaTime(cycleHero.replEndIso)
                              : formatJakartaTime(cycle.daily_start)}
                          </dd>
                        </div>
                        <div className={styles.scheduleRow}>
                          <dt>Daily</dt>
                          <dd>
                            {formatJakartaTime(cycle.daily_start)}–{formatJakartaTime(cycle.daily_end)}
                          </dd>
                        </div>
                        <div className={styles.scheduleRow}>
                          <dt>Batas finalisasi</dt>
                          <dd>{formatJakartaTime(cycle.finalization_time)} WIB</dd>
                        </div>
                      </dl>
                    ) : (
                      <p className="muted" style={{ margin: 0 }}>
                        Belum ada jadwal tersimpan untuk siklus aktif.
                      </p>
                    )}
                  </section>
                </div>
              </>
            ) : null}

            {active === "jadwal" ? (
              <MemoAdminCycleControls
                key={
                  cycle
                    ? [cycle.id, cycle.regular_start, cycle.regular_end, cycle.daily_start, cycle.daily_end].join("/")
                    : "no-cycle"
                }
                cycle={cycle}
                phaseLabel={props.phase}
                allocationDateLabel={props.date}
                openReplacementCount={openSessions}
                demoMode={props.demoMode}
                onDemoUpdateCycle={props.onDemoUpdateCycle}
              />
            ) : null}

            {active === "cart" ? (
              <MemoAdminCartWorkspace
                cycleId={cycle?.id ?? null}
                carts={props.carts}
                allocations={props.allocations}
                users={props.users}
                initialFilter={cartFilter}
                onFilterChange={handleCartFilterSync}
                demoMode={props.demoMode}
              />
            ) : null}

            {active === "replacement" ? (
              cycle ? (
                <MemoAdminReplacementControls
                  cycleId={cycle.id}
                  users={props.users}
                  carts={props.carts}
                  sessions={props.replacementSessions}
                  allocations={props.allocations}
                />
              ) : (
                <section className={styles.card}>
                  <p className="muted" style={{ margin: 0 }}>
                    Belum ada siklus alokasi aktif. Silakan atur jadwal sesi terlebih dahulu.
                  </p>
                </section>
              )
            ) : null}

            {active === "pengguna" ? (
              <MemoAdminUsersWorkspace
                key={userTab ?? "default"}
                users={props.users}
                currentUserId={props.currentUserId}
                canManageAdminRole={props.canManageAdmin}
                initialTab={userTab}
              />
            ) : null}

            {active === "riwayat" ? <MemoAdminAllocationHistory rows={props.historyRows ?? []} /> : null}
          </div>
        </main>
      </div>

      {/* Native-Style Admin Mobile Bottom Navigation Bar */}
      <nav className="mitra-bottom-nav admin-bottom-nav" aria-label="Navigasi cepat admin mobile">
        <span
          className="mitra-bottom-indicator"
          aria-hidden="true"
          style={
            {
              "--tab-index":
                visualTab === "beranda"
                  ? 0
                  : visualTab === "cart"
                    ? 1
                    : visualTab === "jadwal"
                      ? 2
                      : visualTab === "pengguna"
                        ? 3
                        : 4,
              "--tab-count": 5,
            } as CSSProperties
          }
        />
        <button
          type="button"
          className={`mitra-bottom-tab ${visualTab === "beranda" ? "is-active" : ""}`}
          aria-current={visualTab === "beranda" ? "page" : undefined}
          onClick={() => navigateTo("beranda")}
        >
          <span className="mitra-bottom-icon">
            <NavIcon name="beranda" className={styles.navIcon} />
          </span>
          <span>Beranda</span>
        </button>

        <button
          type="button"
          className={`mitra-bottom-tab ${visualTab === "cart" ? "is-active" : ""}`}
          aria-current={visualTab === "cart" ? "page" : undefined}
          onClick={() => navigateTo("cart")}
        >
          <span className="mitra-bottom-icon">
            <NavIcon name="cart" className={styles.navIcon} />
          </span>
          <span>Cart</span>
        </button>

        <button
          type="button"
          className={`mitra-bottom-tab ${visualTab === "jadwal" ? "is-active" : ""}`}
          aria-current={visualTab === "jadwal" ? "page" : undefined}
          onClick={() => navigateTo("jadwal")}
        >
          <span className="mitra-bottom-icon">
            <NavIcon name="jadwal" className={styles.navIcon} />
          </span>
          <span>Jadwal</span>
        </button>

        <button
          type="button"
          className={`mitra-bottom-tab ${visualTab === "pengguna" ? "is-active" : ""}`}
          aria-current={visualTab === "pengguna" ? "page" : undefined}
          onClick={() => navigateTo("pengguna")}
        >
          <span className="mitra-bottom-icon">
            <NavIcon name="pengguna" className={styles.navIcon} />
            {pendingUsers > 0 ? <i className="mitra-bottom-badge">{pendingUsers}</i> : null}
          </span>
          <span>Mitra</span>
        </button>

        <button
          type="button"
          className={`mitra-bottom-tab ${visualTab === "replacement" || visualTab === "riwayat" || mobileMenuOpen ? "is-active" : ""}`}
          onClick={() => setMobileMenuOpen(true)}
        >
          <span className="mitra-bottom-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="5" cy="12" r="1.6" fill="currentColor" />
              <circle cx="12" cy="12" r="1.6" fill="currentColor" />
              <circle cx="19" cy="12" r="1.6" fill="currentColor" />
            </svg>
            {openSessions > 0 ? <i className="mitra-bottom-badge">{openSessions}</i> : null}
          </span>
          <span>Lainnya</span>
        </button>
      </nav>
    </div>
  );
}
