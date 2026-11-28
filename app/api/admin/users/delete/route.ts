import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { readJsonBody, sameOriginError } from "@/lib/http";

export async function DELETE(request: Request) {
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
    return NextResponse.json({ error: "Hanya Admin aktif yang bisa menghapus user." }, { status: 403 });
  }

  const parsedBody = await readJsonBody<{ userId?: string }>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  if (!body.userId) return NextResponse.json({ error: "User wajib dipilih." }, { status: 400 });

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("admin_revoke_user_access", {
    p_actor_id: actor.id,
    p_user_id: body.userId,
  });

  if (error) {
    const messages: Record<string, { error: string; status: number }> = {
      USER_NOT_FOUND: { error: "User tidak ditemukan.", status: 404 },
      ADMIN_DELETE_NOT_ALLOWED: { error: "Akun Admin tidak bisa dihapus dari menu ini.", status: 400 },
      SELF_MODIFICATION_NOT_ALLOWED: { error: "Admin yang sedang login tidak bisa dihapus.", status: 400 },
    };
    const code = Object.keys(messages).find((key) => error.message.includes(key));
    const response = code ? messages[code] : { error: "Akses user gagal dicabut.", status: 400 };
    return NextResponse.json({ error: response.error }, { status: response.status });
  }

  const revokedUser = Array.isArray(data) ? data[0] as { revoked_auth_user_id?: string | null } | undefined : data as { revoked_auth_user_id?: string | null } | null;
  let authDeletionPending = false;
  if (revokedUser?.revoked_auth_user_id) {
    const { error: authError } = await admin.auth.admin.deleteUser(revokedUser.revoked_auth_user_id);
    if (authError) {
      authDeletionPending = true;
      console.error("Auth user deletion pending after access revocation", authError.message);
    }
  }

  return NextResponse.json(
    {
      mode: "REVOKED",
      authDeletionPending,
      message: authDeletionPending
        ? "Akses database sudah dicabut, tetapi pembersihan akun Auth masih tertunda. Cek log/server job untuk retry."
        : "Akses login dicabut. Profile dan riwayat allocation tetap dipertahankan.",
    },
    { status: authDeletionPending ? 202 : 200, headers: { "Cache-Control": "no-store" } },
  );
}
