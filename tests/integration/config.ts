import { inject } from "vitest";

/** Server used to create/drop the per-run test database (never the app's own DB). */
export const ADMIN_DB_URL =
  process.env.TEST_ADMIN_DATABASE_URL ?? "postgresql://jumbish:jumbish_dev@localhost:5432/postgres";
export const PORT = 3200;
export const MAIL_PORT = 3299;
export const BASE = `http://localhost:${PORT}`;
export const MAIL = `http://localhost:${MAIL_PORT}`;
export const PASSWORD = "Jumbish-dev-2026";

declare module "vitest" {
  export interface ProvidedContext {
    testDbUrl: string;
  }
}
export const testDbUrl = () => inject("testDbUrl");
