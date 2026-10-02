import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

type AllocationRequest = {
  cycleId?: string;
  cartId?: string;
};

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();

  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login sudah berakhir." }, { status: 401 });
  }

  let body: AllocationRequest;
  try {
    body = await request.json() as AllocationRequest;
  } catch {
    return NextResponse.json({ error: "Request tidak valid." }, { status: 400 });
  }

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
  return NextResponse.json({ allocation });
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
  };

  const code = Object.keys(knownErrors).find((item) => message.includes(item));
  return code ? knownErrors[code] : "Allocation gagal. Coba refresh lalu ulangi.";
}
