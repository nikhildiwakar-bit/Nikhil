import { defineConfig } from "vitest/config";
import path from "node:path";

/**
 * Integration tests run against a real production build (`next start`), a
 * real PostgreSQL test database and a local mail catcher. Run `npm run build`
 * first. Files run sequentially because they share one database.
 */
export default defineConfig({
  test: {
    include: ["tests/integration/**/*.test.ts"],
    globalSetup: ["tests/integration/global-setup.ts"],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
});
