import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Jago Cart Allocation",
  description: "Internal cart allocation and monitoring system",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
