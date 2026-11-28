import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { canManageAdminRole } from "@/app/lib/admin-permissions";
import { optionalTrimmedString, readJsonBody, sameOriginError } from "@/lib/http";

type CreateUserRequest = {
  email?: string;
  talentaId?: string;
  employeeId?: string;
  name?: string;
  role?: "REGULAR" | "DAILY" | "ADMIN";
  password?: string;
};

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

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

  const parsedBody = await readJsonBody<CreateUserRequest>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  const employeeIdValue = optionalTrimmedString(body.employeeId, 100);
  const emailValue = optionalTrimmedString(body.email, 254);
  const talentaIdValue = optionalTrimmedString(body.talentaId, 100);
  const name = optionalTrimmedString(body.name, 120);
  const password = typeof body.password === "string" ? body.password : "";
  if (employeeIdValue === null || emailValue === null || talentaIdValue === null || name === null || (body.password !== undefined && typeof body.password !== "string")) {
    return NextResponse.json({ error: "Format data user tidak valid." }, { status: 400 });
  }

  const employeeId = employeeIdValue || null;
  const email = emailValue.toLowerCase() || (employeeId ? `${employeeId.toLowerCase()}@jago.local` : "");
  const talentaId = talentaIdValue.toUpperCase();
  const role = body.role;

  if (!email || !name || !role || !password || !talentaId) {
    return NextResponse.json({ error: "Email, nama, Talenta ID, role, dan password wajib diisi." }, { status: 400 });
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return NextResponse.json({ error: "Email tidak valid." }, { status: 400 });
  }

  if (password.length < 8) {
    return NextResponse.json({ error: "Password minimal 8 karakter." }, { status: 400 });
  }

  if (talentaId.length > 100 || !/^[A-Z0-9][A-Z0-9._/-]*$/.test(talentaId)) {
    return NextResponse.json({ error: "Format Talenta ID tidak valid." }, { status: 400 });
  }

  if (!["REGULAR", "DAILY", "ADMIN"].includes(role)) {
    return NextResponse.json({ error: "Role tidak valid." }, { status: 400 });
  }

  if (role === "ADMIN" && !canManageAdminRole(authData.user.email)) {
    return NextResponse.json({ error: "Hanya Dev/Ops yang boleh membuat role Admin." }, { status: 403 });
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

  const { data: existingTalenta } = await admin
    .from("users")
    .select("id, name")
    .ilike("talenta_id", talentaId)
    .maybeSingle();
  if (existingTalenta) {
    return NextResponse.json({ error: `Talenta ID sudah terdaftar untuk ${existingTalenta.name}.` }, { status: 409 });
  }

  const { data: createdAuth, error: authError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (authError || !createdAuth.user) {
    console.error("Admin auth user creation failed", authError?.message);
    return NextResponse.json({ error: "Akun login gagal dibuat. Periksa data lalu coba lagi." }, { status: 400 });
  }

  const { data: createdProfile, error: profileError } = await admin
    .from("users")
    .insert({
      employee_id: employeeId,
      email,
      talenta_id: talentaId,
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
      talenta_id: talentaId,
      name,
      role,
      status: "ACTIVE",
    },
    metadata: { source: "admin_dashboard" },
  });

  return NextResponse.json({ user: createdProfile }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
