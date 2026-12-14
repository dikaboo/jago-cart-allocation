import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { InteractiveUiPreview } from "./interactive-preview";

export const dynamic = "force-dynamic";

async function isUiPreviewAllowed(): Promise<boolean> {
  if (process.env.VERCEL_ENV === "production") return false;
  if (process.env.ENABLE_UI_PREVIEW === "false") return false;
  if (process.env.ENABLE_UI_PREVIEW === "true") return true;
  if (process.env.NODE_ENV !== "production") return true;

  // Fail-closed in Docker/VPS production builds unless served on a staging/preview host
  const reqHeaders = await headers();
  const host = (reqHeaders.get("x-forwarded-host") || reqHeaders.get("host") || "").toLowerCase();
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "").toLowerCase();

  return (
    host.startsWith("staging.") ||
    host.includes("sslip.io") ||
    host.startsWith("localhost") ||
    host.startsWith("127.0.0.1") ||
    siteUrl.includes("staging.") ||
    siteUrl.includes("sslip.io")
  );
}

export default async function UiPreviewPage() {
  if (!(await isUiPreviewAllowed())) {
    notFound();
  }

  return <InteractiveUiPreview />;
}
