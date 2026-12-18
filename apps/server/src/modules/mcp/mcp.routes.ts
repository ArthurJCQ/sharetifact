import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import type { OAuthTokenVerifier } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import { getOAuthProtectedResourceMetadataUrl } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Router } from "express";
import type { ArtifactsService } from "../artifacts/artifacts.service.js";
import type { UploadsService } from "../uploads/uploads.service.js";
import type { UserRepository } from "../users/user.js";
import { createMcpServer } from "./mcp.server.js";

const jsonRpcError = (code: number, message: string) => ({ jsonrpc: "2.0", error: { code, message }, id: null });

/** Point d'entrée MCP Streamable HTTP, sans état (compatible avec plusieurs instances derrière un répartiteur). */
export function mcpRoutes(deps: {
  artifacts: ArtifactsService;
  uploads: UploadsService;
  users: UserRepository;
  verifier: OAuthTokenVerifier;
  mcpUrl: string;
}): Router {
  const router = Router();
  const mcpUrl = new URL(deps.mcpUrl);
  const bearer = requireBearerAuth({
    verifier: deps.verifier,
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpUrl),
    expectedResource: mcpUrl,
  });

  router.post("/mcp", bearer, async (req, res) => {
    const user = await deps.users.findById(String(req.auth?.extra?.userId ?? ""));
    if (!user) {
      res.status(401).json(jsonRpcError(-32001, "Utilisateur inconnu"));
      return;
    }
    const server = createMcpServer(deps.artifacts, deps.uploads, user);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  // Sans session, pas de flux SSE ni de fermeture de session.
  router.all("/mcp", (_req, res) => {
    res.status(405).setHeader("allow", "POST").json(jsonRpcError(-32000, "Méthode non autorisée"));
  });

  return router;
}
