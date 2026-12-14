import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function SupabaseCheckPage() {
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) notFound();

  const { data: profile } = await supabase
    .from("users")
    .select("role, status")
    .eq("auth_user_id", authData.user.id)
    .maybeSingle();

  if (!profile || profile.status !== "ACTIVE" || profile.role !== "ADMIN") {
    notFound();
  }

  const { data, error } = await supabase
    .from("carts")
    .select("cart_number")
    .order("cart_number")
    .limit(5);

  const connected = !error;
  if (error) console.error("Supabase connectivity check failed", error.message);

  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "48px 24px", fontFamily: "Arial, sans-serif" }}>
      <p style={{ color: "#6b7280", fontSize: 12, letterSpacing: ".12em" }}>SUPABASE CHECK (ADMIN ONLY)</p>
      <h1>{connected ? "Supabase terhubung" : "Supabase belum siap"}</h1>
      {connected ? (
        <>
          <p>Request ke tabel <code>carts</code> berhasil.</p>
          <pre>{JSON.stringify(data, null, 2)}</pre>
        </>
      ) : (
        <>
          <p>Environment variable terbaca, tetapi tabel <code>carts</code> belum dapat diakses.</p>
          <p>Periksa environment variable, migration, dan policy Supabase. Detail teknis sudah dicatat di log server.</p>
          <p>Jalankan migration dan seed di Supabase, lalu refresh halaman ini.</p>
        </>
      )}
      <p><Link href="/">Kembali ke dashboard</Link></p>
    </main>
  );
}
