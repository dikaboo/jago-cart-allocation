import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { readJsonBody, sameOriginError } from "@/lib/http";

type OnboardingRequest = { role?: "REGULAR" | "DAILY"; talentaId?: string };

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  const authUser = authData.user;

  if (!authUser?.email) {
    return NextResponse.json({ error: "Sesi login belum tersedia." }, { status: 401 });
  }

  if (!authUser.email_confirmed_at) {
    return NextResponse.json({ error: "Verifikasi email terlebih dahulu." }, { status: 403 });
  }

  const parsedBody = await readJsonBody<OnboardingRequest>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  if (body.role !== "REGULAR" && body.role !== "DAILY") {
    return NextResponse.json({ error: "Role hanya boleh REGULAR atau DAILY." }, { status: 400 });
  }

  const talentaId = String(body.talentaId ?? "").trim().toUpperCase();
  if (!talentaId || talentaId.length > 100 || !/^[A-Z0-9][A-Z0-9._/-]*$/.test(talentaId)) {
    return NextResponse.json({ error: "Talenta ID wajib diisi dengan format yang valid." }, { status: 400 });
  }

  const name = String(authUser.user_metadata?.full_name ?? "").trim();
  if (!name || name.length > 120) {
    return NextResponse.json({ error: "Nama user belum tersedia." }, { status: 400 });
  }

  const { data: withinRateLimit, error: rateLimitError } = await supabase.rpc("consume_onboarding_rate_limit");
  if (rateLimitError) {
    return NextResponse.json({ error: "Pendaftaran belum bisa diproses. Coba lagi beberapa saat." }, { status: 503 });
  }
  if (!withinRateLimit) {
    return NextResponse.json(
      { error: "Terlalu banyak percobaan onboarding. Coba lagi beberapa menit lagi." },
      { status: 429, headers: { "Retry-After": "600" } },
    );
  }

  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("users")
    .select("id, name, role, status")
    .eq("auth_user_id", authUser.id)
    .maybeSingle();

  if (existing) {
    return NextResponse.json({ user: existing }, { headers: { "Cache-Control": "no-store" } });
  }

  const { data: created, error } = await admin
    .from("users")
    .insert({
      email: authUser.email.toLowerCase(),
      name,
      talenta_id: talentaId,
      role: body.role,
      status: "PENDING",
      auth_user_id: authUser.id,
    })
    .select("id, email, name, talenta_id, role, status")
    .single();

  if (error || !created) {
    if (error?.code === "23505") {
      return NextResponse.json({ error: "Talenta ID atau email sudah terhubung ke akun lain. Hubungi Admin jika ini akun kamu." }, { status: 409 });
    }
    console.error("[ONBOARDING_INSERT_ERROR]", {
      code: error?.code ?? null,
      message: error?.message ?? "No row returned",
      details: error?.details ?? null,
      hint: error?.hint ?? null,
      hasServiceKey: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
    });
    return NextResponse.json({ error: "Pendaftaran gagal disimpan. Coba lagi atau hubungi Admin." }, { status: 400 });
  }

  await admin.from("audit_logs").insert({
    actor_id: created.id,
    action: "SELF_SIGNUP_PENDING_APPROVAL",
    entity_type: "USER",
    entity_id: created.id,
    new_value: { email: created.email, name: created.name, talenta_id: created.talenta_id, role: created.role, status: created.status },
    metadata: { source: "self_signup" },
  });

  return NextResponse.json({ user: created }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
