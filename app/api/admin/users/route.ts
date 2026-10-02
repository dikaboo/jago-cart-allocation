import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type CreateUserRequest = {
  email?: string;
  employeeId?: string;
  name?: string;
  role?: "REGULAR" | "DAILY" | "ADMIN";
  password?: string;
};

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();

  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login sudah berakhir." }, { status: 401 });
  }

  const { data: actor, error: actorError } = await supabase
    .from("users")
    .select("id, role, status")
    .eq("auth_user_id", authData.user.id)
    .maybeSingle();

  if (actorError || actor?.role !== "ADMIN" || actor.status !== "ACTIVE") {
    return NextResponse.json({ error: "Hanya Admin aktif yang bisa menambah user." }, { status: 403 });
  }

  let body: CreateUserRequest;
  try {
    body = await request.json() as CreateUserRequest;
  } catch {
    return NextResponse.json({ error: "Request tidak valid." }, { status: 400 });
  }

  const employeeId = body.employeeId?.trim() || null;
  const email = body.email?.trim().toLowerCase() || (employeeId ? `${employeeId.toLowerCase()}@jago.local` : "");
  const name = body.name?.trim();
  const role = body.role;
  const password = body.password ?? "";

  if (!email || !name || !role || !password) {
    return NextResponse.json({ error: "Semua field wajib diisi." }, { status: 400 });
  }

  if (!email.includes("@")) {
    return NextResponse.json({ error: "Email tidak valid." }, { status: 400 });
  }

  if (password.length < 8) {
    return NextResponse.json({ error: "Password minimal 8 karakter." }, { status: 400 });
  }

  if (!["REGULAR", "DAILY", "ADMIN"].includes(role)) {
    return NextResponse.json({ error: "Role tidak valid." }, { status: 400 });
  }

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY belum diisi di .env.local." }, { status: 500 });
  }

  const admin = createAdminClient();
  const { data: existingProfile } = await admin
    .from("users")
    .select("id")
    .eq("email", email)
    .maybeSingle();

  if (existingProfile) {
    return NextResponse.json({ error: "Employee ID tersebut sudah terdaftar." }, { status: 409 });
  }

  const { data: createdAuth, error: authError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (authError || !createdAuth.user) {
    return NextResponse.json({ error: authError?.message ?? "Akun login gagal dibuat." }, { status: 400 });
  }

  const { data: createdProfile, error: profileError } = await admin
    .from("users")
    .insert({
      employee_id: employeeId,
      email,
      name,
      role,
      status: "ACTIVE",
      auth_user_id: createdAuth.user.id,
    })
    .select("id, employee_id, name, role, status")
    .single();

  if (profileError || !createdProfile) {
    await admin.auth.admin.deleteUser(createdAuth.user.id);
    return NextResponse.json({ error: "Profile user gagal dibuat. Akun Auth yang baru dibuat sudah dibatalkan." }, { status: 400 });
  }

  await admin.from("audit_logs").insert({
    actor_id: actor.id,
    action: "USER_CREATED",
    entity_type: "USER",
    entity_id: createdProfile.id,
    new_value: {
      employee_id: employeeId,
      name,
      role,
      status: "ACTIVE",
    },
    metadata: { source: "admin_dashboard" },
  });

  return NextResponse.json({ user: createdProfile }, { status: 201 });
}
