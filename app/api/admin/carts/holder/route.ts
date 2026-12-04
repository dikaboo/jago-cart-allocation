import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { optionalTrimmedString, readJsonBody, sameOriginError } from "@/lib/http";

type HolderBody = {
  cartId?: string;
  userId?: string | null;
};

type BulkHolderBody = {
  mappings?: Array<{
    cartId?: string;
    userId?: string;
  }>;
};

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login berakhir." }, { status: 401 });
  }

  const parsed = await readJsonBody<HolderBody>(request);
  if (!parsed.ok) return parsed.response;

  const cartId = optionalTrimmedString(parsed.body.cartId, 64);
  const rawUserId = parsed.body.userId;
  const userId = rawUserId ? optionalTrimmedString(rawUserId, 64) : null;

  if (!cartId) {
    return NextResponse.json({ error: "Cart wajib dipilih." }, { status: 400 });
  }

  const { data, error } = await supabase.rpc("admin_set_cart_holder", {
    p_cart_id: cartId,
    p_user_id: userId || null,
  });

  if (error) {
    return NextResponse.json({ error: holderErrorMessage(error.message) }, { status: 400 });
  }

  const row = Array.isArray(data) ? data[0] : data;
  return NextResponse.json({ cart: row }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login berakhir." }, { status: 401 });
  }

  const parsed = await readJsonBody<BulkHolderBody>(request, 128 * 1024);
  if (!parsed.ok) return parsed.response;

  const mappings = parsed.body.mappings;
  if (!Array.isArray(mappings) || mappings.length === 0 || mappings.length > 200) {
    return NextResponse.json({ error: "Data mapping tidak valid (maksimal 200 baris)." }, { status: 400 });
  }

  let updated = 0;
  for (const item of mappings) {
    const cartId = optionalTrimmedString(item?.cartId, 64);
    const userId = optionalTrimmedString(item?.userId, 64);
    if (!cartId || !userId) continue;

    const { error } = await supabase.rpc("admin_set_cart_holder", {
      p_cart_id: cartId,
      p_user_id: userId,
    });
    if (error) {
      return NextResponse.json({ error: holderErrorMessage(error.message) }, { status: 400 });
    }
    updated += 1;
  }

  return NextResponse.json({ ok: true, updated }, { headers: { "Cache-Control": "no-store" } });
}

function holderErrorMessage(message: string) {
  const known: Record<string, string> = {
    ADMIN_ONLY: "Hanya Admin yang dapat mengatur pemegang tetap cart.",
    CART_NOT_FOUND: "Unit cart tidak ditemukan.",
    HOLDER_MUST_BE_ACTIVE_REGULAR: "Pemegang tetap harus berupa akun aktif dengan peran REGULAR.",
  };
  const key = Object.keys(known).find((item) => message.includes(item));
  return key ? known[key] : "Gagal menyimpan pemegang tetap cart. Pastikan migration 0040 sudah dijalankan.";
}
