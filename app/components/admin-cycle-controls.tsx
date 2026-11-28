"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/app/components/confirm-dialog";
import { Toast } from "@/app/components/toast";
import { broadcastRealtimeEvent } from "@/app/lib/realtime";

type CycleAction = "OPEN_REGULAR_NOW" | "OPEN_DAILY_NOW" | "CLOSE_NOW" | "RESTORE_NORMAL" | "RESET_NOW" | "SET_CUSTOM_WINDOW";

type Cycle = {
  id: string;
  regular_start: string;
  regular_end: string;
  daily_start: string;
  daily_end: string;
};

type Props = {
  cycle: Cycle | null;
  phaseLabel: string;
};

type WindowForm = {
  regularStart: string;
  regularEnd: string;
  dailyStart: string;
  dailyEnd: string;
};

const actions: Array<{ action: CycleAction; label: string; className?: string; confirmation: string }> = [
  { action: "OPEN_REGULAR_NOW", label: "Open Regular", confirmation: "Buka window Regular sekarang selama 30 menit?" },
  { action: "OPEN_DAILY_NOW", label: "Open Daily", confirmation: "Buka window Daily sekarang selama 30 menit?" },
  { action: "CLOSE_NOW", label: "Tutup allocation", className: "admin-action-danger", confirmation: "Tutup allocation sekarang? User tidak bisa memilih cart setelah ini." },
  { action: "RESET_NOW", label: "Reset pilihan", className: "admin-action-danger", confirmation: "Reset allocation sekarang? Semua pilihan cart di cycle ini akan dikosongkan dan user bisa memilih ulang." },
  { action: "RESTORE_NORMAL", label: "Jadwal normal", className: "admin-action-muted", confirmation: "Kembalikan ke jadwal normal 20:00–22:00 Regular dan 22:00–23:00 Daily?" },
];

const primaryActions = actions.slice(0, 2);
const advancedActions = actions.slice(2);

export function AdminCycleControls({ cycle, phaseLabel }: Props) {
  const router = useRouter();
  const [busyAction, setBusyAction] = useState<CycleAction | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{ type: "success" | "error"; title: string; message: string } | null>(null);
  const [confirmation, setConfirmation] = useState<{ title: string; message: string; action: CycleAction; danger?: boolean } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  const [form, setForm] = useState<WindowForm>(() => ({
    regularStart: cycle ? toDatetimeLocal(cycle.regular_start) : "",
    regularEnd: cycle ? toDatetimeLocal(cycle.regular_end) : "",
    dailyStart: cycle ? toDatetimeLocal(cycle.daily_start) : "",
    dailyEnd: cycle ? toDatetimeLocal(cycle.daily_end) : "",
  }));

  function runAction(item: typeof actions[number]) {
    if (!cycle || busyAction) return;
    setConfirmation({ title: item.label, message: item.confirmation, action: item.action, danger: item.className === "admin-action-danger" });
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
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Window allocation gagal diubah.";
        setError(message);
        setToast({ type: "error", title: "Aksi gagal", message });
        return;
      }
      await broadcastRealtimeEvent("cycle_updated", { cycleId: cycle.id });
      setToast({ type: "success", title: "Aksi berhasil", message: `${actions.find((item) => item.action === action)?.label ?? "Window allocation"} berhasil.` });
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "Aksi gagal", message });
    } finally {
      setBusyAction(null);
    }
  }

  async function saveCustomWindow() {
    if (!cycle || busyAction) return;
    if (!form.regularStart || !form.regularEnd || !form.dailyStart || !form.dailyEnd) {
      setError("Semua waktu window wajib diisi.");
      return;
    }

    setConfirmation({ title: "Simpan custom window", message: "Simpan pengaturan waktu Regular dan Daily ini?", action: "SET_CUSTOM_WINDOW" });
  }

  async function saveConfirmedCustomWindow() {
    if (!cycle) return;
    setConfirmation(null);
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
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Custom window gagal disimpan.";
        setError(message);
        setToast({ type: "error", title: "Custom window gagal", message });
        return;
      }
      await broadcastRealtimeEvent("cycle_updated", { cycleId: cycle.id });
      setToast({ type: "success", title: "Custom window tersimpan", message: "Jadwal allocation berhasil diperbarui." });
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "Aksi gagal", message });
    } finally {
      setBusyAction(null);
    }
  }

  function renderActionButton(item: typeof actions[number]) {
    return (
      <button
        className={`window-action ${item.className ?? ""}`}
        disabled={!cycle || busyAction !== null}
        key={item.action}
        onClick={() => runAction(item)}
        type="button"
      >
        {busyAction === item.action ? "Memproses..." : item.label}
      </button>
    );
  }

  return (
    <div className="admin-cycle-controls">
      {toast ? <Toast {...toast} onClose={closeToast} /> : null}
      <div className="admin-section-heading">
        <div>
          <p className="eyebrow">WINDOW CONTROL</p>
          <h3>Manual allocation</h3>
        </div>
        <span className="badge">{phaseLabel}</span>
      </div>
      <div className="window-actions window-actions-primary">
        {primaryActions.map(renderActionButton)}
      </div>
      <details className="advanced-window-settings">
        <summary>
          <span>Pengaturan lanjutan</span>
          <small>Tutup, reset, jadwal normal, dan custom window</small>
        </summary>
        <div className="advanced-window-content">
          <div className="window-actions window-actions-secondary">
            {advancedActions.map(renderActionButton)}
          </div>
          <div className="custom-window-box">
            <p className="custom-window-title">Custom window (WIB)</p>
            <div className="custom-window-grid">
              <label>Regular mulai<input type="datetime-local" value={form.regularStart} onChange={(event) => setForm({ ...form, regularStart: event.target.value })} /></label>
              <label>Regular selesai<input type="datetime-local" value={form.regularEnd} onChange={(event) => setForm({ ...form, regularEnd: event.target.value })} /></label>
              <label>Daily mulai<input type="datetime-local" value={form.dailyStart} onChange={(event) => setForm({ ...form, dailyStart: event.target.value })} /></label>
              <label>Daily selesai<input type="datetime-local" value={form.dailyEnd} onChange={(event) => setForm({ ...form, dailyEnd: event.target.value })} /></label>
            </div>
            <button className="window-action" disabled={!cycle || busyAction !== null} onClick={saveCustomWindow} type="button">
              {busyAction === "SET_CUSTOM_WINDOW" ? "Menyimpan..." : "Simpan custom window"}
            </button>
          </div>
        </div>
      </details>
      {error ? <p className="form-error allocation-error">{error}</p> : null}
      <ConfirmDialog
        open={confirmation !== null}
        title={confirmation?.title ?? "Konfirmasi"}
        message={confirmation?.message ?? "Lanjutkan aksi ini?"}
        danger={confirmation?.danger}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => void (confirmation?.action === "SET_CUSTOM_WINDOW" ? saveConfirmedCustomWindow() : confirmAction())}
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
    hourCycle: "h23",
  }).formatToParts(date).reduce<Record<string, string>>((result, part) => {
    result[part.type] = part.value;
    return result;
  }, {});
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function toJakartaIso(value: string) {
  return new Date(`${value}:00+07:00`).toISOString();
}
