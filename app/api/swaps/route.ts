import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { optionalTrimmedString, readJsonBody, sameOriginError } from "@/lib/http";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";
import { getVapidConfig, sendWebPushNotification } from "@/lib/web-push";

type CreateSwapBody = {
  cycleId?: string;
  targetCartId?: string;
  note?: string;
};

type RespondSwapBody = {
  requestId?: string;
  decision?: "ACCEPT" | "ACCEPT_LEND" | "REJECT" | "CANCEL";
};

async function notifyUserViaPush(userId: string, title: string, body: string, tag: string) {
  const vapid = getVapidConfig();
  if (!vapid) return;

  try {
    const admin = createAdminClient();
    const { data: subs } = await admin
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("user_id", userId);

    if (!subs?.length) return;

    const expiredIds: string[] = [];
    await Promise.all(
      subs.map(async (sub) => {
        const res = await sendWebPushNotification(
          { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
          { title, body, tag, url: "/" },
          vapid,
        );
        if (!res.ok && res.expired) expiredIds.push(sub.id);
      }),
    );

    if (expiredIds.length) {
      await admin.from("push_subscriptions").delete().in("id", expiredIds);
    }
  } catch {
    // Non-blocking: swap transaction already succeeded in DB
  }
}

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login berakhir." }, { status: 401 });
  }

  const rateLimited = enforceRateLimit({
    scope: "swaps",
    identifier: `${authData.user.id}:${getClientIp(request)}`,
    limit: 15,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const parsed = await readJsonBody<CreateSwapBody>(request);
  if (!parsed.ok) return parsed.response;

  const cycleId = optionalTrimmedString(parsed.body.cycleId, 64);
  const targetCartId = optionalTrimmedString(parsed.body.targetCartId, 64);
  const note = optionalTrimmedString(parsed.body.note, 200);

  if (!cycleId || !targetCartId) {
    return NextResponse.json({ error: "Siklus dan cart tujuan wajib dipilih." }, { status: 400 });
  }

  const { data: swapId, error } = await supabase.rpc("create_cart_swap_request", {
    p_cycle_id: cycleId,
    p_target_cart_id: targetCartId,
    p_note: note || null,
  });

  if (error) {
    return NextResponse.json({ error: swapErrorMessage(error.message) }, { status: 400 });
  }

  // Best-effort push notification to target partner
  const { data: swapRow } = await supabase
    .from("cart_swap_requests")
    .select("id, requester_user_id, target_user_id, requester_cart_id, target_cart_id")
    .eq("id", swapId)
    .maybeSingle();

  if (swapRow) {
    const [{ data: me }, { data: carts }] = await Promise.all([
      supabase.from("users").select("name").eq("id", swapRow.requester_user_id).maybeSingle(),
      supabase
        .from("carts")
        .select("id, cart_number")
        .in("id", [swapRow.requester_cart_id, swapRow.target_cart_id]),
    ]);
    const myCart = carts?.find((c) => c.id === swapRow.requester_cart_id)?.cart_number ?? "cart";
    const theirCart = carts?.find((c) => c.id === swapRow.target_cart_id)?.cart_number ?? "cart";
    void notifyUserViaPush(
      swapRow.target_user_id,
      `Ajakan Tukar Cart dari ${me?.name ?? "Mitra"}`,
      `Mengajak tukar ${myCart} dengan ${theirCart} kamu untuk siklus besok. Buka aplikasi untuk Setujui/Tolak.`,
      `jago-swap-req-${swapRow.id}`,
    );
  }

  return NextResponse.json({ ok: true, swapId }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login berakhir." }, { status: 401 });
  }

  const rateLimited = enforceRateLimit({
    scope: "swaps",
    identifier: `${authData.user.id}:${getClientIp(request)}`,
    limit: 15,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const parsed = await readJsonBody<RespondSwapBody>(request);
  if (!parsed.ok) return parsed.response;

  const requestId = optionalTrimmedString(parsed.body.requestId, 64);
  const decision = parsed.body.decision;

  if (!requestId || !decision || !["ACCEPT", "ACCEPT_LEND", "REJECT", "CANCEL"].includes(decision)) {
    return NextResponse.json({ error: "Permintaan respon tukar cart tidak valid." }, { status: 400 });
  }

  const { data: beforeSwap } = await supabase
    .from("cart_swap_requests")
    .select("id, requester_user_id, target_user_id, requester_cart_id, target_cart_id")
    .eq("id", requestId)
    .maybeSingle();

  const { data, error } = await supabase.rpc("respond_cart_swap_request", {
    p_request_id: requestId,
    p_decision: decision,
  });

  if (error) {
    return NextResponse.json({ error: swapErrorMessage(error.message) }, { status: 400 });
  }

  if (beforeSwap && (decision === "ACCEPT" || decision === "ACCEPT_LEND" || decision === "REJECT")) {
    const { data: carts } = await supabase
      .from("carts")
      .select("id, cart_number")
      .in("id", [beforeSwap.requester_cart_id, beforeSwap.target_cart_id]);
    const targetCartNum = carts?.find((c) => c.id === beforeSwap.target_cart_id)?.cart_number ?? "cart";

    if (decision === "ACCEPT") {
      void notifyUserViaPush(
        beforeSwap.requester_user_id,
        "Tukar Cart Disetujui!",
        `Pertukaran disetujui kedua pihak. Untuk siklus ini kamu resmi memakai ${targetCartNum}.`,
        `jago-swap-res-${beforeSwap.id}`,
      );
    } else if (decision === "ACCEPT_LEND") {
      void notifyUserViaPush(
        beforeSwap.requester_user_id,
        "Pinjam Cart Disetujui!",
        `Pemilik ${targetCartNum} libur besok dan meminjamkan unitnya untukmu pada siklus ini.`,
        `jago-swap-res-${beforeSwap.id}`,
      );
    } else {
      void notifyUserViaPush(
        beforeSwap.requester_user_id,
        "Permintaan Tukar/Pinjam Ditolak",
        `Ajakan ke ${targetCartNum} belum disetujui. Cart kamu tetap seperti semula.`,
        `jago-swap-res-${beforeSwap.id}`,
      );
    }
  }

  const row = Array.isArray(data) ? data[0] : data;
  return NextResponse.json({ ok: true, result: row }, { headers: { "Cache-Control": "no-store" } });
}

function swapErrorMessage(message: string) {
  const known: Record<string, string> = {
    ACTIVE_USER_NOT_FOUND: "Akun aktif tidak ditemukan.",
    SWAP_REGULAR_ONLY: "Fitur tukar cart khusus untuk mitra dengan peran REGULAR.",
    CYCLE_FINALIZED: "Siklus alokasi sudah ditutup.",
    SWAP_WINDOW_CLOSED: "Tukar cart hanya dapat dilakukan selama jendela sesi Regular berlangsung.",
    REQUESTER_HAS_NO_CART: "Kamu belum memiliki cart pegangan tetap untuk dipertukarkan.",
    CANNOT_SWAP_SAME_CART: "Tidak dapat menukar dengan cart milik sendiri.",
    REQUESTER_CART_UNAVAILABLE: "Cart peganganmu sedang berstatus tidak tersedia (gunakan sesi Replacement).",
    CART_NOT_FOUND: "Cart tujuan tidak ditemukan.",
    CART_UNAVAILABLE: "Salah satu cart sedang tidak tersedia (maintenance/rusak).",
    TARGET_CART_HAS_NO_OWNER: "Cart tujuan belum memiliki pemegang Regular aktif untuk diajak tukar.",
    TARGET_USER_INVALID: "Pemegang cart tujuan sedang tidak aktif.",
    SWAP_ALREADY_PENDING: "Kamu masih memiliki 1 pengajuan tukar cart yang menunggu jawaban. Batalkan dulu jika ingin mengganti tujuan.",
    SWAP_NOT_FOUND: "Data permintaan tukar tidak ditemukan.",
    SWAP_NO_LONGER_PENDING: "Permintaan tukar ini sudah selesai diproses atau dibatalkan.",
    ONLY_REQUESTER_CAN_CANCEL: "Hanya pengaju yang dapat membatalkan permintaan ini.",
    ONLY_TARGET_CAN_RESPOND: "Hanya pemilik cart tujuan yang dapat menyetujui atau menolak.",
    SWAP_CART_OWNERSHIP_CHANGED: "Status kepemilikan salah satu cart telah berubah.",
  };
  const key = Object.keys(known).find((item) => message.includes(item));
  return key ? known[key] : "Gagal memproses tukar cart. Coba muat ulang halaman.";
}
