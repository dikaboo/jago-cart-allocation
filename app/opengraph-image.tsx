import { ImageResponse } from "next/og";

export const alt = "Jago Cart · Portal Alokasi Armada Depot Bekasi Selatan";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "58px 68px",
          background: "#F7F7F6",
          color: "#141416",
        }}
      >
        {/* Left Editorial Column */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            height: "100%",
            width: "660px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                width: "58px",
                height: "58px",
                borderRadius: "14px",
                background: "#EE2B3B",
                color: "#FFFFFF",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "20px",
                fontWeight: 900,
              }}
            >
              JAGO
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: "22px", fontWeight: 800, letterSpacing: "-0.02em" }}>
                JAGO COFFEE · CART ALLOCATION
              </span>
              <span style={{ fontSize: "16px", color: "#52525B" }}>
                Depot Bekasi Selatan · 140 Unit Armada
              </span>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div
              style={{
                fontSize: "54px",
                fontWeight: 800,
                lineHeight: 1.12,
                letterSpacing: "-0.03em",
                color: "#141416",
              }}
            >
              Kopi untuk Dibawa Pergi.
            </div>
            <div style={{ fontSize: "22px", color: "#52525B", lineHeight: 1.45 }}>
              Cafe on Wheels · Anytime, Anywhere — Portal alokasi &amp; konfirmasi armada harian.
            </div>
          </div>

          <div style={{ display: "flex", gap: "12px" }}>
            <div
              style={{
                padding: "10px 18px",
                borderRadius: "12px",
                background: "#141416",
                color: "#FFFFFF",
                fontSize: "17px",
                fontWeight: 700,
              }}
            >
              Regular 18.00 – 21.00
            </div>
            <div
              style={{
                padding: "10px 18px",
                borderRadius: "12px",
                background: "#EAEAE8",
                color: "#141416",
                fontSize: "17px",
                fontWeight: 700,
              }}
            >
              Pengganti 21.00 – 21.30
            </div>
            <div
              style={{
                padding: "10px 18px",
                borderRadius: "12px",
                background: "#EAEAE8",
                color: "#141416",
                fontSize: "17px",
                fontWeight: 700,
              }}
            >
              Daily 21.30 – 23.00
            </div>
          </div>
        </div>

        {/* Right Visual Jagoan Pass Badge */}
        <div
          style={{
            width: "350px",
            height: "486px",
            borderRadius: "32px",
            background: "#141416",
            border: "2px solid #2B2B30",
            padding: "32px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            color: "#FFFFFF",
            boxShadow: "0 24px 48px rgba(14, 14, 18, 0.25)",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            <div style={{ display: "flex", justifyContent: "center" }}>
              <div
                style={{
                  width: "76px",
                  height: "16px",
                  borderRadius: "99px",
                  background: "#F7F7F6",
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <span style={{ fontSize: "13px", color: "#A1A1AA", letterSpacing: "0.08em" }}>
                  KARTU AKSES MITRA
                </span>
                <span style={{ fontSize: "30px", fontWeight: 800, marginTop: "4px" }}>
                  JAGOAN PASS
                </span>
              </div>
              <div
                style={{
                  padding: "6px 12px",
                  borderRadius: "8px",
                  background: "rgba(238, 43, 59, 0.2)",
                  color: "#FF7A85",
                  fontSize: "15px",
                  fontWeight: 700,
                }}
              >
                BKS · 01
              </div>
            </div>

            <div
              style={{
                marginTop: "10px",
                padding: "20px",
                borderRadius: "18px",
                background: "#1D1D21",
                border: "1px solid #2B2B30",
                display: "flex",
                flexDirection: "column",
                gap: "12px",
                fontSize: "16px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#A1A1AA" }}>Depot</span>
                <span style={{ fontWeight: 700 }}>Bekasi Selatan</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#A1A1AA" }}>Armada</span>
                <span style={{ fontWeight: 700, color: "#FF6B77" }}>140 Unit</span>
              </div>
            </div>
          </div>

          <div
            style={{
              width: "100%",
              padding: "16px",
              borderRadius: "16px",
              background: "#E52333",
              color: "#FFFFFF",
              fontSize: "19px",
              fontWeight: 800,
              display: "flex",
              justifyContent: "center",
            }}
          >
            jagocart.site
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    },
  );
}
