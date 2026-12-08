
"use client";

import { type FormEvent, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useStartNavigation } from "@/app/providers";
import { homePathFor } from "@/lib/auth/permissions";
import type { UserRole } from "@/lib/auth/types";

const emptySubscribe = () => () => {};
function useHydrated() {
  return useSyncExternalStore(emptySubscribe, () => true, () => false);
}

export function LoginForm() {
  const router = useRouter();
  const startNavigation = useStartNavigation();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const hydrated = useHydrated();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setPending(true);
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: form.get("username"), password: form.get("password") }),
    });
    const payload = await response.json().catch(() => null);
    setPending(false);
    if (!response.ok) {
      setError(payload?.error?.message ?? "Impossible de vous connecter.");
      return;
    }
    const role = payload?.data?.role as UserRole | undefined;
    const destination = role ? homePathFor(role) : "/connexion";
    startNavigation();
    router.push(destination);
    router.refresh();
  }

  return (
    <form className="stack" method="post" onSubmit={submit}>
      <label>Nom d&apos;utilisateur<input name="username" autoComplete="username" required minLength={3} /></label>
      <label>Mot de passe<input name="password" type="password" autoComplete="current-password" required /></label>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <button type="submit" disabled={!hydrated || pending}>{pending ? "Connexion…" : "Se connecter"}</button>
    </form>
  );
}
