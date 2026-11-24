import "dotenv/config";
import { createCommercialSchema } from "../src/lib/auth/validation";
import { hashPassword } from "../src/lib/auth/password";
import { db } from "../src/prisma/db";

async function main() {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME ?? "Superadmin";
  if (!username || !password) throw new Error("ADMIN_USERNAME et ADMIN_PASSWORD sont requis.");

  const input = createCommercialSchema.parse({ name, username, password });
  const existing = await db.orm.public.User.first({ username: input.username });
  if (existing) {
    if (existing.role !== "SUPERADMIN") throw new Error("ADMIN_USERNAME appartient déjà à un compte qui n'est pas superadmin.");
    console.log("Le compte superadmin existe déjà.");
    return;
  }

  await db.orm.public.User.create({
    name: input.name,
    username: input.username,
    passwordHash: await hashPassword(input.password),
    role: "SUPERADMIN",
  });
  console.log("Compte superadmin créé.");
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
