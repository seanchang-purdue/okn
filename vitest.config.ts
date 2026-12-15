import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The same "@/..." alias as tsconfig.json, so a test can render a component.
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Next compiles JSX with the automatic runtime; components do not import React.
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["src/__tests__/**/*.test.ts"],
  },
});
