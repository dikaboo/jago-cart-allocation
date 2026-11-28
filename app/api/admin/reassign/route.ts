import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { optionalTrimmedString, readJsonBody, sameOriginError } from "@/lib/http";

type ReassignRequest = {
  cycleId?: string;
  allocationId?: string;
  targetUserId?: string;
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

  const parsedBody = await readJsonBody<ReassignRequest>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  if (!body.cycleId || !body.allocationId || !body.targetUserId) {
    return NextResponse.json({ error: "Cycle, allocation, dan user tujuan wajib dipilih." }, { status: 400 });
  }

  const reason = optionalTrimmedString(body.reason, 200);
  if (reason === null) return NextResponse.json({ error: "Alasan reassign tidak valid." }, { status: 400 });

  const { data, error } = await supabase.rpc("admin_reassign_cart", {
    p_cycle_id: body.cycleId,
    p_allocation_id: body.allocationId,
    p_target_user_id: body.targetUserId,
    p_reason: reason || "ADMIN_REASSIGNMENT",
  });

  if (error) {
    return NextResponse.json({ error: reassignErrorMessage(error.message) }, { status: 400 });
  }

  const result = Array.isArray(data) ? data[0] : data;
  return NextResponse.json({ success: true, allocation: result });
}

function reassignErrorMessage(message: string) {
  const knownErrors: Record<string, string> = {
    ADMIN_ONLY: "Hanya Admin aktif yang bisa melakukan reassign.",
    CYCLE_FINALIZED: "Cycle sudah ditutup dan tidak bisa dikoreksi.",
    ALLOCATION_NOT_ACTIVE: "Allocation lama sudah tidak aktif atau sudah dikoreksi.",
    TARGET_USER_INVALID: "User tujuan tidak aktif atau tidak eligible.",
    TARGET_ALREADY_ALLOCATED: "User tujuan sudah memiliki cart pada cycle ini.",
    CART_UNAVAILABLE: "Cart tersebut sudah unavailable dan tidak bisa dipindahkan.",
    ALLOCATION_NOT_FOUND: "Allocation tidak ditemukan pada cycle ini.",
  };

  const code = Object.keys(knownErrors).find((item) => message.includes(item));
  return code ? knownErrors[code] : "Reassign cart gagal dilakukan.";
}
