// Runs a command against the TEST database instead of the real one:
// DATABASE_URL and DIRECT_URL are replaced by TEST_DATABASE_URL from .env for
// that command only. Same safety rules as the database tests: the database
// name must end in "_test" and must not be the DATABASE_URL database.
//
//   node scripts/with-test-db.mjs next dev -p 3401      (npm run dev:test)
//   node scripts/with-test-db.mjs tsx scripts/sample-data.ts
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");
const test = process.env.TEST_DATABASE_URL;
if (!test) {
  console.error("Set TEST_DATABASE_URL in .env (see .env.example) first.");
  process.exit(1);
}
const t = new URL(test);
const name = t.pathname.replace(/^\//, "");
if (!name.endsWith("_test")) {
  console.error(`TEST_DATABASE_URL must point to a database whose name ends in "_test" (got "${name}").`);
  process.exit(1);
}
if (process.env.DATABASE_URL) {
  const real = new URL(process.env.DATABASE_URL);
  if (real.host === t.host && real.pathname === t.pathname) {
    console.error("TEST_DATABASE_URL must not be the same database as DATABASE_URL.");
    process.exit(1);
  }
}

// Arguments are passed on to a shell, so one with spaces (a file path) is quoted to stay one argument.
const quote = (a) => (/[\s"&|<>^()]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
const command = process.argv.slice(2).map(quote).join(" ");
if (!command) {
  console.error("Usage: node scripts/with-test-db.mjs <command> [args]");
  process.exit(1);
}
console.log(`Using the test database "${name}".`);
const child = spawn(command, {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, DATABASE_URL: test, DIRECT_URL: test, SAMPLING_ERP_TEST_DB: "1" },
});
child.on("exit", (code) => process.exit(code ?? 1));
