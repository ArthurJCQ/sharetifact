import { defineConfig } from "tsup";

export default defineConfig({
  entry: { main: "src/main.ts", migrate: "src/db/migrate.ts" },
  format: ["esm"],
  target: "node22",
  platform: "node",
  clean: true,
  sourcemap: true,
  // Le paquet partagé est en TypeScript source : on l'embarque dans le bundle.
  noExternal: ["@sharetifact/shared"],
  // Le job de migration lit les fichiers SQL à côté du bundle.
  onSuccess: "rm -rf dist/migrations && cp -r src/db/migrations dist/migrations",
});
