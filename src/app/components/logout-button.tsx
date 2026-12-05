"use client";

import { useRouter } from "next/navigation";
import { clearQueryCache } from "@/app/providers";
import { clearSeenNotificationsCache } from "./notification-bell";

export function LogoutButton({ className = "" }: { className?: string }) {
  const router = useRouter();

  async function logout() {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    // Clear all authenticated query data and toast deduplication state before navigating
    clearQueryCache();
    clearSeenNotificationsCache();
    router.push("/connexion");
    router.refresh();
  }

  return (
    <button className={`button-secondary ${className}`} onClick={logout}>
      Se déconnecter
    </button>
  );
}
