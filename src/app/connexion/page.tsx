import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/service";
import { LoginForm } from "./login-form";

export default async function ConnexionPage() {
  const user = await getCurrentUser();
  if (user) redirect(user.role === "ADMIN" ? "/admin/utilisateurs" : "/commercial");

  return (
    <main className="auth-page">
      <section className="auth-card">
        <p className="eyebrow">Hirrocom</p>
        <h1>Connexion</h1>
        <p className="muted">Accédez à votre espace de travail.</p>
        <LoginForm />
      </section>
    </main>
  );
}
