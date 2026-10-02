"use client";

import { InputHTMLAttributes, useState } from "react";

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

export function PasswordInput({ className, ...props }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="password-field">
      <input {...props} className={className} type={visible ? "text" : "password"} />
      <button
        className="password-toggle"
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? "Sembunyikan password" : "Lihat password"}
        aria-pressed={visible}
        title={visible ? "Sembunyikan password" : "Lihat password"}
      >
        {visible ? (
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M3 3l18 18" />
            <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
            <path d="M9.9 5.1A10.8 10.8 0 0 1 12 4.9c5 0 8.8 4.5 9.9 7.1a11.5 11.5 0 0 1-3.1 4.1" />
            <path d="M6.2 6.2A11.8 11.8 0 0 0 2.1 12c1.1 2.6 4.9 7.1 9.9 7.1 1 0 2-.2 2.9-.5" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M2.1 12C3.2 9.4 7 4.9 12 4.9s8.8 4.5 9.9 7.1c-1.1 2.6-4.9 7.1-9.9 7.1S3.2 14.6 2.1 12Z" />
            <circle cx="12" cy="12" r="2.8" />
          </svg>
        )}
      </button>
    </div>
  );
}
