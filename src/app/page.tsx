import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/service";
import { homePathFor } from "@/lib/auth/permissions";

export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  redirect(homePathFor(user.role));
}
