"use client";

import { FormEvent, MouseEvent, memo, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { employeeIdToAuthEmail } from "@/lib/auth";
import { PasswordInput } from "@/app/components/password-input";
import { BrandMark } from "@/app/components/brand-mark";

type ShiftIndex = 0 | 1 | 2;

const SHIFTS: Array<{
  time: string;
  label: string;
  eyebrow: string;
  heading: string;
  copy: string;
}> = [
  {
    time: "18.00",
    label: "Regular",
    eyebrow: "JENDELA 01 · 18.00 – 21.00 WIB",
    heading: "Konfirmasi Cart Pegangan & Tukar 1 Hari",
    copy: "Mitra Regular cukup 1-klik konfirmasi unit pegangannya, atau pinjamkan ke rekan saat sedang libur tanpa perlu menunggu persetujuan manual.",
  },
  {
    time: "21.00",
    label: "Pengganti",
    eyebrow: "JENDELA 02 · 21.00 – 21.30 WIB",
    heading: "Sesi Pengganti Otomatis 30 Menit",
    copy: "Terbuka khusus bagi mitra Regular yang unit pegangannya sedang masuk perawatan terjadwal oleh Admin depot.",
  },
  {
    time: "21.30",
    label: "Daily",
    eyebrow: "JENDELA 03 · 21.30 – 23.00 WIB",
    heading: "Pemilihan Sisa Armada Sesi Daily",
    copy: "Seluruh sisa unit cart aktif yang tidak dipakai Regular langsung terbuka serentak untuk dipilih mitra Daily secara real-time.",
  },
];

function getCurrentJakartaClock(): { text: string; activeShift: ShiftIndex } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date());

  const h = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  const s = Number(parts.find((p) => p.type === "second")?.value ?? "0");
  const minuteOfDay = h * 60 + m;

  let activeShift: ShiftIndex = 0;
  if (minuteOfDay >= 21 * 60 && minuteOfDay < 21 * 60 + 30) {
    activeShift = 1;
  } else if (minuteOfDay >= 21 * 60 + 30 && minuteOfDay < 23 * 60) {
    activeShift = 2;
  }

  return {
    text: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")} WIB`,
    activeShift,
  };
}

// Isolated clock component so 1-second ticks never re-render the 3D card or form inputs
const WibClockPill = memo(function WibClockPill() {
  const [clockText, setClockText] = useState("--:--:-- WIB");

  useEffect(() => {
    const init = window.setTimeout(() => {
      setClockText(getCurrentJakartaClock().text);
    }, 0);
    const interval = window.setInterval(() => {
      setClockText(getCurrentJakartaClock().text);
    }, 1_000);
    return () => {
      window.clearTimeout(init);
      window.clearInterval(interval);
    };
  }, []);

  return (
    <div className="jago-clock-pill" aria-live="off">
      <span className="jago-clock-dot" aria-hidden="true" />
      <span>{clockText}</span>
    </div>
  );
});

function formatHolderStamp(raw: string): string {
  const cleaned = raw
    .trim()
    .split("@")[0]
    .replace(/[^a-zA-Z0-9._-]/g, "")
    .toUpperCase();
  return cleaned ? `ID: ${cleaned.slice(0, 14)}` : "ID: MITRA JAGO";
}

