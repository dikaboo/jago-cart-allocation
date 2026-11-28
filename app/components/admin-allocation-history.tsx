"use client";

import { useEffect, useMemo, useState } from "react";

export type AllocationHistoryRow = {
  id: string;
  allocation_date: string;
  cart_number: string;
  employee_id: string | null;
  user_email: string | null;
  user_name: string;
  role: "REGULAR" | "DAILY" | "ADMIN";
  allocation_type: "REGULAR" | "DAILY" | "REPLACEMENT";
  status: "ALLOCATED" | "FINAL";
  allocated_at: string;
  affected_at?: string | null;
  affected_reason?: string | null;
};

export function AdminAllocationHistory({ rows }: { rows: AllocationHistoryRow[] }) {
  const [query, setQuery] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [latestRows, setLatestRows] = useState(rows);
  const [historyRows, setHistoryRows] = useState(rows);
  const [loadingDate, setLoadingDate] = useState(rows.length === 0);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (rows.length) return;

    let cancelled = false;
    void fetch("/api/admin/history")
      .then(async (response) => {
        const result = await response.json() as { rows?: AllocationHistoryRow[]; error?: string };
        if (!response.ok) throw new Error(result.error ?? "History gagal dimuat.");
        if (!cancelled) {
          const latestRows = result.rows ?? [];
          setLatestRows(latestRows);
          setHistoryRows(latestRows);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : "History gagal dimuat.");
      })
      .finally(() => {
        if (!cancelled) setLoadingDate(false);
      });

    return () => {
      cancelled = true;
    };
  }, [rows.length]);

  async function loadRange(from: string, to: string) {
    setLoadError("");

    if (!from && !to) {
      setHistoryRows(latestRows);
      return;
    }

    if (!from || !to) {
      setHistoryRows([]);
      setLoadError("Pilih tanggal mulai dan tanggal akhir.");
      return;
    }

    setLoadingDate(true);
    try {
      const response = await fetch(`/api/admin/history?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
      const result = await response.json() as { rows?: AllocationHistoryRow[]; error?: string };
      if (!response.ok) {
        setLoadError(result.error ?? "History gagal dimuat.");
        setHistoryRows([]);
        return;
      }
      setHistoryRows(result.rows ?? []);
    } catch {
      setLoadError("Koneksi bermasalah. Coba pilih tanggal lagi.");
      setHistoryRows([]);
    } finally {
      setLoadingDate(false);
    }
  }

  function handleFromDateChange(date: string) {
    setFromDate(date);
    void loadRange(date, toDate);
  }

  function handleToDateChange(date: string) {
    setToDate(date);
    void loadRange(fromDate, date);
  }

  function applyPreset(days: number) {
    const to = inputDate(new Date());
    const from = inputDate(offsetDate(new Date(), -(days - 1)));
    setFromDate(from);
    setToDate(to);
    void loadRange(from, to);
  }

  function clearRange() {
    setFromDate("");
    setToDate("");
    setLoadError("");
    setHistoryRows(latestRows);
  }

  const visibleRows = historyRows;
  const filteredRows = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return visibleRows;
    return visibleRows.filter((row) => [row.cart_number, row.employee_id ?? "", row.user_email ?? "", row.user_name, row.allocation_date].some((value) => value.toLowerCase().includes(normalized)));
  }, [query, visibleRows]);

  function downloadCsv() {
    const header = ["Tanggal", "Cart", "Email", "Nama", "Role", "Tipe", "Status", "Allocated At", "Affected Reason"];
    const body = filteredRows.map((row) => [
      row.allocation_date,
      row.cart_number,
      row.user_email ?? row.employee_id ?? "",
      row.user_name,
      row.role,
      row.allocation_type,
      row.status,
      row.allocated_at,
      row.affected_reason ?? "",
    ]);
    const csv = [header, ...body].map((line) => line.map(csvCell).join(",")).join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    const filename = fromDate && toDate ? `${fromDate}-to-${toDate}` : inputDate(new Date());
    anchor.download = `jago-allocation-history-${filename}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="panel admin-history-panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">MONITORING</p>
          <h2>Riwayat allocation</h2>
        </div>
        <button className="history-export" onClick={downloadCsv} type="button" disabled={!filteredRows.length}>Export CSV</button>
      </div>
      <div className="history-toolbar">
        <label className="history-date-filter">
          <span>Dari tanggal</span>
          <input type="date" value={fromDate} onChange={(event) => handleFromDateChange(event.target.value)} />
        </label>
        <label className="history-date-filter">
          <span>Sampai tanggal</span>
          <input type="date" value={toDate} onChange={(event) => handleToDateChange(event.target.value)} />
        </label>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari nama, email, cart, atau tanggal" />
        <span className="badge">{loadingDate ? "Memuat..." : `${filteredRows.length} data`}</span>
      </div>
      <div className="history-presets" aria-label="Preset periode history">
        <span>Periode cepat:</span>
        <button type="button" onClick={() => applyPreset(7)}>7 hari terakhir</button>
        <button type="button" onClick={() => applyPreset(30)}>30 hari terakhir</button>
        {(fromDate || toDate) ? <button type="button" onClick={clearRange}>Tampilkan terbaru</button> : null}
      </div>
      {loadError ? <p className="form-error allocation-error">{loadError}</p> : null}
      <div className="history-table-wrap">
        <table className="history-table">
          <thead>
            <tr><th>Tanggal</th><th>Cart</th><th>User</th><th>Tipe</th><th>Status</th><th>Waktu</th></tr>
          </thead>
          <tbody>
            {filteredRows.slice(0, 100).map((row) => (
              <tr key={row.id}>
                <td>{row.allocation_date}</td>
                <td><strong>{row.cart_number}</strong></td>
                <td><strong>{row.user_name}</strong><small>{row.user_email ?? row.employee_id ?? "-"}</small></td>
                <td><span className={`role role-${row.allocation_type.toLowerCase()}`}>{row.allocation_type}</span></td>
                <td>{row.affected_at ? <span className="history-affected">AFFECTED</span> : row.status}</td>
                <td>{formatJakartaDateTime(row.allocated_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!filteredRows.length ? <p className="muted history-empty">Belum ada riwayat yang cocok.</p> : null}
      </div>
    </section>
  );
}

function csvCell(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

function formatJakartaDateTime(value: string) {
  return new Date(value).toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function offsetDate(date: Date, days: number) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function inputDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
