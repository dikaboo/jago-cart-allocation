import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { OnboardingForm } from "@/app/onboarding/onboarding-form";

export default async function OnboardingPage() {
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user?.email) redirect("/login");

  const { data: profile } = await supabase
    .from("users")
    .select("id")
    .eq("auth_user_id", authData.user.id)
    .maybeSingle();

  if (profile) redirect("/");

  const name = String(authData.user.user_metadata?.full_name ?? "").trim();
  if (!authData.user.email_confirmed_at) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <p className="eyebrow">VERIFIKASI EMAIL</p>
          <h1>Cek inbox kamu</h1>
          <p className="muted">Verifikasi email terlebih dahulu, lalu buka kembali link ini untuk memilih role dan mengirim pendaftaran.</p>
        </section>
      </main>
    );
  }

  const talentaId = String(authData.user.user_metadata?.talenta_id ?? "").trim().toUpperCase();
  return <OnboardingForm name={name} email={authData.user.email} initialTalentaId={talentaId} />;
}
