import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { optionalTrimmedString, readJsonBody, sameOriginError } from "@/lib/http";

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();

  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login sudah berakhir." }, { status: 401 });
  }

  const parsedBody = await readJsonBody<{ cycleId?: string; userId?: string; sourceCartId?: string; reason?: string }>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  if (!body.cycleId || !body.userId || !body.sourceCartId) {
    return NextResponse.json({ error: "Cycle, user, dan cart maintenance wajib dipilih." }, { status: 400 });
  }

  const reason = optionalTrimmedString(body.reason, 200);
  if (reason === null) return NextResponse.json({ error: "Alasan replacement tidak valid." }, { status: 400 });

  const { data, error } = await supabase.rpc("create_replacement_session", {
    p_cycle_id: body.cycleId,
    p_user_id: body.userId,
    p_source_cart_id: body.sourceCartId,
    p_reason: reason || "MAINTENANCE",
  });

  if (error) {
    return NextResponse.json({ error: replacementErrorMessage(error.message) }, { status: 400 });
  }

  return NextResponse.json({ success: true, sessionId: data });
}

function replacementErrorMessage(message: string) {
  const knownErrors: Record<string, string> = {
    ADMIN_ONLY: "Hanya Admin yang bisa membuat replacement session.",
    REPLACEMENT_USER_INVALID: "User tidak aktif atau tidak eligible untuk replacement.",
    CYCLE_FINALIZED: "Cycle sudah ditutup.",
    CART_NOT_FOUND: "Cart tidak ditemukan.",
    SOURCE_CART_MUST_BE_UNAVAILABLE: "Cart sumber harus berstatus unavailable.",
    REPLACEMENT_SESSION_EXISTS: "User ini sudah punya replacement session aktif.",
    USER_ALREADY_ALLOCATED: "User sudah memiliki allocation aktif pada cart lain.",
    REPLACEMENT_WINDOW_UNAVAILABLE: "Replacement window tidak tersedia untuk cycle ini.",
  };

  const code = Object.keys(knownErrors).find((item) => message.includes(item));
  return code ? knownErrors[code] : "Replacement session gagal dibuat.";
}
