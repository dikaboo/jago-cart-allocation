"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { DepotAnnouncement } from "@/app/lib/allocation";
import { broadcastRealtimeEvent } from "@/app/lib/realtime";

type Props = {
  announcement: DepotAnnouncement | null;
  demoMode?: boolean;
};

export function AdminAnnouncementPanel({ announcement, demoMode = false }: Props) {
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const [title, setTitle] = useState(announcement?.title ?? "");
  const [message, setMessage] = useState(announcement?.message ?? "");
  const [tone, setTone] = useState<"info" | "warning" | "urgent">(announcement?.tone ?? "info");
  const [sendPush, setSendPush] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (demoMode) {
      setFeedback({ type: "ok", text: "Mode preview: pengumuman berhasil disimulasikan." });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/announcements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, message, tone, sendPush }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        pushSent?: number;
        pushSkippedReason?: string | null;
      };
      if (!res.ok) {
        setFeedback({ type: "err", text: json.error ?? "Gagal menerbitkan pengumuman." });
        return;
      }

      const pushNote = sendPush
        ? json.pushSkippedReason === "VAPID_NOT_CONFIGURED"
          ? " (Push belum aktif karena VAPID key belum dipasang)."
          : ` · Push terkirim ke ${json.pushSent ?? 0} perangkat.`
        : ".";
      setFeedback({ type: "ok", text: `Pengumuman diterbitkan${pushNote}` });
      setExpanded(false);
      void broadcastRealtimeEvent("announcement_updated", { at: Date.now() });
      router.refresh();
    } catch {
      setFeedback({ type: "err", text: "Gagal terhubung ke server." });
    } finally {
      setBusy(false);
    }
  }

  async function handleClear() {
    if (demoMode) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/announcements", { method: "DELETE" });
      if (!res.ok) {
        setFeedback({ type: "err", text: "Gagal menonaktifkan pengumuman." });
        return;
      }
      setTitle("");
      setMessage("");
      setTone("info");
      setFeedback({ type: "ok", text: "Pengumuman aktif telah ditutup." });
      void broadcastRealtimeEvent("announcement_updated", { at: Date.now() });
      router.refresh();
    } catch {
      setFeedback({ type: "err", text: "Gagal terhubung ke server." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-announce-card" aria-label="Pengumuman Depot">
      <div className="admin-announce-head">
        <div>
          <span className="eyebrow" style={{ display: "block", marginBottom: 4 }}>
            BROADCAST DEPOT
          </span>
          <h3 style={{ margin: 0, fontSize: "1.02rem" }}>Pengumuman ke Semua Mitra</h3>
          <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.84rem" }}>
            Tampil sebagai banner di bagian atas layar seluruh Mitra + opsional Push Notification.
          </p>
        </div>

        <div className="admin-announce-head-actions">
          {announcement ? (
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={handleClear}
              style={{ fontSize: "0.82rem", padding: "8px 12px" }}
            >
              Tutup Banner
            </button>
          ) : null}
          <button
            type="button"
            className="btn-primary"
            disabled={busy}
            onClick={() => {
              setExpanded((prev) => !prev);
              setFeedback(null);
            }}
            style={{ fontSize: "0.82rem", padding: "8px 14px" }}
          >
            {expanded ? "Batal" : announcement ? "Ubah Pengumuman" : "Buat Pengumuman"}
          </button>
        </div>
      </div>

      {announcement && !expanded ? (
        <div className={`admin-announce-preview admin-announce-preview-${announcement.tone}`}>
          <span className="depot-announcement-pill">
            {announcement.tone === "urgent"
              ? "MENDESAK"
              : announcement.tone === "warning"
                ? "PERHATIAN"
                : "INFO DEPOT"}
          </span>
          <strong>{announcement.title}</strong>
          <p>{announcement.message}</p>
        </div>
      ) : null}

      {expanded ? (
        <form className="admin-announce-form" onSubmit={handlePublish}>
          <div className="admin-announce-grid">
            <label className="field">
              <span>Judul Pengumuman</span>
              <input
                type="text"
                required
                maxLength={120}
                placeholder="Contoh: Apel Pagi Besok Jam 06.30 WIB"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={busy}
              />
            </label>

            <label className="field">
              <span>Tingkat Prioritas</span>
              <select
                value={tone}
                onChange={(e) => setTone(e.target.value as "info" | "warning" | "urgent")}
                disabled={busy}
              >
                <option value="info">Info Depot (Normal)</option>
                <option value="warning">Perhatian (Kuning)</option>
                <option value="urgent">Mendesak (Merah Jago)</option>
              </select>
            </label>
          </div>

          <label className="field">
            <span>Isi Pesan</span>
            <textarea
              rows={3}
              required
              maxLength={600}
              placeholder="Tulis informasi singkat & jelas untuk seluruh mitra Depot Bekasi Selatan..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              disabled={busy}
            />
          </label>

          <div className="admin-announce-footer">
            <label className="admin-announce-checkbox">
              <input
                type="checkbox"
                checked={sendPush}
                onChange={(e) => setSendPush(e.target.checked)}
                disabled={busy}
              />
              <span>Kirim juga sebagai Push Notification ke HP semua Mitra</span>
            </label>

            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? "Menerbitkan..." : "Terbitkan Sekarang"}
            </button>
          </div>
        </form>
      ) : null}

      {feedback ? (
        <p
          className={feedback.type === "err" ? "error-banner" : "admin-announce-ok"}
          style={{ marginTop: 12, marginBottom: 0 }}
        >
          {feedback.text}
        </p>
      ) : null}
    </section>
  );
}
