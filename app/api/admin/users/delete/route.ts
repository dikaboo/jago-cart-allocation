import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { optionalTrimmedString, readJsonBody, sameOriginError } from "@/lib/http";

type DeleteUserBody = {
  userId?: string;
  mode?: "REVOKE" | "PERMANENT";
  reason?: string;
};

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
    return NextResponse.json({ error: "Hanya Admin aktif yang bisa mengelola penghapusan user." }, { status: 403 });
  }

  const parsedBody = await readJsonBody<DeleteUserBody>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  if (!body.userId) return NextResponse.json({ error: "User wajib dipilih." }, { status: 400 });

  const mode = body.mode === "PERMANENT" ? "PERMANENT" : "REVOKE";
  const reason = optionalTrimmedString(body.reason, 200) || null;
  const admin = createAdminClient();

  if (mode === "PERMANENT") {
    const { data, error } = await admin.rpc("admin_permanently_delete_user", {
      p_actor_id: actor.id,
      p_user_id: body.userId,
      p_reason: reason,
    });

    if (error) {
      const messages: Record<string, { error: string; status: number }> = {
        USER_NOT_FOUND: { error: "User tidak ditemukan.", status: 404 },
        ADMIN_DELETE_NOT_ALLOWED: { error: "Akun Admin tidak bisa dihapus dari menu ini.", status: 400 },
        SELF_MODIFICATION_NOT_ALLOWED: { error: "Admin yang sedang login tidak bisa dihapus.", status: 400 },
        USER_MUST_BE_INACTIVE_OR_PENDING: {
          error: "Nonaktifkan atau arsipkan akun terlebih dahulu sebelum menghapus permanen.",
          status: 400,
        },
        USER_HAS_ACTIVE_ALLOCATION: {
          error: "User masih memegang cart di siklus aktif hari ini. Pindahkan cart-nya terlebih dahulu.",
          status: 409,
        },
      };
      const code = Object.keys(messages).find((item) => error.message.includes(item));
      const response = code
        ? messages[code]
        : { error: "Gagal menghapus akun permanen. Pastikan migrasi database 0042 sudah dijalankan.", status: 400 };
      return NextResponse.json({ error: response.error }, { status: response.status });
    }

    const row = (Array.isArray(data) ? data[0] : data) as
      | { deleted_auth_user_id?: string | null; previous_status?: string; deleted_allocations_count?: number }
      | null;

    let authDeletionPending = false;
    if (row?.deleted_auth_user_id) {
      const { error: authError } = await admin.auth.admin.deleteUser(row.deleted_auth_user_id);
      if (authError) {
        authDeletionPending = true;
        console.error("Auth user deletion pending after permanent delete", authError.message);
      }
    }

    const wasPending = row?.previous_status === "PENDING";
    return NextResponse.json(
      {
        mode: "PERMANENT",
        authDeletionPending,
        message: wasPending
          ? "Pendaftaran ditolak dan akun dihapus permanen."
          : "Akun beserta riwayat lamanya berhasil dihapus permanen.",
      },
      { status: authDeletionPending ? 202 : 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Default: REVOKE (archive to INACTIVE, keeping Talenta ID & email locked against re-registration)
  const { data, error } = await admin.rpc("admin_revoke_user_access", {
    p_actor_id: actor.id,
    p_user_id: body.userId,
  });

  if (error) {
    const messages: Record<string, { error: string; status: number }> = {
      USER_NOT_FOUND: { error: "User tidak ditemukan.", status: 404 },
      ADMIN_DELETE_NOT_ALLOWED: { error: "Akun Admin tidak bisa dicabut aksesnya dari menu ini.", status: 400 },
      SELF_MODIFICATION_NOT_ALLOWED: { error: "Admin yang sedang login tidak bisa dicabut aksesnya.", status: 400 },
    };
    const code = Object.keys(messages).find((item) => error.message.includes(item));
    const response = code ? messages[code] : { error: "Akses user gagal dicabut.", status: 400 };
    return NextResponse.json({ error: response.error }, { status: response.status });
  }

  const revokedUser = Array.isArray(data)
    ? (data[0] as { revoked_auth_user_id?: string | null } | undefined)
    : (data as { revoked_auth_user_id?: string | null } | null);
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
        ? "Akses database sudah dicabut, tetapi pembersihan akun Auth masih tertunda."
        : "Akses dicabut & dipindahkan ke tab Arsip/Nonaktif (Talenta ID tetap terkunci).",
    },
    { status: authDeletionPending ? 202 : 200, headers: { "Cache-Control": "no-store" } },
  );
}
