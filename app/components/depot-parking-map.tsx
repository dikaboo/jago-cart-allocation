"use client";

import { useMemo } from "react";

export type ParkingMapCart = {
  id: string;
  cart_number: string;
  status: "ACTIVE" | "UNAVAILABLE";
  unavailable_reason?: "MAINTENANCE" | "DAMAGED" | "OTHER" | null;
  assigned_user_id?: string | null;
  assigned_user_name?: string | null;
};

export type ParkingMapSlotState = {
  cart: ParkingMapCart;
  unavailable: boolean;
  allocated: boolean;
  own: boolean;
  isMyHome: boolean;
  isBusy: boolean;
  holderName: string | null;
  holderIsOff: boolean;
  isSwappableTarget: boolean;
  isLockedOtherHome: boolean;
  interactive: boolean;
  disabled: boolean;
  reasonLabel: string;
  dimmed: boolean;
};

type Props = {
  slots: ParkingMapSlotState[];
  onSelectCart: (cart: ParkingMapCart) => void;
};

const BLOCK_LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];
const SLOTS_PER_BLOCK = 20;

function shortCartCode(cartNumber: string) {
  const match = cartNumber.match(/(\d+)$/);
  return match ? match[1] : cartNumber;
}

export function DepotParkingMap({ slots, onSelectCart }: Props) {
  const blocks = useMemo(() => {
    const result: Array<{
      letter: string;
      rangeLabel: string;
      availableCount: number;
      totalCount: number;
      rows: Array<{ left: ParkingMapSlotState[]; right: ParkingMapSlotState[] }>;
    }> = [];

    for (let i = 0; i < slots.length; i += SLOTS_PER_BLOCK) {
      const chunk = slots.slice(i, i + SLOTS_PER_BLOCK);
      const blockIdx = Math.floor(i / SLOTS_PER_BLOCK);
      const letter = BLOCK_LETTERS[blockIdx] ?? String(blockIdx + 1);
      const firstCode = shortCartCode(chunk[0]?.cart.cart_number ?? "");
      const lastCode = shortCartCode(chunk[chunk.length - 1]?.cart.cart_number ?? "");
      const availableCount = chunk.filter((s) => !s.unavailable && !s.allocated).length;

      // Split each 20-cart block into 2 rows of (5 left + center aisle + 5 right)
      const rows: Array<{ left: ParkingMapSlotState[]; right: ParkingMapSlotState[] }> = [];
      for (let r = 0; r < chunk.length; r += 10) {
        const rowChunk = chunk.slice(r, r + 10);
        rows.push({
          left: rowChunk.slice(0, 5),
          right: rowChunk.slice(5, 10),
        });
      }

      result.push({
        letter,
        rangeLabel: `${firstCode}–${lastCode}`,
        availableCount,
        totalCount: chunk.length,
        rows,
      });
    }

    return result;
  }, [slots]);

  return (
    <div className="parking-map-shell" role="region" aria-label="Denah Parkir Depot Bekasi Selatan">
      {/* Architectural Gate / Exit Arc (XXI / Cinema-style orientation header) */}
      <div className="parking-gate-wrap" aria-hidden="true">
        <div className="parking-gate-arc" />
        <div className="parking-gate-label">
          <span>GERBANG KELUAR DEPOT · JALUR LOADING ARMADA</span>
        </div>
      </div>

      {/* Live Status Legend */}
      <div className="parking-legend" aria-label="Keterangan warna denah parkir">
        <span className="parking-legend-item">
          <i className="parking-dot parking-dot-avail" /> Tersedia
        </span>
        <span className="parking-legend-item">
          <i className="parking-dot parking-dot-off" /> Dilepas (Libur)
        </span>
        <span className="parking-legend-item">
          <i className="parking-dot parking-dot-own" /> Cart Kamu / Pegangan
        </span>
        <span className="parking-legend-item">
          <i className="parking-dot parking-dot-taken" /> Terisi / Terkunci
        </span>
        <span className="parking-legend-item">
          <i className="parking-dot parking-dot-unavail" /> Maintenance
        </span>
      </div>

      {/* Parking Bay Blocks (Blok A – G) */}
      <div className="parking-blocks">
        {blocks.map((block) => (
          <section key={block.letter} className="parking-block" aria-label={`Blok Parkir ${block.letter}`}>
            <header className="parking-block-head">
              <div className="parking-block-title">
                <span className="parking-block-badge">BLOK {block.letter}</span>
                <span className="parking-block-range tabular">Unit #{block.rangeLabel}</span>
              </div>
              <span className="parking-block-count tabular">
                <strong>{block.availableCount}</strong>/{block.totalCount} kosong
              </span>
            </header>

            <div className="parking-block-rows">
              {block.rows.map((row, rowIdx) => (
                <div key={rowIdx} className="parking-row">
                  <div className="parking-wing">
                    {row.left.map((slot) => (
                      <ParkingSlotButton key={slot.cart.id} slot={slot} onSelectCart={onSelectCart} />
                    ))}
                  </div>

                  <div className="parking-aisle" aria-hidden="true">
                    <span>{rowIdx === 0 ? "LORONG" : "⚡"}</span>
                  </div>

                  <div className="parking-wing">
                    {row.right.map((slot) => (
                      <ParkingSlotButton key={slot.cart.id} slot={slot} onSelectCart={onSelectCart} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function ParkingSlotButton({
  slot,
  onSelectCart,
}: {
  slot: ParkingMapSlotState;
  onSelectCart: (cart: ParkingMapCart) => void;
}) {
  const stateClass = slot.unavailable
    ? "parking-slot-unavail"
    : slot.own || (slot.isMyHome && !slot.allocated)
      ? "parking-slot-own"
      : slot.holderIsOff && !slot.allocated
        ? "parking-slot-off"
        : slot.isSwappableTarget
          ? "parking-slot-swap"
          : slot.allocated || slot.isLockedOtherHome
            ? "parking-slot-taken"
            : "parking-slot-avail";

  const tooltip = slot.unavailable
    ? `${slot.cart.cart_number} · ${slot.reasonLabel}`
    : slot.own
      ? `${slot.cart.cart_number} · Cart kamu siklus ini`
      : slot.isMyHome
        ? `${slot.cart.cart_number} · Cart pegangan tetap kamu`
        : slot.holderIsOff && !slot.allocated
          ? `${slot.cart.cart_number} · Dilepas (${slot.holderName ?? "Pemilik"} sedang libur)`
          : slot.isSwappableTarget
            ? `${slot.cart.cart_number} · Klik untuk ajukan tukar 1 hari dengan ${slot.holderName ?? "mitra"}`
            : slot.holderName
              ? `${slot.cart.cart_number} · ${slot.holderName}`
              : `${slot.cart.cart_number} · Tersedia`;

  return (
    <button
      type="button"
      className={`parking-slot ${stateClass} ${slot.dimmed ? "parking-slot-dimmed" : ""}`}
      disabled={slot.disabled}
      onClick={() => onSelectCart(slot.cart)}
      title={tooltip}
      aria-label={tooltip}
    >
      <span className="parking-slot-dock" aria-hidden="true" />
      <span className="parking-slot-num tabular">
        {slot.isBusy ? "…" : shortCartCode(slot.cart.cart_number)}
      </span>
      <span className="parking-slot-tag" aria-hidden="true">
        {slot.unavailable
          ? "✕"
          : slot.own
            ? "★"
            : slot.isMyHome
              ? "HOME"
              : slot.holderIsOff && !slot.allocated
                ? "LIBUR"
                : slot.isSwappableTarget
                  ? "⇄"
                  : slot.allocated
                    ? "ISI"
                    : slot.isLockedOtherHome
                      ? "🔒"
                      : "OK"}
      </span>
    </button>
  );
}
