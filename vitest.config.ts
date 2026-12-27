import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Each test file gets its own in-memory Postgres, seeded with the real dataset.
  test: { env: { TWIGGY_DB: "memory", DATABASE_URL: "" }, testTimeout: 30_000, hookTimeout: 60_000 },
});
