import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { readJsonBody, sameOriginError } from "@/lib/http";

type MappingInput = { email?: unknown; talentaId?: unknown };

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) return NextResponse.json({ error: "Sesi login sudah berakhir." }, { status: 401 });

  const { data: actor } = await supabase
    .from("users")
    .select("id, role, status")
    .eq("auth_user_id", authData.user.id)
    .maybeSingle();
  if (actor?.role !== "ADMIN" || actor.status !== "ACTIVE") {
    return NextResponse.json({ error: "Hanya Admin aktif yang bisa mengimpor Talenta ID." }, { status: 403 });
  }

  const parsedBody = await readJsonBody<{ mappings?: MappingInput[] }>(request, 128 * 1024);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  if (!Array.isArray(body.mappings) || body.mappings.length < 1 || body.mappings.length > 250) {
    return NextResponse.json({ error: "Import harus berisi 1 sampai 250 baris." }, { status: 400 });
  }

  const mappings: { email: string; talenta_id: string }[] = [];
  for (const row of body.mappings) {
    const email = String(row.email ?? "").trim().toLowerCase();
    const talentaId = String(row.talentaId ?? "").trim().toUpperCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^[A-Z0-9][A-Z0-9._/-]{0,99}$/.test(talentaId)) {
      return NextResponse.json({ error: "Format email atau Talenta ID tidak valid." }, { status: 400 });
    }
    mappings.push({ email, talenta_id: talentaId });
  }

  const emailSet = new Set(mappings.map((row) => row.email));
  const idSet = new Set(mappings.map((row) => row.talenta_id.toLowerCase()));
  if (emailSet.size !== mappings.length || idSet.size !== mappings.length) {
    return NextResponse.json({ error: "File berisi email atau Talenta ID duplikat." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("bulk_map_talenta_ids", {
    p_actor_id: actor.id,
    p_mappings: mappings,
  });

  if (error) {
    const status = error.code === "23505" ? 409 : error.code === "42501" ? 403 : 400;
    console.error("Bulk Talenta mapping failed", error.message);
    return NextResponse.json({ error: "Import Talenta ID gagal diproses." }, { status });
  }

  return NextResponse.json({ success: true, result: data });
}
