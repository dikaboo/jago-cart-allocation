import { createClient } from "@/lib/supabase/client";

type RealtimeEvent =
  | "cycle_updated"
  | "cart_updated"
  | "replacement_updated"
  | "allocation_updated"
  | "swap_updated"
  | "announcement_updated"
  | "off_day_updated";

export async function broadcastRealtimeEvent(event: RealtimeEvent, payload: Record<string, unknown>) {
  const supabase = createClient();
  const channel = supabase.channel("allocation-updates", { config: { private: true } });

  try {
    await supabase.realtime.setAuth();
    // Send through the Realtime REST endpoint instead of opening a second
    // WebSocket channel with the same topic that the dashboard listener uses.
    // This avoids a race where the admin action succeeds but the control event
    // is lost while the second channel is still joining.
    const result = await channel.httpSend(event, payload) as { success?: boolean };
    return result.success === true;
  } catch {
    return false;
  } finally {
    void supabase.removeChannel(channel);
  }
}
