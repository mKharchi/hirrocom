"use client";

import { useRouter } from "next/navigation";

export function LogoutButton() {
  const router = useRouter();

  async function logout() {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    router.push("/connexion");
    router.refresh();
  }

  return <button className="button-secondary" onClick={logout}>Se déconnecter</button>;
}
