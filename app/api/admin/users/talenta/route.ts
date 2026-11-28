import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { optionalTrimmedString, readJsonBody, sameOriginError } from "@/lib/http";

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
    return NextResponse.json({ error: "Hanya Admin aktif yang bisa mengatur Talenta ID." }, { status: 403 });
  }

  const parsedBody = await readJsonBody<{ userId?: string; talentaId?: string }>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  const userIdValue = optionalTrimmedString(body.userId, 100);
  const talentaIdValue = optionalTrimmedString(body.talentaId, 100);
  if (userIdValue === null || talentaIdValue === null) {
    return NextResponse.json({ error: "Format user atau Talenta ID tidak valid." }, { status: 400 });
  }
  const userId = userIdValue;
  const talentaId = talentaIdValue.toUpperCase();
  if (!userId || !talentaId) {
    return NextResponse.json({ error: "User dan Talenta ID wajib diisi." }, { status: 400 });
  }
  if (talentaId.length > 100 || !/^[A-Z0-9][A-Z0-9._/-]*$/.test(talentaId)) {
    return NextResponse.json({ error: "Format Talenta ID tidak valid." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("admin_map_talenta_id", {
    p_actor_id: actor.id,
    p_user_id: userId,
    p_talenta_id: talentaId,
  });

  if (error) {
    const messages: Record<string, { error: string; status: number }> = {
      USER_NOT_FOUND: { error: "User tidak ditemukan.", status: 404 },
      ADMIN_MAPPING_NOT_ALLOWED: { error: "Akun Admin tidak diubah lewat mapping jagoan.", status: 400 },
      TALENTA_ID_ALREADY_MAPPED: { error: "Talenta ID sudah terdaftar untuk user lain.", status: 409 },
      INVALID_TALENTA_ID: { error: "Format Talenta ID tidak valid.", status: 400 },
    };
    const code = Object.keys(messages).find((key) => error.message.includes(key));
    const response = code ? messages[code] : { error: "Talenta ID gagal disimpan.", status: 400 };
    return NextResponse.json({ error: response.error }, { status: response.status });
  }

  return NextResponse.json({ success: true, mapping: Array.isArray(data) ? data[0] : data });
}
