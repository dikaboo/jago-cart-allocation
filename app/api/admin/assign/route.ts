import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { optionalTrimmedString, readJsonBody, sameOriginError } from "@/lib/http";

type ManualAssignRequest = {
  cycleId?: string;
  cartId?: string;
  userId?: string;
  reason?: string;
};

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();

  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login sudah berakhir." }, { status: 401 });
  }

  const parsedBody = await readJsonBody<ManualAssignRequest>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  if (!body.cycleId || !body.cartId || !body.userId) {
    return NextResponse.json({ error: "Cycle, jagoan, dan cart wajib dipilih." }, { status: 400 });
  }

  const reason = optionalTrimmedString(body.reason, 200);
  if (reason === null) return NextResponse.json({ error: "Alasan assign tidak valid." }, { status: 400 });

  const { data, error } = await supabase.rpc("admin_assign_cart", {
    p_cycle_id: body.cycleId,
    p_cart_id: body.cartId,
    p_user_id: body.userId,
    p_reason: reason || "ADMIN_MANUAL_ASSIGNMENT",
  });

  if (error) {
    return NextResponse.json({ error: manualAssignErrorMessage(error.message) }, { status: 400 });
  }

  const result = Array.isArray(data) ? data[0] : data;
  return NextResponse.json({ success: true, allocation: result });
}

function manualAssignErrorMessage(message: string) {
  const knownErrors: Record<string, string> = {
    ADMIN_ONLY: "Hanya Admin aktif yang bisa melakukan assign manual.",
    CYCLE_NOT_FOUND: "Allocation cycle tidak ditemukan.",
    CYCLE_FINALIZED: "Cycle sudah ditutup dan tidak bisa diubah.",
    TARGET_USER_INVALID: "Jagoan tidak aktif atau tidak eligible.",
    USER_ALREADY_ALLOCATED: "Jagoan tersebut sudah memiliki cart pada cycle ini.",
    CART_NOT_FOUND: "Cart tidak ditemukan.",
    CART_UNAVAILABLE: "Cart tersebut sedang unavailable.",
    CART_ALREADY_ALLOCATED: "Cart tersebut sudah dimiliki jagoan lain.",
  };

  const code = Object.keys(knownErrors).find((item) => message.includes(item));
  return code ? knownErrors[code] : "Assign manual gagal dilakukan. Coba refresh lalu ulangi.";
}
