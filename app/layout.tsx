import type { Metadata, Viewport } from "next";
import "./globals.css";

export const viewport: Viewport = {
  themeColor: "#202620",
};

export const metadata: Metadata = {
  title: "Jago Cart · Depot Bekasi Selatan",
  description: "Sistem alokasi dan pemantauan operasional cart Jago Coffee",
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
