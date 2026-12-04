"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/app/components/confirm-dialog";
import { PushReminderBanner } from "@/app/components/push-reminder-banner";
import { Toast } from "@/app/components/toast";
import { formatJakartaTime } from "@/app/lib/allocation";
import { broadcastRealtimeEvent } from "@/app/lib/realtime";
import styles from "./admin-preview.module.css";

type CycleAction =
  | "OPEN_REGULAR_NOW"
  | "OPEN_DAILY_NOW"
  | "CLOSE_NOW"
  | "RESTORE_NORMAL"
  | "RESET_NOW"
  | "SET_CUSTOM_WINDOW";

type Cycle = {
  id: string;
  allocation_date?: string;
  regular_start: string;
  regular_end: string;
  daily_start: string;
  daily_end: string;
  finalization_time?: string;
};

type Props = {
  cycle: Cycle | null;
  phaseLabel: string;
  allocationDateLabel?: string;
  openReplacementCount?: number;
  demoMode?: boolean;
  onDemoUpdateCycle?: (next: {
    regular_start: string;
    regular_end: string;
    daily_start: string;
    daily_end: string;
    finalization_time: string;
  }) => void;
};

type WindowForm = {
  regularStart: string;
  regularEnd: string;
  dailyStart: string;
  dailyEnd: string;
};

const actions: Array<{ action: CycleAction; label: string; className?: string; confirmation: string }> = [
  {
    action: "OPEN_REGULAR_NOW",
    label: "Buka Regular (30 menit)",
    confirmation: "Buka jendela pemilihan Regular sekarang selama 30 menit?",
  },
  {
    action: "OPEN_DAILY_NOW",
    label: "Buka Daily (30 menit)",
    confirmation: "Buka jendela pemilihan Daily sekarang selama 30 menit?",
  },
  {
    action: "RESTORE_NORMAL",
    label: "Kembalikan jadwal normal",
    className: "admin-action-muted",
    confirmation: "Kembalikan ke jadwal normal 18.00–21.00 WIB (Regular) dan 21.30–23.00 WIB (Daily)?",
  },
  {
    action: "CLOSE_NOW",
    label: "Tutup alokasi sekarang",
    className: "admin-action-danger",
    confirmation: "Tutup seluruh sesi alokasi sekarang? Mitra tidak dapat memilih cart setelah ditutup.",
  },
  {
    action: "RESET_NOW",
    label: "Reset semua pilihan cart",
    className: "admin-action-danger",
    confirmation: "Kosongkan seluruh pilihan cart pada siklus ini agar mitra dapat memilih ulang?",
  },
];

