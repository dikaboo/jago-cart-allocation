import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();

  if (!authData.user) {
    return NextResponse.json({ error: "Sesi login sudah berakhir." }, { status: 401 });
  }

  const { data: actor, error: actorError } = await supabase
    .from("users")
    .select("role, status")
    .eq("auth_user_id", authData.user.id)
    .maybeSingle();

  if (actorError || actor?.role !== "ADMIN" || actor.status !== "ACTIVE") {
    return NextResponse.json({ error: "Hanya Admin aktif yang bisa melihat history." }, { status: 403 });
  }

  const date = new URL(request.url).searchParams.get("date");
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Tanggal history tidak valid." }, { status: 400 });
  }

  let historyQuery = supabase
    .from("allocation_history")
    .select("id, allocation_date, cart_number, employee_id, user_email, user_name, role, allocation_type, status, allocated_at, affected_at, affected_reason")
    .order("allocated_at", { ascending: false });

  if (date) {
    historyQuery = historyQuery.eq("allocation_date", date).limit(500);
  } else {
    historyQuery = historyQuery.limit(100);
  }

  const { data, error } = await historyQuery;

  if (error) {
    return NextResponse.json({ error: "History gagal dimuat." }, { status: 500 });
  }

  return NextResponse.json({ rows: data ?? [] });
}
