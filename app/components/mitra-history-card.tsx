import { formatAllocationDate, type MitraHistoryItem } from "@/app/lib/allocation";

function typeLabel(type: MitraHistoryItem["allocation_type"]) {
  if (type === "REPLACEMENT") return "Replacement";
  if (type === "DAILY") return "Daily";
  return "Regular";
}

export function MitraHistoryCard({ items }: { items: MitraHistoryItem[] }) {
  return (
    <section className="panel" aria-label="Riwayat cart saya">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">ARSIP PRIBADI</p>
          <h2>Riwayat Cart Saya (7 Hari Terakhir)</h2>
        </div>
        <span className="badge">{items.length} catatan</span>
      </div>

      {items.length === 0 ? (
        <p className="muted" style={{ margin: 0, fontSize: "0.9rem" }}>
          Belum ada riwayat alokasi cart dalam 7 siklus terakhir.
        </p>
      ) : (
        <div className="mitra-history-list">
          {items.map((item) => (
            <div key={item.id} className="mitra-history-row">
              <div className="mitra-history-main">
                <strong className="mitra-history-cart tabular">{item.cart_number}</strong>
                <span className="mitra-history-date">{formatAllocationDate(item.allocation_date)}</span>
              </div>
              <div className="mitra-history-badges">
                <span className={`role role-${item.allocation_type.toLowerCase()}`}>
                  {typeLabel(item.allocation_type)}
                </span>
                <span className={`badge ${item.status === "FINAL" ? "badge-green" : ""}`}>
                  {item.status === "FINAL" ? "Final" : "Terpilih"}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
