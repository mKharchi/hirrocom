"use client";

import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import type { SafeUser } from "@/lib/auth/types";

export function UsersPanel({ initialUsers }: { initialUsers: SafeUser[] }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setError("");
    setPending(true);
    const data = new FormData(form);
    const response = await fetch("/api/v1/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: data.get("name"), username: data.get("username"), password: data.get("password") }),
    });
    const payload = await response.json().catch(() => null);
    setPending(false);
    if (!response.ok) {
      setError(payload?.error?.message ?? "Impossible de créer l'utilisateur.");
      return;
    }
    form.reset();
    router.refresh();
  }

  return (
    <div className="admin-grid">
      <section className="card">
        <h2>Créer un commercial</h2>
        <p className="muted">Un commercial peut se connecter et créer des commandes lors de la prochaine itération.</p>
        <form className="stack" onSubmit={createUser}>
          <label>Nom complet<input name="name" required minLength={2} /></label>
          <label>Nom d&apos;utilisateur<input name="username" required minLength={3} pattern="[A-Za-z0-9._-]+" /></label>
          <label>Mot de passe<input name="password" type="password" required minLength={12} autoComplete="new-password" /></label>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          <button type="submit" disabled={pending}>{pending ? "Création…" : "Créer le compte"}</button>
        </form>
      </section>
      <section className="card">
        <h2>Comptes existants</h2>
        <div className="table-wrap"><table><thead><tr><th>Nom</th><th>Identifiant</th><th>Rôle</th></tr></thead><tbody>{initialUsers.map((item) => <tr key={item.id}><td>{item.name}</td><td>{item.username}</td><td>{item.role === "ADMIN" ? "Administrateur" : "Commercial"}</td></tr>)}</tbody></table></div>
      </section>
    </div>
  );
}