export default function LoginPage() {
  const router = useRouter();
  const rigRef = useRef<HTMLDivElement | null>(null);
  const identifierRef = useRef<HTMLInputElement | null>(null);
  const canHoverRef = useRef(false);
  const rafRef = useRef<number | null>(null);

  const [flipped, setFlipped] = useState(false);
  const [shiftIdx, setShiftIdx] = useState<ShiftIndex>(0);
  const [pwaModalOpen, setPwaModalOpen] = useState(false);

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [maintenanceNotice, setMaintenanceNotice] = useState(false);
  const [resetNotice, setResetNotice] = useState(false);
  const [inactiveNotice, setInactiveNotice] = useState(false);

  useEffect(() => {
    canHoverRef.current = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    const timer = window.setTimeout(() => {
      setShiftIdx(getCurrentJakartaClock().activeShift);

      const params = new URLSearchParams(window.location.search);
      const isMaintenance = params.get("maintenance") === "1";
      const isReset = params.get("reset") === "1";
      const isInactive = params.get("error") === "inactive";
      const forceLogin = params.get("login") === "1";

      setMaintenanceNotice(isMaintenance);
      setResetNotice(isReset);
      setInactiveNotice(isInactive);

      const isStandalonePwa =
        window.matchMedia("(display-mode: standalone)").matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

      if (isStandalonePwa || isMaintenance || isReset || isInactive || forceLogin) {
        setFlipped(true);
      }
    }, 0);

    return () => {
      window.clearTimeout(timer);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  function resetBadgeTilt() {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (!rigRef.current) return;
    rigRef.current.style.setProperty("--rig-rz", "0deg");
    rigRef.current.style.setProperty("--rig-rx", "0deg");
    rigRef.current.style.setProperty("--rig-ry", "0deg");
  }

  function handleBadgePointerMove(event: MouseEvent<HTMLDivElement>) {
    if (!canHoverRef.current || flipped || !rigRef.current) return;
    const clientX = event.clientX;
    const clientY = event.clientY;

    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      if (!rigRef.current || flipped) return;
      const rect = rigRef.current.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = (clientX - rect.left) / rect.width;
      const y = (clientY - rect.top) / rect.height;

      rigRef.current.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`);
      rigRef.current.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
      rigRef.current.style.setProperty("--rig-rz", `${((x - 0.5) * -2.1).toFixed(2)}deg`);
      rigRef.current.style.setProperty("--rig-rx", `${((0.5 - y) * 4.8).toFixed(2)}deg`);
      rigRef.current.style.setProperty("--rig-ry", `${((x - 0.5) * 6.5).toFixed(2)}deg`);
    });
  }

  function flipToLogin() {
    resetBadgeTilt();
    setFlipped(true);
    window.setTimeout(() => {
      identifierRef.current?.focus();
    }, 360);
  }

  function flipToFront() {
    resetBadgeTilt();
    setFlipped(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    const supabase = createClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      // Keep legacy Employee ID login working for the existing dummy/Admin users.
      email: identifier.includes("@") ? identifier.trim().toLowerCase() : employeeIdToAuthEmail(identifier),
      password,
    });

    if (signInError) {
      setError("Email, Employee ID, atau password belum benar.");
      setLoading(false);
      return;
    }

    router.push("/");
    router.refresh();
  }

  const activeShift = SHIFTS[shiftIdx];

  return (
    <div className="jago-entry">
      {/* Subtle decorative contour lines (zero paint cost static SVG) */}
      <svg
        className="jago-entry-contour"
        width="500"
        height="400"
        viewBox="0 0 520 420"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="420" cy="360" r="210" stroke="#D8CBB8" strokeWidth="1" />
        <circle cx="420" cy="360" r="290" stroke="#DFD3C3" strokeWidth="1" strokeDasharray="4 6" />
        <circle cx="420" cy="360" r="370" stroke="#E5DACB" strokeWidth="1" />
      </svg>

      {/* Topbar */}
      <header className="jago-entry-topbar">
        <div className="jago-entry-topbar-inner">
          <div className="jago-entry-brand">
            <BrandMark light />
            <div className="jago-entry-brand-copy">
              <strong>JAGO CART</strong>
              <span>Depot Bekasi Selatan</span>
            </div>
          </div>

          <div className="jago-entry-actions">
            <button
              type="button"
              className="jago-pwa-btn"
              onClick={() => setPwaModalOpen(true)}
              aria-label="Panduan pasang alarm HP"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="6" y="2" width="12" height="20" rx="2" />
                <line x1="12" y1="18" x2="12.01" y2="18" />
              </svg>
              <span>Pasang Alarm HP</span>
            </button>
            <WibClockPill />
          </div>
        </div>
      </header>

      {/* Main Split Editorial & 3D ID Card Stage */}
      <main className="jago-entry-main">
        {/* Left: Warm Jago Coffee Editorial Story & Electric Cart Vector */}
        <section className="jago-story" aria-label="Informasi jadwal operasional Jago Cart">
          <div className="jago-roast-pill">Armada Harian · 140 Unit</div>

          <div>
            <h2 className="jago-story-title">
              Siap seduh &amp; keliling besok,
              <br />
              mulai dari satu kartu akses.
            </h2>
          </div>

          <p className="jago-story-lead">
            Portal resmi Jagoan Bekasi Selatan untuk konfirmasi cart pegangan harian, pinjam-pakai saat rekan libur, dan
            pemilihan unit sesi malam secara tertib.
          </p>

          <div className="jago-cart-showcase">
            <div className="jago-cart-showcase-top">
              {/* Hand-crafted minimalist vector of the Jago Electric Coffee Cart */}
              <svg
                className="jago-cart-svg"
                width="108"
                height="76"
                viewBox="0 0 120 84"
                fill="none"
                aria-hidden="true"
              >
                <line x1="6" y1="74" x2="114" y2="74" stroke="#C9BBA8" strokeWidth="1.5" strokeLinecap="round" />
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

              <div>
                <div className="jago-shift-eyebrow">{activeShift.eyebrow}</div>
                <div className="jago-shift-heading">{activeShift.heading}</div>
                <p className="jago-shift-copy">{activeShift.copy}</p>
              </div>
            </div>

            <div className="jago-shift-tabs" role="tablist" aria-label="Jadwal tiga sesi malam">
              {SHIFTS.map((item, idx) => {
                const selected = shiftIdx === idx;
                return (
                  <button
                    key={item.time}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className={selected ? "jago-shift-tab is-active" : "jago-shift-tab"}
                    onClick={() => setShiftIdx(idx as ShiftIndex)}
                  >
                    <span className="jago-shift-tab-time">{item.time}</span>
                    <span className="jago-shift-tab-label">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Hanging Physical 3D Jagoan ID Card */}
        <section className="jago-id-column" aria-label="Kartu akses login mitra">
          <div
            className="jago-id-scene"
            onMouseMove={handleBadgePointerMove}
            onMouseLeave={resetBadgeTilt}
          >
            <div ref={rigRef} className="jago-id-rig">
              {/* Physical Lanyard & Metal Clasp */}
              <div className="jago-lanyard" aria-hidden="true">
                <div className="jago-lanyard-strap">
                  <div className="jago-lanyard-stitch" />
                </div>
                <div className="jago-lanyard-bar" />
                <div className="jago-lanyard-clip" />
              </div>

              {/* 3D Flip Card */}
              <div className={flipped ? "jago-id-card-3d is-flipped" : "jago-id-card-3d"}>
                {/* ── FRONT FACE: Roasted Espresso Matte Badge ── */}
                <div className="jago-id-face jago-id-front" aria-hidden={flipped}>
                  <div className="jago-id-sheen" aria-hidden="true" />

                  <div>
                    <div className="jago-id-slot-wrap" aria-hidden="true">
                      <div className="jago-id-slot-dark" />
                    </div>

                    <div className="jago-id-front-head">
                      <div>
                        <div className="jago-id-eyebrow">Kartu Akses Mitra</div>
                        <div className="jago-id-pass-title">JAGOAN PASS</div>
                      </div>
                      <span className="jago-id-lot-chip">BKS · 01</span>
                    </div>

                    <div className="jago-id-spec-box">
                      <div className="jago-id-spec-row">
                        <span>Wilayah Operasional</span>
                        <strong>Bekasi Selatan</strong>
                      </div>
                      <div className="jago-id-spec-divider" />
                      <div className="jago-id-spec-row">
                        <span>Jadwal Sesi Regular</span>
                        <strong className="is-accent">18.00 – 21.00</strong>
                      </div>
                      <div className="jago-id-spec-row">
                        <span>Jadwal Sesi Daily</span>
                        <strong>21.30 – 23.00</strong>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="jago-id-barcode-row" aria-hidden="true">
                      <svg width="136" height="22" viewBox="0 0 136 22" fill="none">
                        <rect x="0" width="2" height="22" fill="#D5C7B8" />
                        <rect x="5" width="4" height="22" fill="#D5C7B8" />
                        <rect x="12" width="1.5" height="22" fill="#D5C7B8" />
                        <rect x="17" width="3" height="22" fill="#D5C7B8" />
                        <rect x="24" width="2" height="22" fill="#D5C7B8" />
                        <rect x="29" width="5" height="22" fill="#D5C7B8" />
                        <rect x="38" width="1.5" height="22" fill="#D5C7B8" />
                        <rect x="43" width="3" height="22" fill="#D5C7B8" />
                        <rect x="50" width="2" height="22" fill="#D5C7B8" />
                        <rect x="55" width="4" height="22" fill="#D5C7B8" />
                        <rect x="63" width="2" height="22" fill="#D5C7B8" />
                        <rect x="68" width="1.5" height="22" fill="#D5C7B8" />
                        <rect x="73" width="5" height="22" fill="#D5C7B8" />
                        <rect x="82" width="2" height="22" fill="#D5C7B8" />
                        <rect x="88" width="3" height="22" fill="#D5C7B8" />
                        <rect x="95" width="1.5" height="22" fill="#D5C7B8" />
                        <rect x="100" width="4" height="22" fill="#D5C7B8" />
                        <rect x="108" width="2" height="22" fill="#D5C7B8" />
                        <rect x="114" width="3" height="22" fill="#D5C7B8" />
                        <rect x="121" width="5" height="22" fill="#D5C7B8" />
                        <rect x="130" width="2" height="22" fill="#D5C7B8" />
                        <rect x="134" width="2" height="22" fill="#D5C7B8" />
                      </svg>
                      <span className="jago-id-lot-code">LOT-140</span>
                    </div>

                    <button type="button" className="jago-id-flip-btn" onClick={flipToLogin}>
                      <span>Putar Kartu untuk Masuk Akun</span>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <path d="M5 12h14M13 6l6 6-6 6" />
                      </svg>
                    </button>

                    <div className="jago-id-front-sub">
                      Jagoan baru? <Link href="/signup">Daftar Talenta ID</Link>
                    </div>
                  </div>
                </div>

                {/* ── BACK FACE: Warm Cream Matte PVC Login Form ── */}
                <div className="jago-id-face jago-id-back" aria-hidden={!flipped}>
                  <div>
                    <div className="jago-id-slot-wrap" aria-hidden="true">
                      <div className="jago-id-slot-light" />
                    </div>

                    <div className="jago-id-back-bar">
                      <button type="button" className="jago-id-return-btn" onClick={flipToFront}>
                        ← Balik Kartu
                      </button>
                      <span className="jago-id-holder-stamp">{formatHolderStamp(identifier)}</span>
                    </div>

                    <div className="jago-id-back-title">
                      <h1>Masuk ke Akun</h1>
                      <p>Ketik Email atau Employee ID kamu untuk membuka papan cart.</p>
                    </div>

                    {maintenanceNotice ? (
                      <p className="maintenance-notice" role="status">
                        Website sedang maintenance. Mohon bersabar yaa :)
                      </p>
                    ) : null}
                    {resetNotice ? (
                      <p className="maintenance-notice" role="status">
                        Password berhasil diubah. Silakan login kembali.
                      </p>
                    ) : null}
                    {inactiveNotice ? (
                      <p className="form-error" style={{ marginTop: 12 }} role="alert">
                        Akun ini sudah tidak aktif. Hubungi Admin depot jika membutuhkan bantuan.
                      </p>
                    ) : null}

                    <form onSubmit={handleSubmit} className="auth-form">
                      <label>
                        Email atau Employee ID
                        <input
                          ref={identifierRef}
                          value={identifier}
                          onChange={(event) => setIdentifier(event.target.value)}
                          placeholder="nama@email.com"
                          autoComplete="username"
                          required
                        />
                      </label>
                      <label>
                        Password
                        <PasswordInput
                          value={password}
                          onChange={(event) => setPassword(event.target.value)}
                          autoComplete="current-password"
                          required
                        />
                      </label>
                      {error ? <p className="form-error">{error}</p> : null}
                      <button type="submit" disabled={loading}>
                        {loading ? "Memproses..." : "Buka Papan Cart →"}
                      </button>
                    </form>
                  </div>

                  <div className="jago-id-back-links">
                    <Link href="/forgot-password">Lupa password?</Link>
                    <span>
                      Baru? <Link href="/signup">Daftar di sini</Link>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Lightweight Modal for Pasang Alarm HP */}
      {pwaModalOpen ? (
        <div
          className="jago-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Panduan pasang aplikasi dan alarm H-5 menit"
          onClick={() => setPwaModalOpen(false)}
        >
          <div className="jago-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="jago-modal-head">
              <strong>Pasang Aplikasi &amp; Alarm H-5 Menit</strong>
              <button type="button" className="jago-modal-close" onClick={() => setPwaModalOpen(false)}>
                Tutup
              </button>
            </div>
            <div className="jago-modal-steps">
              <div className="jago-modal-step-box">
                <strong>iPhone (wajib lewat Safari)</strong>
                Ketuk tombol Share di bilah bawah → pilih <em>Add to Home Screen</em> → buka dari ikon layar utama lalu
                aktifkan tombol Pengingat.
              </div>
              <div className="jago-modal-step-box">
                <strong>Android (lewat Google Chrome)</strong>
                Ketuk menu titik tiga di kanan atas → pilih <em>Install App / Tambahkan ke Layar Utama</em> → buka
                aplikasinya lalu aktifkan tombol Pengingat.
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
