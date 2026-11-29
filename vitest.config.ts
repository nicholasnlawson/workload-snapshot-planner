import { defineConfig } from "vitest/config";

process.env.TZ = "Europe/London";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts"],
  },
});
