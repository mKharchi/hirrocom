"use client";

import { useRouter } from "next/navigation";
import { clearQueryCache, useStartNavigation } from "@/app/providers";
import { clearSeenNotificationsCache } from "./notification-bell";

export function LogoutButton({ className = "" }: { className?: string }) {
  const router = useRouter();
  const startNavigation = useStartNavigation();

  async function logout() {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    // Clear all authenticated query data and toast deduplication state before navigating
    clearQueryCache();
    clearSeenNotificationsCache();
    startNavigation();
    router.push("/connexion");
    router.refresh();
  }

  return (
    <button className={`button-secondary ${className}`} onClick={logout}>
      Se déconnecter
    </button>
  );
}
