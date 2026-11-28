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

  const params = new URL(request.url).searchParams;
  const date = params.get("date");
  const from = params.get("from");
  const to = params.get("to");
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;

  if (date && (from || to)) {
    return NextResponse.json({ error: "Gunakan tanggal tunggal atau range tanggal, bukan keduanya." }, { status: 400 });
  }

  if ([date, from, to].some((value) => value !== null && !datePattern.test(value))) {
    return NextResponse.json({ error: "Format tanggal history tidak valid." }, { status: 400 });
  }

  if ((from && !to) || (!from && to)) {
    return NextResponse.json({ error: "Tanggal mulai dan tanggal akhir wajib diisi." }, { status: 400 });
  }

  if (from && to) {
    const start = Date.parse(`${from}T00:00:00Z`);
    const end = Date.parse(`${to}T00:00:00Z`);
    const maxRangeMs = 31 * 24 * 60 * 60 * 1000;
    if (start > end) {
      return NextResponse.json({ error: "Tanggal mulai tidak boleh setelah tanggal akhir." }, { status: 400 });
    }
    if (end - start > maxRangeMs) {
      return NextResponse.json({ error: "Range export maksimal 31 hari." }, { status: 400 });
    }
  }

  const select = "id, allocation_date, cart_number, employee_id, user_email, user_name, role, allocation_type, status, allocated_at, affected_at, affected_reason";
  const buildQuery = () => supabase
    .from("allocation_history")
    .select(select)
    .order("allocated_at", { ascending: false });

  if (from && to) {
    // Supabase projects commonly cap a single response at 1,000 rows. Page
    // through the range so a weekly/monthly CSV is complete.
    const pageSize = 1000;
    const rangeRows: unknown[] = [];

    for (let offset = 0; offset < 10000; offset += pageSize) {
      const { data, error } = await buildQuery()
        .gte("allocation_date", from)
        .lte("allocation_date", to)
        .range(offset, offset + pageSize - 1);

      if (error) {
        return NextResponse.json({ error: "History gagal dimuat." }, { status: 500 });
      }

      rangeRows.push(...(data ?? []));
      if (!data || data.length < pageSize) break;
    }

    return NextResponse.json({ rows: rangeRows }, { headers: { "Cache-Control": "no-store" } });
  }

  const historyQuery = date
    ? buildQuery().eq("allocation_date", date).limit(500)
    : buildQuery().limit(100);
  const { data, error } = await historyQuery;

  if (error) {
    return NextResponse.json({ error: "History gagal dimuat." }, { status: 500 });
  }

  return NextResponse.json({ rows: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}
