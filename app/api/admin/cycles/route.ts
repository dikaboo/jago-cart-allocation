import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { readJsonBody, sameOriginError } from "@/lib/http";

type CycleAction = "OPEN_REGULAR_NOW" | "OPEN_DAILY_NOW" | "CLOSE_NOW" | "RESTORE_NORMAL" | "RESET_NOW" | "SET_CUSTOM_WINDOW";

export async function POST(request: Request) {
  const originError = sameOriginError(request);
  if (originError) return originError;

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();

  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login sudah berakhir." }, { status: 401 });
  }

  type CycleRequest = {
    cycleId?: string;
    action?: CycleAction;
    regularStart?: string;
    regularEnd?: string;
    dailyStart?: string;
    dailyEnd?: string;
  };
  const parsedBody = await readJsonBody<CycleRequest>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  if (!body.cycleId || !body.action) {
    return NextResponse.json({ error: "Cycle dan action wajib dipilih." }, { status: 400 });
  }

  if (body.action === "SET_CUSTOM_WINDOW") {
    if (!body.regularStart || !body.regularEnd || !body.dailyStart || !body.dailyEnd) {
      return NextResponse.json({ error: "Semua waktu window wajib diisi." }, { status: 400 });
    }

    const timestamps = [body.regularStart, body.regularEnd, body.dailyStart, body.dailyEnd].map((value) => new Date(value));
    if (timestamps.some((value) => Number.isNaN(value.getTime()))) {
      return NextResponse.json({ error: "Format waktu window tidak valid." }, { status: 400 });
    }

    const { error } = await supabase.rpc("set_cycle_custom_window", {
      p_cycle_id: body.cycleId,
      p_regular_start: body.regularStart,
      p_regular_end: body.regularEnd,
      p_daily_start: body.dailyStart,
      p_daily_end: body.dailyEnd,
    });

    if (error) {
      return NextResponse.json({ error: cycleErrorMessage(error.message) }, { status: 400 });
    }

    return NextResponse.json({ success: true });
  }

  if (body.action === "RESET_NOW") {
    const { error } = await supabase.rpc("reset_cycle_now", {
      p_cycle_id: body.cycleId,
    });

    if (error) {
      return NextResponse.json({ error: cycleErrorMessage(error.message) }, { status: 400 });
    }

    return NextResponse.json({ success: true });
  }

  const { error } = await supabase.rpc("set_cycle_override", {
    p_cycle_id: body.cycleId,
    p_action: body.action,
  });

  if (error) {
    return NextResponse.json({ error: cycleErrorMessage(error.message) }, { status: 400 });
  }

  return NextResponse.json({ success: true });
}

function cycleErrorMessage(message: string) {
  const knownErrors: Record<string, string> = {
    ADMIN_ONLY: "Hanya Admin yang bisa mengubah window.",
    INVALID_CYCLE_ACTION: "Action window tidak valid.",
    INVALID_CUSTOM_WINDOW: "Urutan waktu tidak valid. Pastikan Regular selesai sebelum Daily mulai.",
    CUSTOM_WINDOW_IN_PAST: "Waktu Daily selesai tidak boleh sudah lewat.",
    CYCLE_NOT_FOUND: "Allocation cycle tidak ditemukan.",
  };

  const code = Object.keys(knownErrors).find((item) => message.includes(item));
  return code ? knownErrors[code] : "Window allocation gagal diubah. Coba refresh lalu ulangi.";
}
