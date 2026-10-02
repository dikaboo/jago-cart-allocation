import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function DELETE(request: Request) {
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

  let body: { userId?: string };
  try {
    body = await request.json() as { userId?: string };
  } catch {
    return NextResponse.json({ error: "Request tidak valid." }, { status: 400 });
  }

  if (!body.userId || body.userId === actor.id) {
    return NextResponse.json({ error: "Admin yang sedang login tidak bisa dihapus." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: target, error: targetError } = await admin
    .from("users")
    .select("id, auth_user_id, email, name, role, status")
    .eq("id", body.userId)
    .single();

  if (targetError || !target) {
    return NextResponse.json({ error: "User tidak ditemukan." }, { status: 404 });
  }

  if (target.role === "ADMIN") {
    return NextResponse.json({ error: "Akun Admin tidak bisa dihapus dari menu ini." }, { status: 400 });
  }

  const { count: allocationCount, error: allocationError } = await admin
    .from("allocations")
    .select("id", { count: "exact", head: true })
    .eq("user_id", target.id);

  if (allocationError) {
    return NextResponse.json({ error: allocationError.message }, { status: 400 });
  }

  if (target.auth_user_id) {
    const { error: authError } = await admin.auth.admin.deleteUser(target.auth_user_id);
    if (authError) return NextResponse.json({ error: authError.message }, { status: 400 });
  }

  if ((allocationCount ?? 0) > 0) {
    const { error: revokeError } = await admin
      .from("users")
      .update({ auth_user_id: null, status: "INACTIVE", updated_at: new Date().toISOString() })
      .eq("id", target.id);

    if (revokeError) return NextResponse.json({ error: revokeError.message }, { status: 400 });

    await admin.from("audit_logs").insert({
      actor_id: actor.id,
      action: "USER_ACCESS_REVOKED",
      entity_type: "USER",
      entity_id: target.id,
      old_value: { email: target.email, name: target.name, role: target.role },
      new_value: { status: "INACTIVE", reason: "ACCOUNT_DELETE_REQUEST_WITH_HISTORY" },
      metadata: { source: "admin_dashboard", allocations_preserved: allocationCount },
    });

    return NextResponse.json({ mode: "REVOKED", message: "Akses login dicabut. Riwayat allocation tetap dipertahankan." });
  }

  const { error: deleteError } = await admin.from("users").delete().eq("id", target.id);
  if (deleteError) return NextResponse.json({ error: deleteError.message }, { status: 400 });

  await admin.from("audit_logs").insert({
    actor_id: actor.id,
    action: "USER_DELETED",
    entity_type: "USER",
    old_value: { email: target.email, name: target.name, role: target.role },
    metadata: { source: "admin_dashboard" },
  });

  return NextResponse.json({ mode: "DELETED", message: "Akun berhasil dihapus permanen." });
}
