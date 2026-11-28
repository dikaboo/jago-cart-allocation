import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { readJsonBody, sameOriginError } from "@/lib/http";

type CartStatusRequest = {
  cartId?: string;
  status?: "ACTIVE" | "UNAVAILABLE";
  reason?: "MAINTENANCE" | "DAMAGED" | "OTHER";
  notes?: string;
};

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();

  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login sudah berakhir." }, { status: 401 });
  }

  const parsedBody = await readJsonBody<CartStatusRequest>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  if (!body.cartId || !body.status) {
    return NextResponse.json({ error: "Cart dan status wajib dipilih." }, { status: 400 });
  }

  const { data, error } = await supabase.rpc("set_cart_status", {
    p_cart_id: body.cartId,
    p_status: body.status,
    p_reason: body.status === "UNAVAILABLE" ? body.reason ?? null : null,
    p_notes: body.status === "UNAVAILABLE" ? body.notes ?? null : null,
  });

  if (error) {
    return NextResponse.json({ error: adminCartErrorMessage(error.message) }, { status: 400 });
  }

  return NextResponse.json({ cart: Array.isArray(data) ? data[0] : data });
}

function adminCartErrorMessage(message: string) {
  const knownErrors: Record<string, string> = {
    ADMIN_ONLY: "Hanya Admin yang bisa mengubah status cart.",
    UNAVAILABLE_REASON_REQUIRED: "Alasan unavailable wajib dipilih.",
    CART_NOT_FOUND: "Cart tidak ditemukan.",
  };

  const code = Object.keys(knownErrors).find((item) => message.includes(item));
  return code ? knownErrors[code] : "Status cart gagal diubah. Coba refresh lalu ulangi.";
}
