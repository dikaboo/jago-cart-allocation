import type { Metadata, Viewport } from "next";
import "./globals.css";

export const viewport: Viewport = {
  themeColor: "#231A16",
};

const siteOrigin =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_ENV === "production"
    ? "https://www.jagocart.site"
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "https://www.jagocart.site");

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin),
  title: "Jago Cart · Depot Bekasi Selatan",
  description:
    "Portal resmi konfirmasi cart pegangan Regular, tukar/pinjam 1 hari, dan alokasi armada harian Jago Coffee Depot Bekasi Selatan.",
  openGraph: {
    title: "Jago Cart · Portal Armada Depot Bekasi Selatan",
    description:
      "Konfirmasi cart pegangan 18.00–21.00 WIB, sesi pengganti otomatis 21.00–21.30 WIB, dan alokasi Daily 21.30–23.00 WIB.",
    siteName: "Jago Cart",
    locale: "id_ID",
    type: "website",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Jago Cart",
  },
  icons: {
    apple: "/pwa-icon?size=192",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
