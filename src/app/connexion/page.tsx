import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/service";
import { homePathFor } from "@/lib/auth/permissions";
import { LoginForm } from "./login-form";

export default async function ConnexionPage() {
  const user = await getCurrentUser();
  if (user) redirect(homePathFor(user.role));

  return (
    <main className="auth-page">
      <section className="auth-intro" aria-label="Présentation de Hirrocom">
        <div>
          <h1>Gestion des commandes de Hirro System</h1>
          <div className="workspace-list">
            <article className="workspace-card"><strong>Administration</strong><p>Utilisateurs, produits et suivi de l’activité.</p></article>
            <article className="workspace-card"><strong>Commercial</strong><p>Création, préparation et suivi des commandes.</p></article>
          </div>
        </div>
      </section>
      <section className="auth-form-side">
        <div className="auth-card">
          <div className="brand-lockup"><span className="brand-mark" aria-hidden="true">h<span>.</span></span><span>hirrocom<small>GESTION COMMERCIALE</small></span></div>
          <p className="eyebrow">Espace sécurisé</p>
          <h2>Bienvenue</h2>
          <p className="muted">Connectez-vous pour accéder à votre espace de travail.</p>
          <LoginForm />
        </div>
      </section>
    </main>
  );
}
