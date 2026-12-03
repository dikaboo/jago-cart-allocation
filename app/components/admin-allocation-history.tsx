"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./admin-preview.module.css";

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
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());

  const fetchInitial = useCallback(() => {
    setLoadError("");
    setLoadingDate(true);
    void fetch("/api/admin/history")
      .then(async (response) => {
        const result = (await response.json()) as { rows?: AllocationHistoryRow[]; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Riwayat gagal dimuat.");
        const nextRows = result.rows ?? [];
        setLatestRows(nextRows);
        setHistoryRows(nextRows);
      })
      .catch((error: unknown) => {
        setLoadError(error instanceof Error ? error.message : "Riwayat gagal dimuat.");
      })
      .finally(() => {
        setLoadingDate(false);
      });
  }, []);

  useEffect(() => {
    if (rows.length) return;
    let cancelled = false;
    void fetch("/api/admin/history")
      .then(async (response) => {
        const result = (await response.json()) as { rows?: AllocationHistoryRow[]; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Riwayat gagal dimuat.");
        if (!cancelled) {
          const nextRows = result.rows ?? [];
          setLatestRows(nextRows);
          setHistoryRows(nextRows);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : "Riwayat gagal dimuat.");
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
      setLoadError("Pilih tanggal mulai dan tanggal akhir untuk memfilter rentang.");
      return;
    }

    setLoadingDate(true);
    try {
      const response = await fetch(`/api/admin/history?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
      const result = (await response.json()) as { rows?: AllocationHistoryRow[]; error?: string };
      if (!response.ok) {
        setLoadError(result.error ?? "Riwayat gagal dimuat.");
        setHistoryRows([]);
        return;
      }
      setHistoryRows(result.rows ?? []);
    } catch {
      setLoadError("Koneksi bermasalah saat memuat riwayat.");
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

  function clearAllFilters() {
    setQuery("");
    setFromDate("");
    setToDate("");
    setLoadError("");
    setHistoryRows(latestRows);
  }

  const filteredRows = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return historyRows;
    return historyRows.filter((row) =>
      [row.cart_number, row.employee_id ?? "", row.user_email ?? "", row.user_name, row.allocation_date].some((value) =>
        value.toLowerCase().includes(normalized),
      ),
    );
  }, [query, historyRows]);

  const selectedRow = useMemo(
    () => (selectedRowId ? filteredRows.find((r) => r.id === selectedRowId) ?? null : null),
    [filteredRows, selectedRowId],
  );

  const closeDrawer = useCallback(() => {
    const prevId = selectedRowId;
    setSelectedRowId(null);
    if (prevId) {
      window.requestAnimationFrame(() => rowRefs.current.get(prevId)?.focus());
    }
  }, [selectedRowId]);

  useEffect(() => {
    if (!selectedRowId) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") closeDrawer();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeDrawer, selectedRowId]);

  function downloadCsv() {
    const header = [
      "Tanggal",
      "Cart",
      "Email",
      "Nama",
      "Peran",
      "Jenis Alokasi",
      "Status",
      "Waktu Alokasi",
      "Alasan Terdampak",
    ];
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
    <>
      <section className="panel admin-history-panel" style={{ marginTop: 0 }}>
        <div className="panel-heading">
          <div>
            <p className="eyebrow">AUDIT & PEMANTAUAN</p>
            <h2>Riwayat alokasi cart</h2>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="badge">{loadingDate ? "Memuat..." : `${filteredRows.length} baris`}</span>
            <button className="history-export" onClick={downloadCsv} type="button" disabled={!filteredRows.length}>
              Ekspor CSV
            </button>
          </div>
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
          <input
            aria-label="Cari riwayat alokasi"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Cari nomor cart, nama, email, atau tanggal..."
          />
        </div>

        <div className="history-presets" aria-label="Preset periode riwayat">
          <span>Rentang cepat:</span>
          <button type="button" onClick={() => applyPreset(1)}>
            Hari ini
          </button>
          <button type="button" onClick={() => applyPreset(7)}>
            7 hari terakhir
          </button>
          <button type="button" onClick={() => applyPreset(30)}>
            30 hari terakhir
          </button>
          {fromDate || toDate || query ? (
            <button type="button" onClick={clearAllFilters}>
              Hapus filter
            </button>
          ) : null}
        </div>

        {loadError ? (
          <div className={styles.queueError} style={{ marginBottom: 14 }}>
            <span>! {loadError}</span>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => (fromDate && toDate ? void loadRange(fromDate, toDate) : fetchInitial())}
            >
              Coba lagi
            </button>
          </div>
        ) : null}

        <div className="history-table-wrap">
          <table className="history-table">
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Nomor cart</th>
                <th>Pengguna</th>
                <th>Jenis alokasi</th>
                <th>Status</th>
                <th>Waktu pilih (WIB)</th>
              </tr>
            </thead>
            <tbody>
              {loadingDate
                ? Array.from({ length: 5 }).map((_, idx) => (
                    <tr key={`skeleton-${idx}`}>
                      <td colSpan={6} className="skeleton-row" />
                    </tr>
                  ))
                : filteredRows.slice(0, 100).map((row) => (
                    <tr
                      key={row.id}
                      ref={(node) => {
                        if (node) rowRefs.current.set(row.id, node);
                        else rowRefs.current.delete(row.id);
                      }}
                      tabIndex={0}
                      className={styles.dataRow}
                      onClick={() => setSelectedRowId(row.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedRowId(row.id);
                        }
                      }}
                    >
                      <td className="tabular">{row.allocation_date}</td>
                      <td>
                        <span className={styles.monoCode}>{row.cart_number}</span>
                      </td>
                      <td>
                        <strong>{row.user_name}</strong>
                        <small>{row.user_email ?? row.employee_id ?? "—"}</small>
                      </td>
                      <td>
                        <span className={`role role-${row.allocation_type.toLowerCase()}`}>{row.allocation_type}</span>
                      </td>
                      <td>
                        {row.affected_at ? (
                          <span className="history-affected">Terdampak</span>
                        ) : (
                          <span className={`${styles.statusPill} ${styles.statusDone}`}>
                            {row.status === "FINAL" ? "Selesai" : "Tercatat"}
                          </span>
                        )}
                      </td>
                      <td className="tabular">{formatJakartaDateTime(row.allocated_at)} WIB</td>
                    </tr>
                  ))}
            </tbody>
          </table>

          {!loadingDate && !filteredRows.length ? (
            <div className="history-empty">
              <p className="muted" style={{ marginBottom: 10 }}>
                Tidak ada riwayat alokasi yang cocok
                {query ? (
                  <>
                    {" "}
                    dengan pencarian <strong>&ldquo;{query}&rdquo;</strong>
                  </>
                ) : null}
                .
              </p>
              {query || fromDate || toDate ? (
                <button type="button" className="btn-secondary" onClick={clearAllFilters}>
                  Hapus filter
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      {/* Row Detail Slide-over Drawer (preserves scroll & filters on close) */}
      {selectedRow ? (
        <div className={styles.drawerBackdrop} role="presentation" onMouseDown={closeDrawer}>
          <aside
            className={styles.drawerPanel}
            role="dialog"
            aria-modal="true"
            aria-labelledby="history-drawer-title"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <header className={styles.drawerHeader}>
              <div className={styles.drawerTitleGroup}>
                <h2 id="history-drawer-title" className={`${styles.drawerTitle} ${styles.drawerTitleMono}`}>
                  {selectedRow.cart_number}
                </h2>
                <span className={`role role-${selectedRow.allocation_type.toLowerCase()}`}>
                  {selectedRow.allocation_type}
                </span>
              </div>
              <button
                type="button"
                className={styles.drawerClose}
                onClick={closeDrawer}
                aria-label="Tutup detail riwayat"
              >
                ×
              </button>
            </header>
            <div className={styles.drawerBody}>
              <section className={`${styles.drawerSection} ${styles.drawerSectionWhite}`}>
                <h3 className={styles.drawerSectionTitle}>Rincian Rekaman Alokasi</h3>
                <dl className={styles.kvList}>
                  <div className={styles.kvRow}>
                    <dt>Tanggal siklus</dt>
                    <dd className="tabular">{selectedRow.allocation_date}</dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Nomor cart</dt>
                    <dd className={styles.monoCode}>{selectedRow.cart_number}</dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Nama pengguna</dt>
                    <dd>{selectedRow.user_name}</dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Email / ID</dt>
                    <dd>{selectedRow.user_email ?? selectedRow.employee_id ?? "—"}</dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Peran akun</dt>
                    <dd>{selectedRow.role}</dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Waktu tercatat</dt>
                    <dd className="tabular">{formatJakartaDateTime(selectedRow.allocated_at)} WIB</dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Status akhir</dt>
                    <dd>{selectedRow.affected_at ? "Terdampak kendala cart" : selectedRow.status}</dd>
                  </div>
                </dl>
              </section>

              {selectedRow.affected_at ? (
                <div className={`${styles.impactAlert} ${styles.impactAlertDanger}`}>
                  <strong>Catatan kendala unit:</strong> {selectedRow.affected_reason ?? "Cart ditandai tidak tersedia"}
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}
    </>
  );
}

function csvCell(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

function formatJakartaDateTime(value: string) {
  return new Date(value)
    .toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
    .replace(":", ".");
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
