import "dotenv/config";
import { db } from "../src/prisma/db";

const INITIAL_SUPERADMINS = ["ishak", "mehdi", "riadh"] as const;
const INITIAL_STOCK_MANAGER = "nazim";

async function main() {
  const usernames = [...INITIAL_SUPERADMINS, INITIAL_STOCK_MANAGER];
  const users = await db.orm.public.User.where((user) => user.username.in(usernames)).all();
  const usersByUsername = new Map(users.map((user) => [user.username, user]));
  const missing = usernames.filter((username) => !usersByUsername.has(username));

  if (missing.length > 0) {
    throw new Error(`Comptes introuvables: ${missing.join(", ")}. Créez-les avant d'exécuter ce script.`);
  }

  for (const username of INITIAL_SUPERADMINS) {
    const user = usersByUsername.get(username)!;
    await db.orm.public.User.where({ id: user.id }).update({ role: "SUPERADMIN" });
  }

  const stockManager = usersByUsername.get(INITIAL_STOCK_MANAGER)!;
  await db.orm.public.User.where({ id: stockManager.id }).update({ role: "STOCK_MANAGER" });

  console.log("Rôles initiaux configurés: 3 superadmins et 1 gestionnaire stock.");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
