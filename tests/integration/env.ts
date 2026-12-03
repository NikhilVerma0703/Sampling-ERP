// Points every integration test at TEST_DATABASE_URL — never the real database.
// The tests wipe tables, so this refuses to run unless the database name ends
// in "_test" and differs from DATABASE_URL.
import { existsSync } from "node:fs";

export function useTestDatabase(): string {
  if (process.env.SAMPLING_ERP_TEST_DB === "1") return process.env.DATABASE_URL!; // already switched (worker inherits it)
  if (existsSync(".env")) process.loadEnvFile(".env");
  const test = process.env.TEST_DATABASE_URL;
  if (!test) throw new Error("Set TEST_DATABASE_URL in .env (see .env.example) to run the database tests.");
  const name = new URL(test).pathname.replace(/^\//, "");
  if (!name.endsWith("_test")) throw new Error(`TEST_DATABASE_URL must point to a database whose name ends in "_test" (got "${name}").`);
  if (process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname === new URL(test).pathname &&
      new URL(process.env.DATABASE_URL).host === new URL(test).host) {
    throw new Error("TEST_DATABASE_URL must not be the same database as DATABASE_URL.");
  }
  process.env.DATABASE_URL = test;
  process.env.DIRECT_URL = test;
  process.env.SAMPLING_ERP_TEST_DB = "1";
  return test;
}
