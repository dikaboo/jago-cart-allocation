"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function LogoutButton({ dark = false }: { dark?: boolean }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleLogout() {
    setLoading(true);
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <button
      className={`logout-button ${dark ? "logout-button-dark" : ""}`}
      disabled={loading}
      onClick={handleLogout}
      type="button"
    >
      {loading ? "Keluar..." : "Keluar"}
    </button>
  );
}
