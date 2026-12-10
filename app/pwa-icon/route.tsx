import { ImageResponse } from "next/og";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawSize = Number(searchParams.get("size") ?? "192");
  const size = rawSize === 512 ? 512 : 192;
  const fontSize = Math.round(size * 0.34);
  const radius = Math.round(size * 0.22);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "#231A16",
          borderRadius: radius,
          color: "#FAF6F0",
          fontWeight: 800,
          fontSize,
          letterSpacing: "-0.04em",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#E59572",
          }}
        >
          JC
        </div>
      </div>
    ),
    {
      width: size,
      height: size,
      headers: {
        "Cache-Control": "public, max-age=604800, immutable",
      },
    },
  );
}