export function AdminCycleControls({
  cycle,
  phaseLabel,
  allocationDateLabel,
  openReplacementCount = 0,
  demoMode = false,
  onDemoUpdateCycle,
}: Props) {
  const router = useRouter();
  const [busyAction, setBusyAction] = useState<CycleAction | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{ type: "success" | "error"; title: string; message: string } | null>(null);
  const [confirmation, setConfirmation] = useState<{
    title: string;
    message: string;
    action: CycleAction;
    danger?: boolean;
  } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  const [form, setForm] = useState<WindowForm>(() => ({
    regularStart: cycle ? toDatetimeLocal(cycle.regular_start) : "",
    regularEnd: cycle ? toDatetimeLocal(cycle.regular_end) : "",
    dailyStart: cycle ? toDatetimeLocal(cycle.daily_start) : "",
    dailyEnd: cycle ? toDatetimeLocal(cycle.daily_end) : "",
  }));

  // Compute live replacement window preview from cycle rules:
  // starts at regularEnd, max 30 minutes, capped by finalization (dailyEnd on custom save)
  const replacementPreview = useMemo(() => {
    if (!form.regularEnd || !form.dailyEnd) return null;
    const regEndMs = Date.parse(toJakartaIso(form.regularEnd));
    const finMs = Date.parse(toJakartaIso(form.dailyEnd));
    if (Number.isNaN(regEndMs) || Number.isNaN(finMs) || finMs <= regEndMs) return null;
    const replEndMs = Math.min(regEndMs + 30 * 60_000, finMs);
    return {
      startWib: formatJakartaTime(new Date(regEndMs).toISOString()),
      endWib: formatJakartaTime(new Date(replEndMs).toISOString()),
    };
  }, [form.dailyEnd, form.regularEnd]);

  const currentReplEndIso = useMemo(() => {
    if (!cycle) return null;
    const regEndMs = Date.parse(cycle.regular_end);
    const finMs = Date.parse(cycle.finalization_time ?? cycle.daily_end);
    return new Date(Math.min(regEndMs + 30 * 60_000, finMs)).toISOString();
  }, [cycle]);

  function runAction(item: (typeof actions)[number]) {
    if (!cycle || busyAction) return;
    setConfirmation({
      title: item.label,
      message: item.confirmation,
      action: item.action,
      danger: item.className === "admin-action-danger",
    });
  }

  async function confirmAction() {
    if (!cycle || !confirmation) return;
    const action = confirmation.action;
    setConfirmation(null);

    setBusyAction(action);
    setError("");

    try {
      const response = await fetch("/api/admin/cycles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId: cycle.id, action }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Jadwal alokasi gagal diperbarui.";
        setError(message);
        setToast({ type: "error", title: "Gagal memperbarui jadwal", message });
        return;
      }
      await broadcastRealtimeEvent("cycle_updated", { cycleId: cycle.id });
      router.refresh();
      setToast({
        type: "success",
        title: "Jadwal diperbarui",
        message: `${actions.find((item) => item.action === action)?.label ?? "Pengaturan jadwal"} berhasil diterapkan.`,
      });
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "Gagal memperbarui jadwal", message });
    } finally {
      setBusyAction(null);
    }
  }

  function requestSaveCustomWindow() {
    if (!cycle || busyAction) return;
    if (!form.regularStart || !form.regularEnd || !form.dailyStart || !form.dailyEnd) {
      setError("Seluruh jam mulai dan berakhir wajib diisi.");
      return;
    }

    const impactNote =
      replacementPreview && openReplacementCount > 0
        ? ` ${openReplacementCount} sesi replacement terbuka akan mengikuti jadwal baru: ${replacementPreview.startWib}–${replacementPreview.endWib} WIB.`
        : "";

    setConfirmation({
      title: "Simpan jadwal sesi baru?",
      message: `Perubahan waktu Regular dan Daily akan langsung berlaku untuk siklus ini.${impactNote}`,
      action: "SET_CUSTOM_WINDOW",
    });
  }

  async function saveConfirmedCustomWindow() {
    if (!cycle) return;
    setConfirmation(null);

    if (demoMode && onDemoUpdateCycle) {
      const nextSchedule = {
        regular_start: toJakartaIso(form.regularStart),
        regular_end: toJakartaIso(form.regularEnd),
        daily_start: toJakartaIso(form.dailyStart),
        daily_end: toJakartaIso(form.dailyEnd),
        finalization_time: toJakartaIso(form.dailyEnd),
      };
      onDemoUpdateCycle(nextSchedule);
      setEditOpen(false);
      setToast({
        type: "success",
        title: "Jadwal simulasi tersimpan!",
        message: "Mesin pengingat H-5 menit sekarang memantau jadwal baru ini secara real-time.",
      });
      return;
    }

    setBusyAction("SET_CUSTOM_WINDOW");
    setError("");

    try {
      const response = await fetch("/api/admin/cycles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cycleId: cycle.id,
          action: "SET_CUSTOM_WINDOW",
          regularStart: toJakartaIso(form.regularStart),
          regularEnd: toJakartaIso(form.regularEnd),
          dailyStart: toJakartaIso(form.dailyStart),
          dailyEnd: toJakartaIso(form.dailyEnd),
        }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Jadwal kustom gagal disimpan.";
        setError(message);
        setToast({ type: "error", title: "Gagal menyimpan jadwal", message });
        return;
      }
      await broadcastRealtimeEvent("cycle_updated", { cycleId: cycle.id });
      router.refresh();
      setEditOpen(false);
      setToast({
        type: "success",
        title: "Jadwal sesi tersimpan",
        message: "Waktu Regular, Replacement, dan Daily telah diperbarui sesuai data tersimpan.",
      });
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "Gagal menyimpan jadwal", message });
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="admin-cycle-controls" style={{ marginBottom: 0 }}>
      {toast ? <Toast {...toast} onClose={closeToast} /> : null}

      <div className={styles.cardHead}>
        <div>
          {allocationDateLabel ? (
            <p className={styles.dateMeta} style={{ marginBottom: 2 }}>
              Tanggal alokasi: <strong>{allocationDateLabel}</strong>
            </p>
          ) : null}
          <h3 className={styles.cardTitle}>Ringkasan Jadwal Siklus (WIB)</h3>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span className="badge badge-green">{phaseLabel}</span>
          {cycle ? (
            <button
              type="button"
              className={editOpen ? "btn-secondary" : "btn-primary"}
              onClick={() => {
                setEditOpen((open) => !open);
                setError("");
              }}
            >
              {editOpen ? "Tutup formulir" : "Ubah jadwal"}
            </button>
          ) : null}
        </div>
      </div>

      {cycle ? (
        <dl className={styles.scheduleRows} style={{ marginBottom: 18 }}>
          <div className={styles.scheduleRow}>
            <dt>Sesi Regular</dt>
            <dd>
              {formatJakartaTime(cycle.regular_start)}–{formatJakartaTime(cycle.regular_end)} WIB
            </dd>
          </div>
          <div className={styles.scheduleRow}>
            <dt>Jendela Replacement (otomatis maks. 30 mnt)</dt>
            <dd>
              {formatJakartaTime(cycle.regular_end)}–
              {currentReplEndIso ? formatJakartaTime(currentReplEndIso) : formatJakartaTime(cycle.daily_start)} WIB
            </dd>
          </div>
          <div className={styles.scheduleRow}>
            <dt>Sesi Daily</dt>
            <dd>
              {formatJakartaTime(cycle.daily_start)}–{formatJakartaTime(cycle.daily_end)} WIB
            </dd>
          </div>
          <div className={styles.scheduleRow}>
            <dt>Batas Finalisasi</dt>
            <dd>{formatJakartaTime(cycle.finalization_time ?? cycle.daily_end)} WIB</dd>
          </div>
        </dl>
      ) : (
        <p className="muted">Belum ada siklus alokasi aktif saat ini.</p>
      )}

      {editOpen && cycle ? (
        <div className="custom-window-box" style={{ marginTop: 0, marginBottom: 18 }}>
          <p className="custom-window-title">Atur jam sesi kustom (WIB)</p>
          <div className="custom-window-grid">
            <label>
              Regular mulai
              <input
                disabled={busyAction !== null}
                onChange={(e) => setForm((cur) => ({ ...cur, regularStart: e.target.value }))}
                type="datetime-local"
                value={form.regularStart}
              />
            </label>
            <label>
              Regular selesai
              <input
                disabled={busyAction !== null}
                onChange={(e) => setForm((cur) => ({ ...cur, regularEnd: e.target.value }))}
                type="datetime-local"
                value={form.regularEnd}
              />
            </label>
            <label>
              Daily mulai
              <input
                disabled={busyAction !== null}
                onChange={(e) => setForm((cur) => ({ ...cur, dailyStart: e.target.value }))}
                type="datetime-local"
                value={form.dailyStart}
              />
            </label>
            <label>
              Daily selesai / Finalisasi
              <input
                disabled={busyAction !== null}
                onChange={(e) => setForm((cur) => ({ ...cur, dailyEnd: e.target.value }))}
                type="datetime-local"
                value={form.dailyEnd}
              />
            </label>
          </div>

          {replacementPreview ? (
            <div className={styles.impactAlert} role="status">
              {openReplacementCount > 0 ? (
                <>
                  <strong>Dampak pada replacement terbuka ({openReplacementCount} sesi):</strong> Replacement terbuka
                  akan mengikuti jadwal baru:{" "}
                  <strong className="tabular">
                    {replacementPreview.startWib}–{replacementPreview.endWib} WIB
                  </strong>
                  . Sesi yang sudah selesai tetap menyimpan jam historisnya.
                </>
              ) : (
                <>
                  <strong>Aturan jendela replacement:</strong> Bila ada sesi replacement terbuka, waktunya otomatis
                  mengikuti jadwal baru{" "}
                  <strong className="tabular">
                    {replacementPreview.startWib}–{replacementPreview.endWib} WIB
                  </strong>{" "}
                  (mulai di akhir Regular, maks. 30 menit, dibatasi finalisasi).
                </>
              )}
            </div>
          ) : null}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button type="button" className="btn-secondary" onClick={() => setEditOpen(false)} disabled={busyAction !== null}>
              Batal
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={busyAction !== null}
              onClick={requestSaveCustomWindow}
            >
              {busyAction === "SET_CUSTOM_WINDOW" ? "Menyimpan..." : "Simpan jadwal"}
            </button>
          </div>
        </div>
      ) : null}

      <PushReminderBanner role="ADMIN" compact demoMode={demoMode} />

      <div className="window-actions">
        {actions.slice(0, 2).map((item) => (
          <button
            className="window-action admin-action-muted"
            disabled={!cycle || busyAction !== null}
            key={item.action}
            onClick={() => runAction(item)}
            type="button"
          >
            {busyAction === item.action ? "Memproses..." : item.label}
          </button>
        ))}
      </div>

      <details className="advanced-window-settings">
        <summary>
          <span>Tindakan darurat & reset siklus</span>
          <small>Tutup paksa / kembalikan jadwal normal</small>
        </summary>
        <div className="advanced-window-content">
          <div className="window-actions window-actions-secondary">
            {actions.slice(2).map((item) => (
              <button
                className={`window-action ${item.className ?? ""}`}
                disabled={!cycle || busyAction !== null}
                key={item.action}
                onClick={() => runAction(item)}
                type="button"
              >
                {busyAction === item.action ? "Memproses..." : item.label}
              </button>
            ))}
          </div>
        </div>
      </details>

      {error ? (
        <p className="form-error allocation-error" style={{ marginTop: 12, marginBottom: 0 }}>
          {error}
        </p>
      ) : null}

      <ConfirmDialog
        open={confirmation !== null}
        title={confirmation?.title ?? "Konfirmasi"}
        message={confirmation?.message ?? ""}
        confirmLabel={confirmation?.action === "SET_CUSTOM_WINDOW" ? "Simpan jadwal" : "Lanjutkan"}
        danger={confirmation?.danger}
        onCancel={() => setConfirmation(null)}
        onConfirm={() =>
          void (confirmation?.action === "SET_CUSTOM_WINDOW" ? saveConfirmedCustomWindow() : confirmAction())
        }
      />
    </div>
  );
}

function toDatetimeLocal(value: string) {
  const date = new Date(value);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}

function toJakartaIso(value: string) {
  return new Date(`${value}:00+07:00`).toISOString();
}
