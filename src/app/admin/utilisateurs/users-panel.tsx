"use client";

import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import type { SafeUser } from "@/lib/auth/types";
import { ROLE_LABELS } from "@/lib/auth/permissions";

const CREATABLE_ROLES = [
  { value: "COMMERCIAL", label: ROLE_LABELS.COMMERCIAL },
  { value: "STOCK_MANAGER", label: ROLE_LABELS.STOCK_MANAGER },
] as const;

type CreatableRole = (typeof CREATABLE_ROLES)[number]["value"];

function roleBadgeClass(role: string): string {
  switch (role) {
    case "SUPERADMIN": return "badge badge-info";
    case "PRODUCT_MANAGER": return "badge badge-warning";
    case "ORDER_MANAGER": return "badge badge-info";
    case "STOCK_MANAGER": return "badge badge-warning";
    default: return "badge badge-muted";
  }
}

export function UsersPanel({ initialUsers }: { initialUsers: SafeUser[] }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [selectedRole, setSelectedRole] = useState<CreatableRole>("COMMERCIAL");

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setError("");
    setPending(true);
    const data = new FormData(form);
    const response = await fetch("/api/v1/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: data.get("name"),
        username: data.get("username"),
        password: data.get("password"),
        role: selectedRole,
      }),
    });
    const payload = await response.json().catch(() => null);
    setPending(false);
    if (!response.ok) {
      setError(payload?.error?.message ?? "Impossible de créer l'utilisateur.");
      return;
    }
    form.reset();
    setSelectedRole("COMMERCIAL");
    router.refresh();
  }

  return (
    <div className="admin-grid">
      <section className="card user-create-card">
        <h2>Créer un compte</h2>
        <p className="muted">Créez un compte commercial ou gestionnaire de stock.</p>
        <form className="stack" onSubmit={createUser}>
          <label>Nom complet<input name="name" required minLength={2} /></label>
          <label>Nom d&apos;utilisateur<input name="username" required minLength={3} pattern="[A-Za-z0-9._-]+" /></label>
          <label>Mot de passe<input name="password" type="password" required minLength={12} autoComplete="new-password" /></label>
          <label>
            Rôle
            <select
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value as CreatableRole)}
              style={{ width: "100%", marginTop: ".35rem", padding: ".7rem .75rem", border: "1px solid var(--border)", borderRadius: "8px", background: "white", font: "inherit" }}
            >
              {CREATABLE_ROLES.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          </label>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          <button type="submit" disabled={pending}>{pending ? "Création…" : "Créer le compte"}</button>
        </form>
      </section>
      <section className="card">
        <h2>Comptes existants ({initialUsers.length})</h2>
        <div className="responsive-table-container">
          <div className="table-desktop-view table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nom</th>
                  <th>Identifiant</th>
                  <th>Rôle</th>
                </tr>
              </thead>
              <tbody>
                {initialUsers.length === 0 ? (
                  <tr>
                    <td colSpan={3} style={{ textAlign: "center", color: "var(--muted)", padding: "2rem" }}>
                      Aucun utilisateur trouvé.
                    </td>
                  </tr>
                ) : (
                  initialUsers.map((item) => (
                    <tr key={item.id}>
                      <td><strong>{item.name}</strong></td>
                      <td><code>{item.username}</code></td>
                      <td>
                        <span className={roleBadgeClass(item.role)}>
                          {ROLE_LABELS[item.role] ?? item.role}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="table-cards-view">
            {initialUsers.length === 0 ? (
              <div className="table-cards-empty">Aucun utilisateur trouvé.</div>
            ) : (
              initialUsers.map((item) => (
                <article key={item.id} className="table-card">
                  <div className="table-card-header">
                    <div className="table-card-title-group">
                      <span className="table-card-id">#{item.id}</span>
                      <h3 className="table-card-title">{item.name}</h3>
                    </div>
                    <span className={roleBadgeClass(item.role)}>
                      {ROLE_LABELS[item.role] ?? item.role}
                    </span>
                  </div>
                  <div className="table-card-grid">
                    <div className="table-card-field">
                      <span className="table-card-label">Identifiant</span>
                      <span className="table-card-value font-mono">@{item.username}</span>
                    </div>
                    <div className="table-card-field">
                      <span className="table-card-label">Rôle</span>
                      <span className="table-card-value">
                        {ROLE_LABELS[item.role] ?? item.role}
                      </span>
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
