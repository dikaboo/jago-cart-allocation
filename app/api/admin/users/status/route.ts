import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { readJsonBody, sameOriginError } from "@/lib/http";

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) return NextResponse.json({ error: "Sesi login sudah berakhir." }, { status: 401 });

  const { data: actor } = await supabase.from("users").select("id, role, status").eq("auth_user_id", authData.user.id).maybeSingle();
  if (actor?.role !== "ADMIN" || actor.status !== "ACTIVE") {
    return NextResponse.json({ error: "Hanya Admin aktif yang bisa mengubah status user." }, { status: 403 });
  }

  const parsedBody = await readJsonBody<{ userId?: string; status?: "ACTIVE" | "INACTIVE" }>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  if (!body.userId || !body.status || !["ACTIVE", "INACTIVE"].includes(body.status)) return NextResponse.json({ error: "User dan status wajib dipilih." }, { status: 400 });

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("admin_set_user_status", {
    p_actor_id: actor.id,
    p_user_id: body.userId,
    p_status: body.status,
  });

  if (error) {
    const messages: Record<string, { error: string; status: number }> = {
      USER_NOT_FOUND: { error: "User tidak ditemukan.", status: 404 },
      LAST_ACTIVE_ADMIN: { error: "Admin terakhir tidak bisa dinonaktifkan.", status: 409 },
      SELF_MODIFICATION_NOT_ALLOWED: { error: "Admin yang sedang login tidak bisa diubah.", status: 400 },
      USER_AUTH_NOT_LINKED: { error: "User tidak memiliki akun login yang terhubung dan tidak bisa langsung diaktifkan.", status: 409 },
      INVALID_USER_STATUS: { error: "Status user tidak valid.", status: 400 },
    };
    const code = Object.keys(messages).find((key) => error.message.includes(key));
    const response = code ? messages[code] : { error: "Status user gagal diubah.", status: 400 };
    return NextResponse.json({ error: response.error }, { status: response.status });
  }

  return NextResponse.json({ success: true, user: Array.isArray(data) ? data[0] : data });
}
