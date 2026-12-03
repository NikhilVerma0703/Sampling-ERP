// Runs in each test worker before the test file is imported, so the Prisma
// client is created against the test database.
import { useTestDatabase } from "./env";

useTestDatabase();
