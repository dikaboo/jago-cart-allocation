import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type OnboardingRequest = { role?: "REGULAR" | "DAILY" };

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  const authUser = authData.user;

  if (!authUser?.email) {
    return NextResponse.json({ error: "Sesi login belum tersedia." }, { status: 401 });
  }

  if (!authUser.email_confirmed_at) {
    return NextResponse.json({ error: "Verifikasi email terlebih dahulu." }, { status: 403 });
  }

  let body: OnboardingRequest;
  try {
    body = await request.json() as OnboardingRequest;
  } catch {
    return NextResponse.json({ error: "Request tidak valid." }, { status: 400 });
  }

  if (body.role !== "REGULAR" && body.role !== "DAILY") {
    return NextResponse.json({ error: "Role hanya boleh REGULAR atau DAILY." }, { status: 400 });
  }

  const name = String(authUser.user_metadata?.full_name ?? "").trim();
  if (!name) {
    return NextResponse.json({ error: "Nama user belum tersedia." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("users")
    .select("id, name, role, status")
    .eq("auth_user_id", authUser.id)
    .maybeSingle();

  if (existing) {
    return NextResponse.json({ user: existing });
  }

  const { data: created, error } = await admin
    .from("users")
    .insert({
      email: authUser.email.toLowerCase(),
      name,
      role: body.role,
      status: "ACTIVE",
      auth_user_id: authUser.id,
    })
    .select("id, email, name, role, status")
    .single();

  if (error || !created) {
    return NextResponse.json({ error: error?.message ?? "Profile user gagal dibuat." }, { status: 400 });
  }

  await admin.from("audit_logs").insert({
    actor_id: created.id,
    action: "SELF_SIGNUP_COMPLETED",
    entity_type: "USER",
    entity_id: created.id,
    new_value: { email: created.email, name: created.name, role: created.role, status: created.status },
    metadata: { source: "self_signup" },
  });

  return NextResponse.json({ user: created }, { status: 201 });
}
