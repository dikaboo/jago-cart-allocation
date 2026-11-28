import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { canManageAdminRole } from "@/app/lib/admin-permissions";
import { readJsonBody, sameOriginError } from "@/lib/http";

type UserRole = "REGULAR" | "DAILY" | "ADMIN";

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
    return NextResponse.json({ error: "Hanya Admin aktif yang bisa mengubah role user." }, { status: 403 });
  }

  const parsedBody = await readJsonBody<{ userId?: string; role?: UserRole }>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  if (!body.userId || !body.role || !["REGULAR", "DAILY", "ADMIN"].includes(body.role)) {
    return NextResponse.json({ error: "User dan role wajib dipilih." }, { status: 400 });
  }

  if (body.role === "ADMIN" && !canManageAdminRole(authData.user.email)) {
    return NextResponse.json({ error: "Hanya Dev/Ops yang boleh memberi role Admin." }, { status: 403 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("admin_set_user_role", {
    p_actor_id: actor.id,
    p_user_id: body.userId,
    p_role: body.role,
  });

  if (error) {
    const messages: Record<string, { error: string; status: number }> = {
      USER_NOT_FOUND: { error: "User tidak ditemukan.", status: 404 },
      LAST_ACTIVE_ADMIN: { error: "Admin terakhir tidak bisa diturunkan rolenya.", status: 409 },
      SELF_MODIFICATION_NOT_ALLOWED: { error: "Role Admin yang sedang login tidak bisa diubah.", status: 400 },
    };
    const code = Object.keys(messages).find((key) => error.message.includes(key));
    const response = code ? messages[code] : { error: "Role user gagal diubah.", status: 400 };
    return NextResponse.json({ error: response.error }, { status: response.status });
  }

  return NextResponse.json({ success: true, user: Array.isArray(data) ? data[0] : data });
}
