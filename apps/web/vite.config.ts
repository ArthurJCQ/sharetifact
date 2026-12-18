import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // En dev, l'API tourne à côté sur :8080 (avec le serveur MCP et son OAuth).
    // "^/r/" : liens de partage (/r/:id), servis par l'API ; en regex pour ne pas capter les autres routes en /r.
    proxy: Object.fromEntries(
      ["/api", "/auth", "/mcp", "/oauth", "/.well-known", "/authorize", "/token", "/register", "/revoke", "^/r/"].map(
        (p) => [p, "http://localhost:8080"],
      ),
    ),
  },
});
