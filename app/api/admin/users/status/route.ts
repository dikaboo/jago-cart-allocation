import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) return NextResponse.json({ error: "Sesi login sudah berakhir." }, { status: 401 });

  const { data: actor } = await supabase.from("users").select("id, role, status").eq("auth_user_id", authData.user.id).maybeSingle();
  if (actor?.role !== "ADMIN" || actor.status !== "ACTIVE") {
    return NextResponse.json({ error: "Hanya Admin aktif yang bisa mengubah status user." }, { status: 403 });
  }

  let body: { userId?: string; status?: "ACTIVE" | "INACTIVE" };
  try {
    body = await request.json() as typeof body;
  } catch {
    return NextResponse.json({ error: "Request tidak valid." }, { status: 400 });
  }

  if (!body.userId || !body.status) return NextResponse.json({ error: "User dan status wajib dipilih." }, { status: 400 });
  if (body.userId === actor.id) return NextResponse.json({ error: "Admin yang sedang login tidak bisa dinonaktifkan." }, { status: 400 });

  const admin = createAdminClient();
  const { data: target, error: targetError } = await admin.from("users").select("id, auth_user_id, employee_id, name, role, status").eq("id", body.userId).single();
  if (targetError || !target) return NextResponse.json({ error: "User tidak ditemukan." }, { status: 404 });

  const { error: updateError } = await admin.from("users").update({ status: body.status, updated_at: new Date().toISOString() }).eq("id", body.userId);
  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 400 });

  await admin.from("audit_logs").insert({
    actor_id: actor.id,
    action: body.status === "ACTIVE" ? "USER_REACTIVATED" : "USER_DEACTIVATED",
    entity_type: "USER",
    entity_id: target.id,
    old_value: { status: target.status },
    new_value: { status: body.status, employee_id: target.employee_id, name: target.name },
    metadata: { source: "admin_dashboard" },
  });

  return NextResponse.json({ success: true });
}
