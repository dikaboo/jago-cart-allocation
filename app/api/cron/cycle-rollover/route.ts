import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");

  if (!cronSecret || authorization !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createAdminClient();
  const { data: cycleId, error } = await supabase.rpc("ensure_next_allocation_cycle");

  if (error) {
    console.error("Cycle rollover failed", error.message);
    return NextResponse.json({ error: "Cycle rollover gagal diproses." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, cycleId }, { headers: { "Cache-Control": "no-store" } });
}
