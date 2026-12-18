import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadEnv } from "./config/env.js";
import { buildContainer } from "./container.js";
import { createMcpServer } from "./modules/mcp/mcp.server.js";
import { resolveStdioUser } from "./modules/mcp/stdio-user.js";

/**
 * Connecteur MCP en stdio, pour un usage local (assistants de code ou de bureau).
 * Pas d'OAuth : les outils agissent au nom de MCP_STDIO_USER_EMAIL.
 * stdout est réservé au protocole MCP, les logs partent sur stderr.
 */
const env = loadEnv();
if (env.NODE_ENV === "production") {
  throw new Error("Le mode MCP stdio est réservé au développement local (NODE_ENV=production refusé)");
}
if (!env.MCP_STDIO_USER_EMAIL) {
  throw new Error("MCP_STDIO_USER_EMAIL est obligatoire en mode stdio (compte au nom duquel publier)");
}

const { deps, logger, close } = buildContainer(env, { logToStderr: true });
const user = await resolveStdioUser(deps.userRepository, env.MCP_STDIO_USER_EMAIL, env.ADMIN_EMAILS, logger);

const server = createMcpServer(deps.artifacts, deps.uploads, user);
const transport = new StdioServerTransport();
transport.onclose = () => void close().finally(() => process.exit(0));
await server.connect(transport);
logger.info({ email: user.email, role: user.role }, "Sharetifact MCP stdio prêt");

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => void server.close().finally(() => void close().finally(() => process.exit(0))));
}
