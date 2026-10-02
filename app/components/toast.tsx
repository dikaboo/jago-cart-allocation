"use client";

import { useEffect } from "react";

export type ToastType = "success" | "error";

type Props = {
  type: ToastType;
  title: string;
  message: string;
  onClose: () => void;
};

export function Toast({ type, title, message, onClose }: Props) {
  useEffect(() => {
    const timeout = window.setTimeout(onClose, 5000);
    return () => window.clearTimeout(timeout);
  }, [onClose]);

  return (
    <div className={`toast toast-${type}`} role={type === "error" ? "alert" : "status"} aria-live={type === "error" ? "assertive" : "polite"}>
      <span className="toast-icon" aria-hidden="true">{type === "success" ? "✓" : "!"}</span>
      <div className="toast-content">
        <strong>{title}</strong>
        <span>{message}</span>
      </div>
      <button className="toast-close" onClick={onClose} type="button" aria-label="Tutup notifikasi">×</button>
    </div>
  );
}
