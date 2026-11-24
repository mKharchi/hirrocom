import "dotenv/config";
import { hashPassword } from "../src/lib/auth/password";
import { db } from "../src/prisma/db";

type AccountSpec = {
  username: string;
  name: string;
  password: string;
  role: "SUPERADMIN" | "STOCK_MANAGER";
};

const ACCOUNTS: AccountSpec[] = [
  { username: "ishak",  name: "ishak",  password: "123456789000", role: "SUPERADMIN"    },
  { username: "mehdi",  name: "mehdi",  password: "123456789000", role: "SUPERADMIN"    },
  { username: "riadh",  name: "riadh",  password: "123456789000", role: "SUPERADMIN"    },
  { username: "nazim",  name: "nazim",  password: "123456789000", role: "STOCK_MANAGER" },
];

async function main() {
  for (const spec of ACCOUNTS) {
    const existing = await db.orm.public.User.first({ username: spec.username });

    if (existing) {
      // Update role if it differs; never downgrade a superadmin to a lesser role.
      if (existing.role !== spec.role) {
        await db.orm.public.User.where({ id: existing.id }).update({ role: spec.role });
        console.log(`Updated role for "${spec.username}" → ${spec.role}`);
      } else {
        console.log(`"${spec.username}" already exists with role ${spec.role}, skipping.`);
      }
      continue;
    }

    const passwordHash = await hashPassword(spec.password);
    await db.orm.public.User.create({
      username: spec.username,
      name: spec.name,
      passwordHash,
      role: spec.role,
    });
    console.log(`Created "${spec.username}" (${spec.role})`);
  }

  // Verification
  const usernames = ACCOUNTS.map((a) => a.username);
  const rows = await db.orm.public.User.where((u) => u.username.in(usernames)).all();
  const superadmins = rows.filter((u) => u.role === "SUPERADMIN");
  const stockManagers = rows.filter((u) => u.role === "STOCK_MANAGER");

  console.log(`\nFinal counts: ${superadmins.length} superadmin(s), ${stockManagers.length} stock manager(s).`);
  if (superadmins.length !== 3 || stockManagers.length !== 1) {
    throw new Error("Unexpected final role counts — check the database manually.");
  }
  console.log("Seed completed successfully.");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
