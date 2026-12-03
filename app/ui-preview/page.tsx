import { notFound } from "next/navigation";
import { InteractiveUiPreview } from "./interactive-preview";

export default function UiPreviewPage() {
  if (process.env.VERCEL_ENV === "production") {
    notFound();
  }

  return <InteractiveUiPreview />;
}
