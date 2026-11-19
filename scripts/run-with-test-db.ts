import "dotenv/config";
import { spawnSync } from "node:child_process";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL est requis.");
if (testDatabaseUrl === process.env.DATABASE_URL) throw new Error("TEST_DATABASE_URL doit être différent de DATABASE_URL.");

const commandParts = process.argv.slice(2);
const migrate = commandParts.shift() === "--migrate";
const [tool, ...args] = commandParts;
if (!tool) throw new Error("Commande de test manquante.");
const isWindows = process.platform === "win32";
const command = isWindows ? `${tool}.cmd` : tool;
const env = { ...process.env, DATABASE_URL: testDatabaseUrl };

if (migrate) {
  const npx = isWindows ? "npx.cmd" : "npx";
  const migration = spawnSync(npx, ["prisma", "db", "migrate", "--db", testDatabaseUrl], {
    cwd: process.cwd(),
    env,
    stdio: "inherit",
    shell: isWindows,
  });
  if (migration.error) throw migration.error;
  if (migration.status !== 0) process.exit(migration.status ?? 1);
}

const result = spawnSync(command, args, { cwd: process.cwd(), env, stdio: "inherit", shell: isWindows });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
