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
  allocation_type: "REGULAR" | "DAILY";
  status: "ALLOCATED" | "FINAL";
  allocated_at: string;
  affected_at?: string | null;
  affected_reason?: string | null;
};

export function AdminAllocationHistory({ rows }: { rows: AllocationHistoryRow[] }) {
  const [query, setQuery] = useState("");
  const [selectedDate, setSelectedDate] = useState("");
  const [baseRows] = useState(rows);
  const [historyRows, setHistoryRows] = useState(rows);
  const [loadingDate, setLoadingDate] = useState(false);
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

  async function handleDateChange(date: string) {
    setSelectedDate(date);
    setLoadError("");

    if (!date) {
      setHistoryRows(baseRows);
      return;
    }

    setLoadingDate(true);
    try {
      const response = await fetch(`/api/admin/history?date=${encodeURIComponent(date)}`);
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

  const visibleRows = selectedDate ? historyRows : baseRows;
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
    anchor.download = `jago-allocation-history-${selectedDate || new Date().toISOString().slice(0, 10)}.csv`;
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
          <span>Tanggal allocation</span>
          <input type="date" value={selectedDate} onChange={(event) => void handleDateChange(event.target.value)} />
        </label>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari nama, email, cart, atau tanggal" />
        <span className="badge">{loadingDate ? "Memuat..." : `${filteredRows.length} data`}</span>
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
