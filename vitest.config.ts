import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["src/game/**/*.ts", "server/**/*.ts", "shared/**/*.ts"],
    },
  },
});
