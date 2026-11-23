"use client";

import { useRouter } from "next/navigation";

export function LogoutButton({ className = "" }: { className?: string }) {
  const router = useRouter();

  async function logout() {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    router.push("/connexion");
    router.refresh();
  }

  return <button className={`button-secondary ${className}`} onClick={logout}>Se déconnecter</button>;
}
