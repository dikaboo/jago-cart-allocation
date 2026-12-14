import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { readJsonBody, sameOriginError } from "@/lib/http";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";

type AllocationRequest = {
  cycleId?: string;
  cartId?: string;
};

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();

  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login sudah berakhir." }, { status: 401 });
  }

  const rateLimited = enforceRateLimit({
    scope: "allocations",
    identifier: `${authData.user.id}:${getClientIp(request)}`,
    limit: 15,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const parsedBody = await readJsonBody<AllocationRequest>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  if (!body.cycleId || !body.cartId) {
    return NextResponse.json({ error: "Cycle dan cart wajib dipilih." }, { status: 400 });
  }

  const { data, error } = await supabase.rpc("allocate_cart", {
    p_cycle_id: body.cycleId,
    p_cart_id: body.cartId,
  });

  if (error) {
    console.error("Allocation RPC failed:", error.message);
    return NextResponse.json(
      {
        error: allocationErrorMessage(error.message),
        debug: process.env.NODE_ENV === "development" ? error.message : undefined,
      },
      { status: 400 },
    );
  }

  const allocation = Array.isArray(data) ? data[0] : data;
  return NextResponse.json({ allocation }, { headers: { "Cache-Control": "no-store" } });
}

function allocationErrorMessage(message: string) {
  const knownErrors: Record<string, string> = {
    ACTIVE_USER_NOT_FOUND: "User aktif belum terhubung ke akun login.",
    ADMIN_CANNOT_ALLOCATE: "Admin tidak melakukan allocation.",
    CYCLE_NOT_FOUND: "Allocation cycle tidak ditemukan.",
    CYCLE_FINALIZED: "Cycle sudah ditutup.",
    ALLOCATION_WINDOW_CLOSED: "Window allocation untuk role kamu sedang tidak dibuka.",
    CART_NOT_FOUND: "Cart tidak ditemukan.",
    CART_UNAVAILABLE: "Cart sedang unavailable dan tidak bisa dipakai.",
    CART_ALREADY_ALLOCATED: "Cart ini sudah diambil user lain.",
    USER_ALREADY_ALLOCATED: "Kamu sudah mendapatkan cart untuk cycle ini.",
    REPLACEMENT_WINDOW_CLOSED: "Replacement Window untuk kamu belum dibuka atau sudah ditutup.",
    REPLACEMENT_WINDOW_ACTIVE: "Replacement Window sedang berlangsung. Tunggu user terdampak memilih cart pengganti.",
    NOT_ASSIGNED_HOME_CART: "Kamu hanya dapat mengonfirmasi cart pegangan tetap milikmu sendiri. Gunakan fitur Tukar Cart bila ingin bertukar unit.",
    CART_RESERVED_FOR_HOLDER: "Cart ini merupakan pegangan tetap mitra Regular lain dan tidak dapat diambil langsung.",
    USER_DECLARED_OFF_DAY: "Kamu sedang berstatus Libur untuk siklus ini. Batalkan status libur terlebih dahulu jika ingin memilih cart.",
  };

  const code = Object.keys(knownErrors).find((item) => message.includes(item));
  return code ? knownErrors[code] : "Allocation gagal. Coba refresh lalu ulangi.";
}
