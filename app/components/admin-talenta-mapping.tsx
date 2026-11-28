"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/app/components/confirm-dialog";
import { Toast } from "@/app/components/toast";

type User = {
  id: string;
  name: string;
  email: string | null;
  employee_id: string | null;
  talenta_id: string | null;
  role: "REGULAR" | "DAILY" | "ADMIN";
  status: "ACTIVE" | "INACTIVE" | "PENDING";
};

type ImportRow = {
  email: string;
  talentaId: string;
  user: User | null;
  issue: string | null;
  alreadyMapped: boolean;
};

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error("Format CSV tidak valid: ada tanda kutip yang belum ditutup.");
  row.push(field);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

function normalizeHeader(value: string) {
  return value.replace(/^\uFEFF/, "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function AdminTalentaMapping({ users }: { users: User[] }) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [userId, setUserId] = useState("");
  const [talentaId, setTalentaId] = useState("");
  const [busy, setBusy] = useState(false);
  const [importRows, setImportRows] = useState<ImportRow[]>([]);
  const [importFileName, setImportFileName] = useState("");
  const [confirmImport, setConfirmImport] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{ type: "success" | "error"; title: string; message: string } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  const mappingUsers = useMemo(() => users.filter((user) => user.role !== "ADMIN"), [users]);
  const mappedCount = mappingUsers.filter((user) => Boolean(user.talenta_id?.trim())).length;
  const visibleUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...mappingUsers]
      .filter((user) => !query || [user.name, user.email ?? "", user.employee_id ?? "", user.talenta_id ?? ""].some((value) => value.toLowerCase().includes(query)))
      .sort((a, b) => a.name.localeCompare(b.name, "id-ID", { sensitivity: "base" }));
  }, [search, mappingUsers]);
  const selectedUser = mappingUsers.find((user) => user.id === userId);
  const importReadyRows = importRows.filter((row) => !row.issue && !row.alreadyMapped && row.user);
  const importAlreadyMapped = importRows.filter((row) => row.alreadyMapped).length;
  const importIssueCount = importRows.filter((row) => Boolean(row.issue)).length;

  function selectUser(value: string) {
    const user = mappingUsers.find((item) => item.id === value);
    setUserId(value);
    setTalentaId(user?.talenta_id ?? "");
    setError("");
  }

  async function saveMapping() {
    if (!userId || !talentaId.trim() || busy) return;
    setBusy(true);
    setError("");

    try {
      const response = await fetch("/api/admin/users/talenta", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, talentaId }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        const message = result.error ?? "Talenta ID gagal disimpan.";
        setError(message);
        setToast({ type: "error", title: "Mapping gagal", message });
        return;
      }

      setToast({ type: "success", title: "Talenta ID tersimpan", message: `${selectedUser?.name ?? "User"} berhasil dipetakan.` });
      setUserId("");
      setTalentaId("");
      router.refresh();
    } catch {
      const message = "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "Mapping gagal", message });
    } finally {
      setBusy(false);
    }
  }

  async function readImportFile(file: File | undefined) {
    setError("");
    setImportRows([]);
    setImportFileName("");
    if (!file) return;
    if (file.size > 1_000_000) {
      setError("Ukuran CSV maksimal 1 MB.");
      return;
    }

    try {
      const csvRows = parseCsv(await file.text());
      if (csvRows.length < 2) throw new Error("CSV harus berisi header dan minimal satu baris data.");
      if (csvRows.length > 251) throw new Error("Maksimal 250 baris data per import.");

      const headers = csvRows[0].map(normalizeHeader);
      const emailIndex = headers.findIndex((header) => ["email", "emailwebsite"].includes(header));
      const idIndex = headers.findIndex((header) => ["talentaid", "employeeidtalenta", "kandidatemployeeid"].includes(header));
      if (emailIndex < 0 || idIndex < 0) {
        throw new Error("Header CSV harus memuat kolom email dan talenta_id (atau Employee ID Talenta).");
      }

      const parsed = csvRows.slice(1).map((values) => ({
        email: (values[emailIndex] ?? "").trim().toLowerCase(),
        talentaId: (values[idIndex] ?? "").trim().toUpperCase(),
      })).filter((row) => row.email || row.talentaId);
      const emailCounts = new Map<string, number>();
      const idCounts = new Map<string, number>();
      parsed.forEach((row) => {
        emailCounts.set(row.email, (emailCounts.get(row.email) ?? 0) + 1);
        idCounts.set(row.talentaId.toLowerCase(), (idCounts.get(row.talentaId.toLowerCase()) ?? 0) + 1);
      });

      const preview = parsed.map((row): ImportRow => {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) return { ...row, user: null, issue: "Email tidak valid", alreadyMapped: false };
        if (!/^[A-Z0-9][A-Z0-9._/-]{0,99}$/.test(row.talentaId)) return { ...row, user: null, issue: "Talenta ID tidak valid", alreadyMapped: false };
        if ((emailCounts.get(row.email) ?? 0) > 1) return { ...row, user: null, issue: "Email duplikat di file", alreadyMapped: false };
        if ((idCounts.get(row.talentaId.toLowerCase()) ?? 0) > 1) return { ...row, user: null, issue: "Talenta ID duplikat di file", alreadyMapped: false };

        const user = users.find((item) => item.email?.trim().toLowerCase() === row.email) ?? null;
        if (!user) return { ...row, user: null, issue: "Email tidak ditemukan di akun website", alreadyMapped: false };
        if (user.role === "ADMIN") return { ...row, user, issue: "Akun Admin tidak diubah", alreadyMapped: false };
        if (user.talenta_id?.trim()) {
          if (user.talenta_id.trim().toLowerCase() === row.talentaId.toLowerCase()) return { ...row, user, issue: null, alreadyMapped: true };
          return { ...row, user, issue: "Akun sudah terhubung ke Talenta ID lain", alreadyMapped: false };
        }
        return { ...row, user, issue: null, alreadyMapped: false };
      });

      if (!preview.length) throw new Error("CSV tidak memiliki baris mapping.");
      setImportRows(preview);
      setImportFileName(file.name);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "File CSV tidak bisa dibaca.");
    }
  }

  async function executeImport() {
    if (busy || !importReadyRows.length) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/users/talenta/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mappings: importReadyRows.map((row) => ({ email: row.email, talentaId: row.talentaId })) }),
      });
      const result = await response.json() as { error?: string; result?: { updated?: number; alreadyMapped?: number } };
      if (!response.ok) throw new Error(result.error ?? "Import mapping gagal.");

      const count = result.result?.updated ?? importReadyRows.length;
      setToast({ type: "success", title: "Import selesai", message: `${count} mapping Talenta ID berhasil disimpan.` });
      setImportRows([]);
      setImportFileName("");
      setConfirmImport(false);
      router.refresh();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Koneksi bermasalah. Coba ulangi.";
      setError(message);
      setToast({ type: "error", title: "Import gagal", message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-user-box admin-talenta-box">
      {toast ? <Toast {...toast} onClose={closeToast} /> : null}
      <div className="admin-section-heading">
        <div>
          <p className="eyebrow">IDENTITY CONTROL</p>
          <h3>Mapping Talenta ID</h3>
        </div>
        <span className="badge">{mappedCount}/{mappingUsers.length} mapped</span>
      </div>
      <p className="muted">Hubungkan akun lama ke Talenta ID tanpa membuat akun baru. Satu Talenta ID hanya boleh dipakai satu user.</p>
      <div className="admin-talenta-form">
        <label>
          Cari user
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nama, email, employee ID, atau Talenta ID" disabled={busy} />
        </label>
        <label>
          Pilih user
          <select value={userId} onChange={(event) => selectUser(event.target.value)} disabled={busy}>
            <option value="">Pilih akun lama</option>
            {visibleUsers.map((user) => <option key={user.id} value={user.id}>{user.name} · {user.talenta_id ?? "Belum mapped"}</option>)}
          </select>
        </label>
        <label>
          Talenta ID
          <input value={talentaId} onChange={(event) => setTalentaId(event.target.value)} placeholder="Contoh: TAL-001" disabled={busy || !userId} />
        </label>
        <button className="window-action" type="button" onClick={() => void saveMapping()} disabled={!userId || !talentaId.trim() || busy}>
          {busy ? "Menyimpan..." : "Simpan mapping"}
        </button>
      </div>
      <section className="admin-talenta-import">
        <h4>Import mapping dari CSV</h4>
        <p className="muted">Gunakan file CSV dengan kolom <code>email</code> dan <code>talenta_id</code>. Sistem hanya mengubah akun non-Admin yang belum dipetakan; semua baris divalidasi sebelum disimpan.</p>
        <label className="admin-talenta-file-label">
          Pilih file CSV
          <input type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => void readImportFile(event.target.files?.[0])} />
        </label>
        {importFileName ? <p className="muted">File: <strong>{importFileName}</strong></p> : null}
        {importRows.length ? <>
          <div className="admin-talenta-import-summary">
            <span>{importReadyRows.length} siap diimpor</span>
            <span>{importAlreadyMapped} sudah sesuai</span>
            <span>{importIssueCount} perlu diperiksa</span>
          </div>
          <div className="admin-talenta-preview-wrap">
            <table className="admin-talenta-preview">
              <thead><tr><th>Email</th><th>Nama akun</th><th>Talenta ID</th><th>Status</th></tr></thead>
              <tbody>{importRows.map((row, index) => <tr key={`${row.email}-${index}`}>
                <td>{row.email || "—"}</td>
                <td>{row.user?.name ?? "Tidak ditemukan"}</td>
                <td>{row.talentaId || "—"}</td>
                <td>{row.issue ?? (row.alreadyMapped ? "Sudah sesuai" : "Siap diimpor")}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <button className="window-action" type="button" onClick={() => setConfirmImport(true)} disabled={!importReadyRows.length || importIssueCount > 0 || busy}>
            {busy ? "Mengimpor..." : `Konfirmasi import ${importReadyRows.length} mapping`}
          </button>
          {importIssueCount > 0 ? <p className="form-error">Perbaiki atau keluarkan baris yang bermasalah sebelum import. Tidak ada baris yang akan disimpan sebagian.</p> : null}
        </> : null}
      </section>
      {error ? <p className="form-error allocation-error">{error}</p> : null}
      <ConfirmDialog
        open={confirmImport}
        title="Import Talenta ID?"
        message={`${importReadyRows.length} akun non-Admin akan dipetakan menggunakan email. Akun yang sudah memiliki ID berbeda tidak dapat ditimpa. Lanjutkan?`}
        onCancel={() => setConfirmImport(false)}
        onConfirm={() => void executeImport()}
      />
    </div>
  );
}
