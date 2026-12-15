"use client";

import { useCallback, useEffect, useState } from "react";
import { Toast } from "./toast";

type Props = {
  role: "REGULAR" | "DAILY" | "ADMIN";
  demoMode?: boolean;
  compact?: boolean;
};

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function PushReminderBanner({ role, demoMode = false, compact = false }: Props) {
  const [ready, setReady] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [needsIosInstall, setNeedsIosInstall] = useState(false);
  const [supported, setSupported] = useState(true);
  const [subscribed, setSubscribed] = useState(false);
  const [swError, setSwError] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; title: string; message: string } | null>(null);

  const closeToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      const ua = window.navigator.userAgent || "";
      const isIos =
        /iPad|iPhone|iPod/.test(ua) ||
        (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
      const isStandalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);

      if (isIos && !isStandalone) {
        if (!cancelled) {
          setNeedsIosInstall(true);
          setConfigured(true);
          setReady(true);
        }
        return;
      }

      const hasPushSupport =
        "serviceWorker" in window.navigator &&
        "PushManager" in window &&
        "Notification" in window;

      if (demoMode) {
        if (!cancelled) {
          setSupported(true);
          setConfigured(true);
          setSubscribed(window.localStorage.getItem("jago_demo_push_enabled") === "1");
          setPermissionDenied("Notification" in window && Notification.permission === "denied");
          setReady(true);
        }
        return;
      }

      try {
        const res = await fetch("/api/push/subscribe");
        const data = (await res.json()) as {
          configured?: boolean;
          publicKey?: string | null;
          dbReady?: boolean;
        };

        if (!data.configured || !data.publicKey) {
          if (!cancelled) {
            setConfigured(false);
            setReady(true);
          }
          return;
        }

        if (data.dbReady === false) {
          if (!cancelled) {
            setConfigured(true);
            setPublicKey(data.publicKey);
            setSwError(
              "Tabel push_subscriptions belum aktif di database Supabase ini. Jalankan kotak SQL Tabel Notif pada SQL Editor project Supabase Testing kamu, lalu muat ulang halaman.",
            );
            setReady(true);
          }
          return;
        }

        if (!hasPushSupport) {
          if (!cancelled) {
            setConfigured(true);
            setSupported(false);
            setSwError(
              "Fitur notifikasi belum aktif di ikon ini. Matikan Vercel Authentication pada menu Deployment Protection di Vercel, hapus ikon Jago Cart lama di Home Screen, lalu pilih Tambah ke Layar Utama ulang dari Safari.",
            );
            setReady(true);
          }
          return;
        }

        setPermissionDenied(Notification.permission === "denied");

        if (!cancelled) {
          setConfigured(true);
          setPublicKey(data.publicKey);
        }

        try {
          const registration = await window.navigator.serviceWorker.register("/sw.js");
          const existingSub = await registration.pushManager.getSubscription();
          if (!cancelled) {
            setSubscribed(Boolean(existingSub));
          }
        } catch {
          if (!cancelled) {
            setSwError(
              "Service Worker belum dapat dimuat (pastikan Vercel Authentication pada menu Deployment Protection sudah dimatikan, lalu pasang ulang ke Home Screen).",
            );
          }
        }

        if (!cancelled) {
          setReady(true);
        }
      } catch {
        if (!cancelled) {
          setConfigured(false);
          setReady(true);
        }
      }
    }

    void init();
    return () => {
      cancelled = true;
    };
  }, [demoMode]);

  async function enableNotifications() {
    if (busy) return;
    setBusy(true);

    try {
      if (demoMode) {
        if ("Notification" in window && Notification.permission === "default") {
          const perm = await Notification.requestPermission();
          if (perm === "denied") {
            setPermissionDenied(true);
            setToast({
              type: "error",
              title: "Izin notifikasi ditolak browser",
              message: "Ubah izin notifikasi di pengaturan browser untuk mencoba bunyi notifikasi.",
            });
            return;
          }
        }
        window.localStorage.setItem("jago_demo_push_enabled", "1");
        setSubscribed(true);
        setToast({
          type: "success",
          title: "Pengingat H-5 menit diaktifkan (Demo)",
          message: "Klik tombol 'Tes Notif' di sebelah kanan untuk mencoba contoh notifikasi!",
        });
        return;
      }

      if (!publicKey) return;

      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setPermissionDenied(permission === "denied");
        setToast({
          type: "error",
          title: "Izin notifikasi belum diberikan",
          message: "Izinkan notifikasi pada browser agar pengingat 5 menit sebelum sesi dapat berbunyi.",
        });
        return;
      }

      const registration = await window.navigator.serviceWorker.register("/sw.js");
      await window.navigator.serviceWorker.ready;

      let sub = await registration.pushManager.getSubscription();
      if (!sub) {
        sub = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      }

      const json = sub.toJSON();
      const response = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: json.keys,
        }),
      });

      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setToast({
          type: "error",
          title: "Gagal mengaktifkan pengingat",
          message: result.error ?? "Coba ulangi beberapa saat lagi.",
        });
        return;
      }

      setSubscribed(true);
      setToast({
        type: "success",
        title: "Pengingat sesi aktif!",
        message: "HP/perangkat ini akan otomatis berbunyi 5 menit sebelum sesi buka dan 5 menit sebelum tutup.",
      });
    } catch {
      setToast({
        type: "error",
        title: "Gagal mengaktifkan notifikasi",
        message: "Pastikan browser mendukung Web Push lalu coba lagi.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function disableNotifications() {
    if (busy) return;
    setBusy(true);

    try {
      if (demoMode) {
        window.localStorage.removeItem("jago_demo_push_enabled");
        setSubscribed(false);
        setToast({
          type: "success",
          title: "Pengingat dinonaktifkan (Demo)",
          message: "Simulasi pengingat sesi dimatikan.",
        });
        return;
      }

      const registration = await window.navigator.serviceWorker.getRegistration();
      const sub = await registration?.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint }),
        });
      }

      setSubscribed(false);
      setToast({
        type: "success",
        title: "Pengingat dimatikan",
        message: "Perangkat ini tidak akan menerima notifikasi sesi lagi.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function sendTestNotification() {
    if (busy) return;
    setBusy(true);

    try {
      if (demoMode) {
        const sampleTitle =
          role === "ADMIN"
            ? "Sesi Regular dibuka 5 menit lagi"
            : `Sesi ${role === "DAILY" ? "Daily" : "Regular"} dibuka 5 menit lagi`;
        const sampleBody =
          "Pemilihan cart mengikuti jadwal terbaru (mis. 18.00 WIB → notif bunyi 17.55 WIB). Siap-siap pilih unit!";

        if ("Notification" in window && Notification.permission === "granted") {
          const reg = await window.navigator.serviceWorker?.register("/sw.js").catch(() => null);
          if (reg && "showNotification" in reg) {
            await reg.showNotification(sampleTitle, {
              body: sampleBody,
              icon: "/pwa-icon?size=192",
              tag: "jago-demo-test",
            });
          } else {
            new Notification(sampleTitle, { body: sampleBody });
          }
        }

        setToast({
          type: "success",
          title: sampleTitle,
          message: sampleBody,
        });
        return;
      }

      const response = await fetch("/api/push/test", { method: "POST" });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setToast({
          type: "error",
          title: "Tes notifikasi gagal",
          message: result.error ?? "Coba aktifkan ulang pengingat.",
        });
        return;
      }

      setToast({
        type: "success",
        title: "Tes notifikasi dikirim!",
        message: "Cek notifikasi yang baru masuk di layar perangkat kamu.",
      });
    } catch {
      setToast({
        type: "error",
        title: "Gagal mengirim tes notifikasi",
        message: "Periksa koneksi lalu ulangi.",
      });
    } finally {
      setBusy(false);
    }
  }

  if (!ready || !configured) return null;

  const roleHint =
    role === "ADMIN"
      ? "Mitra Regular, Replacement, dan Daily otomatis menerima pengingat H-5 menit mengikuti jam terbaru yang kamu simpan."
      : `Berbunyi otomatis 5 menit sebelum sesi ${role === "DAILY" ? "Daily" : "Regular"} (atau Replacement) dibuka, dan 5 menit sebelum ditutup bila kamu belum pilih cart.`;

  return (
    <div className={`push-banner ${compact ? "push-banner-compact" : ""}`}>
      {toast ? <Toast {...toast} onClose={closeToast} /> : null}

      <div className="push-banner-info">
        <span className="push-banner-icon" aria-hidden="true">
          🔔
        </span>
        <div>
          <div className="push-banner-title-row">
            <strong>Pengingat Sesi Otomatis (H-5 Menit)</strong>
            {subscribed ? <span className="badge badge-green">✓ Aktif di perangkat ini</span> : null}
          </div>
          {needsIosInstall ? (
            <p className="muted" style={{ margin: "4px 0 0" }}>
              Khusus iPhone/iPad: ketuk ikon <strong>Share (↑)</strong> di Safari lalu pilih{" "}
              <strong>&ldquo;Tambah ke Layar Utama&rdquo; (Add to Home Screen)</strong>, kemudian buka Jago Cart dari
              layar utama untuk mengaktifkan bunyi pengingat.
            </p>
          ) : swError ? (
            <p className="muted" style={{ margin: "4px 0 0", color: "var(--status-wait-text)" }}>
              {swError}
            </p>
          ) : permissionDenied ? (
            <p className="muted" style={{ margin: "4px 0 0", color: "var(--status-danger-text)" }}>
              Izin notifikasi diblokir di pengaturan browser ini. Izinkan kembali melalui ikon gembok di bar alamat
              browser.
            </p>
          ) : (
            <p className="muted" style={{ margin: "3px 0 0" }}>
              {roleHint}
            </p>
          )}
        </div>
      </div>

      {!needsIosInstall && !permissionDenied && supported && !swError ? (
        <div className="push-banner-actions">
          {subscribed ? (
            <>
              {role === "ADMIN" || demoMode ? (
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => void sendTestNotification()}>
                  {busy ? "Mengirim..." : "Tes notif"}
                </button>
              ) : null}
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => void disableNotifications()}>
                Matikan
              </button>
            </>
          ) : (
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void enableNotifications()}>
              {busy ? "Mengaktifkan..." : "Aktifkan pengingat"}
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
