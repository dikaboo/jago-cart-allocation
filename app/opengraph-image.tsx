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
          background: "#F5EFE6",
          color: "#231A16",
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
                width: "54px",
                height: "54px",
                borderRadius: "14px",
                background: "#231A16",
                color: "#E59572",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "24px",
                fontWeight: 800,
              }}
            >
              JC
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: "22px", fontWeight: 800, letterSpacing: "-0.02em" }}>
                JAGO CART
              </span>
              <span style={{ fontSize: "16px", color: "#6E5D53" }}>
                Depot Bekasi Selatan · 140 Unit Armada
              </span>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div
              style={{
                fontSize: "52px",
                fontWeight: 800,
                lineHeight: 1.12,
                letterSpacing: "-0.03em",
                color: "#231A16",
              }}
            >
              Portal Resmi Alokasi &amp; Konfirmasi Armada Harian
            </div>
            <div style={{ fontSize: "22px", color: "#5E4F46", lineHeight: 1.45 }}>
              Konfirmasi cart pegangan Regular, pinjam hari libur, dan pemilihan sesi malam.
            </div>
          </div>

          <div style={{ display: "flex", gap: "12px" }}>
            <div
              style={{
                padding: "10px 18px",
                borderRadius: "12px",
                background: "#231A16",
                color: "#FAF6F0",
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
                background: "#EAE0D2",
                color: "#3D2F28",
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
                background: "#EAE0D2",
                color: "#3D2F28",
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
            background: "#211915",
            border: "2px solid #3D3029",
            padding: "32px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            color: "#FAF6F0",
            boxShadow: "0 24px 48px rgba(35, 26, 22, 0.25)",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            <div style={{ display: "flex", justifyContent: "center" }}>
              <div
                style={{
                  width: "76px",
                  height: "16px",
                  borderRadius: "99px",
                  background: "#F5EFE6",
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <span style={{ fontSize: "13px", color: "#C9A892", letterSpacing: "0.08em" }}>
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
                  background: "#2E231E",
                  color: "#E59572",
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
                background: "#2A201B",
                border: "1px solid #3D3029",
                display: "flex",
                flexDirection: "column",
                gap: "12px",
                fontSize: "16px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#BCA99C" }}>Depot</span>
                <span style={{ fontWeight: 700 }}>Bekasi Selatan</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#BCA99C" }}>Armada</span>
                <span style={{ fontWeight: 700, color: "#E59572" }}>140 Unit</span>
              </div>
            </div>
          </div>

          <div
            style={{
              width: "100%",
              padding: "16px",
              borderRadius: "16px",
              background: "#C85A32",
              color: "#FFF9F5",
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
