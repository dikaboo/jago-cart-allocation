import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { optionalTrimmedString, readJsonBody, sameOriginError } from "@/lib/http";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";

type OffDayBody = {
  cycleId?: string;
  reason?: string;
};

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login berakhir." }, { status: 401 });
  }

  const rateLimited = enforceRateLimit({
    scope: "off-day",
    identifier: `${authData.user.id}:${getClientIp(request)}`,
    limit: 12,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const parsed = await readJsonBody<OffDayBody>(request);
  if (!parsed.ok) return parsed.response;

  const cycleId = optionalTrimmedString(parsed.body.cycleId, 64);
  const reason = optionalTrimmedString(parsed.body.reason, 200);

  if (!cycleId) {
    return NextResponse.json({ error: "Siklus alokasi tidak ditemukan." }, { status: 400 });
  }

  const { data, error } = await supabase.rpc("declare_off_day", {
    p_cycle_id: cycleId,
    p_reason: reason || null,
  });

  if (error) {
    return NextResponse.json({ error: offDayErrorMessage(error.message) }, { status: 400 });
  }

  const row = Array.isArray(data) ? data[0] : data;
  return NextResponse.json({ ok: true, result: row }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login berakhir." }, { status: 401 });
  }

  const rateLimited = enforceRateLimit({
    scope: "off-day",
    identifier: `${authData.user.id}:${getClientIp(request)}`,
    limit: 12,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const parsed = await readJsonBody<OffDayBody>(request);
  if (!parsed.ok) return parsed.response;

  const cycleId = optionalTrimmedString(parsed.body.cycleId, 64);
  if (!cycleId) {
    return NextResponse.json({ error: "Siklus alokasi tidak ditemukan." }, { status: 400 });
  }

  const { error } = await supabase.rpc("cancel_off_day", {
    p_cycle_id: cycleId,
  });

  if (error) {
    return NextResponse.json({ error: offDayErrorMessage(error.message) }, { status: 400 });
  }

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

function offDayErrorMessage(message: string) {
  const known: Record<string, string> = {
    ACTIVE_USER_NOT_FOUND: "Akun aktif tidak ditemukan.",
    OFF_DAY_REGULAR_ONLY: "Fitur lepas cart libur hanya untuk mitra Regular.",
    CYCLE_NOT_FOUND: "Siklus alokasi tidak ditemukan.",
    CYCLE_FINALIZED: "Siklus alokasi sudah ditutup.",
    ALREADY_ALLOCATED_FOR_CYCLE: "Kamu sudah mengonfirmasi cart untuk siklus ini. Hubungi Admin jika berhalangan.",
    RELEASED_CART_ALREADY_TAKEN: "Cart peganganmu sudah dipinjam rekan lain untuk siklus ini sehingga tidak bisa dibatalkan otomatis.",
  };

  const key = Object.keys(known).find((item) => message.includes(item));
  return key ? known[key] : "Gagal memproses status libur. Pastikan migrasi database terbaru sudah dijalankan.";
}
