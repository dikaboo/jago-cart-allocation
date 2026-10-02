import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type UserRole = "REGULAR" | "DAILY" | "ADMIN";

export async function POST(request: Request) {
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

  let body: { userId?: string; role?: UserRole };
  try {
    body = await request.json() as typeof body;
  } catch {
    return NextResponse.json({ error: "Request tidak valid." }, { status: 400 });
  }

  if (!body.userId || !body.role || !["REGULAR", "DAILY", "ADMIN"].includes(body.role)) {
    return NextResponse.json({ error: "User dan role wajib dipilih." }, { status: 400 });
  }

  if (body.userId === actor.id) {
    return NextResponse.json({ error: "Role akun Admin yang sedang login tidak bisa diubah." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: target, error: targetError } = await admin
    .from("users")
    .select("id, email, employee_id, name, role, status")
    .eq("id", body.userId)
    .single();

  if (targetError || !target) {
    return NextResponse.json({ error: "User tidak ditemukan." }, { status: 404 });
  }

  if (target.role === body.role) {
    return NextResponse.json({ success: true });
  }

  if (target.role === "ADMIN" && body.role !== "ADMIN") {
    const { count, error: countError } = await admin
      .from("users")
      .select("id", { count: "exact", head: true })
      .eq("role", "ADMIN")
      .eq("status", "ACTIVE");

    if (countError) return NextResponse.json({ error: countError.message }, { status: 400 });
    if ((count ?? 0) <= 1) {
      return NextResponse.json({ error: "Admin terakhir tidak bisa diturunkan rolenya." }, { status: 400 });
    }
  }

  const { error: updateError } = await admin
    .from("users")
    .update({ role: body.role, updated_at: new Date().toISOString() })
    .eq("id", target.id);

  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 400 });

  await admin.from("audit_logs").insert({
    actor_id: actor.id,
    action: body.role === "ADMIN" ? "USER_PROMOTED_TO_ADMIN" : "USER_ROLE_CHANGED",
    entity_type: "USER",
    entity_id: target.id,
    old_value: { role: target.role, email: target.email, name: target.name },
    new_value: { role: body.role, email: target.email, name: target.name },
    metadata: { source: "admin_dashboard" },
  });

  return NextResponse.json({ success: true });
}
