"use client";

import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { USER_ROLES, type ManagedUser, type UserRole } from "@/lib/auth/types";
import { ROLE_LABELS } from "@/lib/auth/permissions";

function roleBadgeClass(role: string): string {
  switch (role) {
    case "SUPERADMIN":
      return "badge badge-info";
    case "PRODUCT_MANAGER":
      return "badge badge-warning";
    case "ORDER_MANAGER":
      return "badge badge-info";
    case "STOCK_MANAGER":
      return "badge badge-warning";
    default:
      return "badge badge-muted";
  }
}

type UsersPanelProps = {
  initialUsers: ManagedUser[];
  initialNextCursor: number | null;
  currentUserId: number;
};

export function UsersPanel({
  initialUsers,
  initialNextCursor,
  currentUserId,
}: UsersPanelProps) {
  const router = useRouter();
  const [users, setUsers] = useState<ManagedUser[]>(initialUsers);
  const [nextCursor, setNextCursor] = useState<number | null>(initialNextCursor);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [selectedRole, setSelectedRole] = useState<UserRole>("COMMERCIAL");

  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [pending, setPending] = useState(false);

  const [deletingUser, setDeletingUser] = useState<ManagedUser | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const isEditingSelf = editingUser?.id === currentUserId;

  function resetForm() {
    setEditingUser(null);
    setName("");
    setUsername("");
    setPassword("");
    setSelectedRole("COMMERCIAL");
    setError("");
  }

  function startEditing(item: ManagedUser) {
    setEditingUser(item);
    setName(item.name);
    setUsername(item.username);
    setPassword("");
    setSelectedRole(item.role);
    setError("");
    setStatusMessage("");
  }

  async function fetchUsersPage(options: { includeArchived: boolean; cursor?: number }) {
    const params = new URLSearchParams({ limit: "25" });
    if (options.includeArchived) params.set("includeArchived", "true");
    if (options.cursor) params.set("cursor", String(options.cursor));

    const response = await fetch(`/api/v1/users?${params.toString()}`);
    if (!response.ok) return null;
    return (await response.json()) as { data: ManagedUser[]; nextCursor: number | null };
  }

  async function handleToggleArchived(checked: boolean) {
    setIncludeArchived(checked);
    setLoadingList(true);
    setError("");
    const result = await fetchUsersPage({ includeArchived: checked });
    setLoadingList(false);
    if (result) {
      setUsers(result.data);
      setNextCursor(result.nextCursor);
    }
  }

  async function handleLoadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    const result = await fetchUsersPage({ includeArchived, cursor: nextCursor });
    setLoadingMore(false);
    if (result) {
      setUsers((prev) => {
        const seen = new Set(prev.map((u) => u.id));
        const added = result.data.filter((u) => !seen.has(u.id));
        return [...prev, ...added];
      });
      setNextCursor(result.nextCursor);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setStatusMessage("");
    setPending(true);

    try {
      if (editingUser) {
        const body: {
          name: string;
          username: string;
          role?: UserRole;
          password?: string;
        } = {
          name,
          username,
        };
        if (!isEditingSelf) {
          body.role = selectedRole;
        }
        if (password !== "") {
          body.password = password;
        }

        const response = await fetch(`/api/v1/users/${editingUser.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          setError(payload?.error?.message ?? "Impossible de mettre à jour le compte.");
          return;
        }

        const updatedUser = payload.data as ManagedUser;
        setUsers((prev) => prev.map((u) => (u.id === updatedUser.id ? updatedUser : u)));
        resetForm();
        setStatusMessage("Compte mis à jour.");
        router.refresh();
      } else {
        const response = await fetch("/api/v1/users", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            username,
            password,
            role: selectedRole,
          }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          setError(payload?.error?.message ?? "Impossible de créer l'utilisateur.");
          return;
        }

        const createdUser = payload.data as ManagedUser;
        setUsers((prev) => {
          if (nextCursor !== null || prev.some((u) => u.id === createdUser.id)) {
            return prev;
          }
          return [...prev, createdUser];
        });
        if (nextCursor !== null) {
          const refreshed = await fetchUsersPage({ includeArchived });
          if (refreshed) {
            setUsers(refreshed.data);
            setNextCursor(refreshed.nextCursor);
          }
        }
        resetForm();
        setStatusMessage("Compte créé avec succès.");
        router.refresh();
      }
    } finally {
      setPending(false);
    }
  }

  function openDeleteModal(item: ManagedUser) {
    setDeleteError("");
    setStatusMessage("");
    setDeletingUser(item);
  }

  async function confirmDelete() {
    if (!deletingUser) return;
    setDeleteError("");
    setDeletePending(true);

    try {
      const response = await fetch(`/api/v1/users/${deletingUser.id}`, {
        method: "DELETE",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        setDeleteError(payload?.error?.message ?? "Impossible de supprimer ce compte.");
        return;
      }

      const mode = payload?.data?.mode as "deleted" | "archived" | undefined;
      if (editingUser?.id === deletingUser.id) {
        resetForm();
      }

      if (mode === "archived" && includeArchived) {
        setUsers((prev) =>
          prev.map((u) =>
            u.id === deletingUser.id ? { ...u, isActive: false, archivedAt: new Date() } : u
          )
        );
      } else {
        setUsers((prev) => prev.filter((u) => u.id !== deletingUser.id));
      }

      setStatusMessage(
        mode === "archived"
          ? "Compte archivé (lié à des commandes existantes)."
          : "Compte supprimé définitivement."
      );
      setDeletingUser(null);
      router.refresh();
    } finally {
      setDeletePending(false);
    }
  }

  return (
    <div className="admin-grid">
      <section className="card user-create-card">
        <h2>{editingUser ? "Modifier le compte" : "Créer un compte"}</h2>
        <p className="muted">
          {editingUser
            ? `Modifiez les informations du compte @${editingUser.username}.`
            : "Créez un compte utilisateur et attribuez-lui son rôle."}
        </p>

        <form className="stack" onSubmit={handleSubmit}>
          <label>
            Nom complet
            <input
              name="name"
              required
              minLength={2}
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={pending}
            />
          </label>
          <label>
            Nom d&apos;utilisateur
            <input
              name="username"
              required
              minLength={3}
              maxLength={64}
              pattern="[A-Za-z0-9._-]+"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={pending}
            />
          </label>
          <label>
            {editingUser
              ? "Nouveau mot de passe (laisser vide pour conserver)"
              : "Mot de passe"}
            <input
              name="password"
              type="password"
              required={!editingUser}
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={pending}
            />
          </label>
          <label>
            Rôle
            <select
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value as UserRole)}
              disabled={pending || isEditingSelf}
              style={{
                width: "100%",
                marginTop: ".35rem",
                padding: ".7rem .75rem",
                border: "1px solid var(--border)",
                borderRadius: "8px",
                background: isEditingSelf ? "#f5f4f1" : "white",
                font: "inherit",
              }}
            >
              {USER_ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </select>
            {isEditingSelf ? (
              <span className="muted" style={{ display: "block", marginTop: ".35rem", fontSize: ".8rem", fontWeight: 400 }}>
                Vous ne pouvez pas modifier votre propre rôle.
              </span>
            ) : null}
          </label>

          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}

          <div style={{ display: "flex", gap: ".6rem", flexWrap: "wrap" }}>
            <button type="submit" disabled={pending}>
              {pending
                ? editingUser
                  ? "Enregistrement…"
                  : "Création…"
                : editingUser
                ? "Enregistrer"
                : "Créer le compte"}
            </button>
            {editingUser ? (
              <button
                type="button"
                className="button-secondary"
                onClick={resetForm}
                disabled={pending}
              >
                Annuler
              </button>
            ) : null}
          </div>
        </form>
      </section>

      <section className="card">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: ".8rem",
            marginBottom: "1rem",
          }}
        >
          <h2 style={{ margin: 0 }}>Comptes existants ({users.length})</h2>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: ".5rem",
              fontSize: ".9rem",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => void handleToggleArchived(e.target.checked)}
              disabled={loadingList}
              style={{ width: "auto", margin: 0 }}
            />
            Afficher les comptes archivés
          </label>
        </div>

        {statusMessage ? (
          <div className="notice" role="status" style={{ marginBottom: "1rem", padding: ".85rem 1rem" }}>
            <p>{statusMessage}</p>
          </div>
        ) : null}

        <div className="responsive-table-container">
          <div className="table-desktop-view table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nom</th>
                  <th>Identifiant</th>
                  <th>Rôle</th>
                  <th>Statut</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: "center", color: "var(--muted)", padding: "2rem" }}>
                      Aucun utilisateur trouvé.
                    </td>
                  </tr>
                ) : (
                  users.map((item) => (
                    <tr key={item.id}>
                      <td><strong>{item.name}</strong></td>
                      <td><code>{item.username}</code></td>
                      <td>
                        <span className={roleBadgeClass(item.role)}>
                          {ROLE_LABELS[item.role] ?? item.role}
                        </span>
                      </td>
                      <td>
                        <span className={item.isActive ? "badge badge-success" : "badge badge-muted"}>
                          {item.isActive ? "Actif" : "Archivé"}
                        </span>
                      </td>
                      <td>
                        {item.isActive ? (
                          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="button-secondary button-small"
                              onClick={() => startEditing(item)}
                            >
                              Modifier
                            </button>
                            <button
                              type="button"
                              className="button-danger button-small"
                              disabled={item.id === currentUserId}
                              title={
                                item.id === currentUserId
                                  ? "Vous ne pouvez pas supprimer votre propre compte."
                                  : undefined
                              }
                              onClick={() => openDeleteModal(item)}
                            >
                              Supprimer
                            </button>
                          </div>
                        ) : (
                          <span className="muted" style={{ fontSize: ".82rem" }}>Lecture seule</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="table-cards-view">
            {users.length === 0 ? (
              <div className="table-cards-empty">Aucun utilisateur trouvé.</div>
            ) : (
              users.map((item) => (
                <article key={item.id} className="table-card">
                  <div className="table-card-header">
                    <div className="table-card-title-group">
                      <span className="table-card-id">#{item.id}</span>
                      <h3 className="table-card-title">{item.name}</h3>
                    </div>
                    <div style={{ display: "flex", gap: ".4rem", flexWrap: "wrap" }}>
                      <span className={roleBadgeClass(item.role)}>
                        {ROLE_LABELS[item.role] ?? item.role}
                      </span>
                      <span className={item.isActive ? "badge badge-success" : "badge badge-muted"}>
                        {item.isActive ? "Actif" : "Archivé"}
                      </span>
                    </div>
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
                  {item.isActive ? (
                    <div className="table-card-actions">
                      <button
                        type="button"
                        className="button-secondary table-card-btn"
                        onClick={() => startEditing(item)}
                      >
                        Modifier
                      </button>
                      <button
                        type="button"
                        className="button-danger table-card-btn"
                        disabled={item.id === currentUserId}
                        onClick={() => openDeleteModal(item)}
                      >
                        Supprimer
                      </button>
                    </div>
                  ) : null}
                </article>
              ))
            )}
          </div>
        </div>

        {nextCursor !== null ? (
          <div style={{ display: "flex", justifyContent: "center", marginTop: "1rem" }}>
            <button
              type="button"
              className="button-secondary"
              disabled={loadingMore}
              onClick={() => void handleLoadMore()}
            >
              {loadingMore ? "Chargement…" : "Charger plus"}
            </button>
          </div>
        ) : null}
      </section>

      {deletingUser ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => {
            if (!deletePending) setDeletingUser(null);
          }}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-user-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="delete-user-modal-title" style={{ marginBottom: ".65rem" }}>
              Supprimer {deletingUser.name} ?
            </h2>
            <p className="muted" style={{ lineHeight: 1.55 }}>
              Les comptes sans historique de commandes ou de préparation seront supprimés
              définitivement. Les comptes liés à des commandes existantes seront archivés et
              désactivés automatiquement pour préserver l&apos;historique.
            </p>
            {deleteError ? (
              <p className="form-error" role="alert" style={{ marginTop: ".75rem" }}>
                {deleteError}
              </p>
            ) : null}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: ".6rem", marginTop: "1.25rem", flexWrap: "wrap" }}>
              <button
                type="button"
                className="button-secondary"
                disabled={deletePending}
                onClick={() => setDeletingUser(null)}
              >
                Annuler
              </button>
              <button
                type="button"
                className="button-danger"
                disabled={deletePending}
                onClick={() => void confirmDelete()}
              >
                {deletePending ? "Suppression…" : "Confirmer la suppression"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
