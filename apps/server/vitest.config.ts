import { defineConfig } from "vitest/config";

// Les tests SQL réinitialisent la même base : les fichiers tournent en série.
export default defineConfig({
  test: { environment: "node", include: ["src/**/*.test.ts"], fileParallelism: false },
});
