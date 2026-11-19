import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/service";

export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  redirect(user.role === "ADMIN" ? "/admin/utilisateurs" : "/commercial");
}
