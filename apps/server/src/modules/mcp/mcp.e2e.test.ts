import { createHash, randomBytes } from "node:crypto";
import type { Role } from "@sharetifact/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestContext, tokenFromUrl } from "../../test/helpers.js";

type Ctx = ReturnType<typeof buildTestContext>;

const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const MCP_URL = "https://sharetifact.test/mcp";

async function loginAs(ctx: Ctx, email: string, role?: Role): Promise<string> {
  await request(ctx.app).post("/api/auth/magic-link").send({ email }).expect(202);
  const token = tokenFromUrl(ctx.mailer.sent.at(-1)!.url);
  const res = await request(ctx.app).post("/auth/callback").type("form").send({ token }).expect(303);
  const user = (await ctx.users.findByEmail(email))!;
  if (role && role !== user.role) await ctx.users.update(user.id, { role });
  return res.headers["set-cookie"]![0]!.split(";")[0]!;
}

function register(ctx: Ctx, redirectUris = [CALLBACK]) {
  return request(ctx.app)
    .post("/register")
    .send({ client_name: "Assistant", redirect_uris: redirectUris, token_endpoint_auth_method: "none" });
}

/** Déroule /authorize puis l'écran de consentement ; renvoie l'URL de retour vers le client. */
async function authorize(ctx: Ctx, clientId: string, cookie: string, decision = "approve") {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const auth = await request(ctx.app)
    .get("/authorize")
    .query({
      response_type: "code",
      client_id: clientId,
      redirect_uri: CALLBACK,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "etat-123",
      scope: "mcp offline_access",
      resource: MCP_URL,
    })
    .expect(302);
  const consentPath = auth.headers.location!;
  expect(consentPath).toMatch(/^\/oauth\/consent\//);

  const page = await request(ctx.app).get(consentPath).set("Cookie", cookie).expect(200);
  const decided = await request(ctx.app)
    .post(consentPath)
    .set("Cookie", cookie)
    .set("Origin", "https://sharetifact.test")
    .type("form")
    .send({ decision })
    .expect(303);
  return { page: page.text, redirect: new URL(decided.headers.location!), verifier, consentPath };
}

function exchange(ctx: Ctx, clientId: string, code: string, verifier: string) {
  return request(ctx.app).post("/token").type("form").send({
    grant_type: "authorization_code",
    client_id: clientId,
    code,
    code_verifier: verifier,
    redirect_uri: CALLBACK,
    resource: MCP_URL,
  });
}

/** Le middleware Bearer du SDK compare l'expiration à l'heure réelle : on cale l'horloge de test dessus. */
function testContext(): Ctx {
  const ctx = buildTestContext();
  ctx.clock.advance(Date.now() - ctx.clock.now().getTime());
  return ctx;
}

let rpcId = 0;
function rpc(ctx: Ctx, token: string, method: string, params: Record<string, unknown> = {}) {
  return request(ctx.app)
    .post("/mcp")
    .set("Authorization", `Bearer ${token}`)
    .set("Accept", "application/json, text/event-stream")
    .send({ jsonrpc: "2.0", id: ++rpcId, method, params });
}

const callTool = (ctx: Ctx, token: string, name: string, args: Record<string, unknown>) =>
  rpc(ctx, token, "tools/call", { name, arguments: args });

async function connect(ctx: Ctx, role: Role = "publisher") {
  const cookie = await loginAs(ctx, "auteur@example.org", role);
  const clientId = (await register(ctx).expect(201)).body.client_id as string;
  const { redirect, verifier } = await authorize(ctx, clientId, cookie);
  const tokens = (await exchange(ctx, clientId, redirect.searchParams.get("code")!, verifier).expect(200)).body;
  return { cookie, clientId, tokens };
}

describe("Connecteur MCP : OAuth 2.1", () => {
  it("annonce les métadonnées et répond 401 avec resource_metadata sans jeton", async () => {
    const ctx = buildTestContext();
    const as = await request(ctx.app).get("/.well-known/oauth-authorization-server").expect(200);
    expect(as.body).toMatchObject({
      issuer: "https://sharetifact.test/",
      authorization_endpoint: "https://sharetifact.test/authorize",
      token_endpoint: "https://sharetifact.test/token",
      registration_endpoint: "https://sharetifact.test/register",
      code_challenge_methods_supported: ["S256"],
      scopes_supported: ["mcp", "offline_access"],
    });
    const prm = await request(ctx.app).get("/.well-known/oauth-protected-resource/mcp").expect(200);
    expect(prm.body).toMatchObject({ resource: MCP_URL, authorization_servers: ["https://sharetifact.test/"] });

    const res = await request(ctx.app).post("/mcp").send({ jsonrpc: "2.0", id: 1, method: "tools/list" }).expect(401);
    expect(res.headers["www-authenticate"]).toContain(
      'resource_metadata="https://sharetifact.test/.well-known/oauth-protected-resource/mcp"',
    );
  });

  it("refuse l'enregistrement d'une redirection inconnue et accepte les boucles locales", async () => {
    const ctx = testContext();
    const bad = await register(ctx, ["https://evil.example/callback"]).expect(400);
    expect(bad.body.error).toBe("invalid_client_metadata");
    await register(ctx, ["http://localhost:33418/callback"]).expect(201);
  });

  it("renvoie vers la connexion sans session, puis refuse un lecteur sans rôle Auteur", async () => {
    const ctx = testContext();
    const clientId = (await register(ctx).expect(201)).body.client_id;
    const auth = await request(ctx.app)
      .get("/authorize")
      .query({
        response_type: "code",
        client_id: clientId,
        redirect_uri: CALLBACK,
        code_challenge: "x".repeat(43),
        code_challenge_method: "S256",
      })
      .expect(302);
    const anonymous = await request(ctx.app).get(auth.headers.location!).expect(303);
    expect(anonymous.headers.location).toBe(`/login?next=${encodeURIComponent(auth.headers.location!)}`);

    const viewer = await loginAs(ctx, "lecteur@example.org");
    const { page, redirect } = await authorize(ctx, clientId, viewer);
    expect(page).toContain("rôle <strong>Auteur</strong>");
    expect(page).not.toContain('value="approve"');
    expect(redirect.origin + redirect.pathname).toBe(CALLBACK);
    expect(redirect.searchParams.get("error")).toBe("access_denied");
    expect(redirect.searchParams.get("state")).toBe("etat-123");
  });

  it("accepte le consentement de même origine envoyé avec « Origin: null » et refuse les autres origines", async () => {
    const ctx = buildTestContext();
    const cookie = await loginAs(ctx, "jane@example.org", "publisher");
    const clientId = (await register(ctx).expect(201)).body.client_id;
    const start = async () => {
      const verifier = randomBytes(32).toString("base64url");
      const auth = await request(ctx.app)
        .get("/authorize")
        .query({
          response_type: "code",
          client_id: clientId,
          redirect_uri: CALLBACK,
          code_challenge: createHash("sha256").update(verifier).digest("base64url"),
          code_challenge_method: "S256",
          scope: "mcp",
          resource: MCP_URL,
        })
        .expect(302);
      return auth.headers.location!;
    };
    const post = (path: string, headers: Record<string, string>) =>
      request(ctx.app).post(path).set("Cookie", cookie).set(headers).type("form").send({ decision: "approve" });

    const path = await start();
    const page = await request(ctx.app).get(path).set("Cookie", cookie).expect(200);
    expect(page.headers["referrer-policy"]).toBe("same-origin");

    await post(path, { Origin: "https://evil.example" }).expect(403);
    await post(path, { Origin: "null", "Sec-Fetch-Site": "cross-site" }).expect(403);
    await post(path, { Origin: "null" }).expect(403);
    const ok = await post(path, { Origin: "null", "Sec-Fetch-Site": "same-origin" }).expect(303);
    expect(ok.headers.location).toMatch(/^https:\/\/claude\.ai\/api\/mcp\/auth_callback\?code=/);
  });

  it("émet des jetons après consentement, avec code à usage unique et rafraîchissement tournant", async () => {
    const ctx = testContext();
    const cookie = await loginAs(ctx, "auteur@example.org", "publisher");
    const clientId = (await register(ctx).expect(201)).body.client_id;
    const { redirect, verifier, consentPath } = await authorize(ctx, clientId, cookie);
    expect(redirect.searchParams.get("state")).toBe("etat-123");
    const code = redirect.searchParams.get("code")!;

    // Le consentement ne peut pas être rejoué.
    await request(ctx.app).get(consentPath).set("Cookie", cookie).expect(410);

    await exchange(ctx, clientId, code, "mauvais-verifier-mauvais-verifier-mauvais-verifier").expect(400);
    const tokens = (await exchange(ctx, clientId, code, verifier).expect(200)).body;
    expect(tokens).toMatchObject({ token_type: "bearer", expires_in: 3600, scope: "mcp offline_access" });
    expect(tokens.access_token).toMatch(/^sta_/);
    expect((await exchange(ctx, clientId, code, verifier).expect(400)).body.error).toBe("invalid_grant");

    const refresh = (body: string) =>
      request(ctx.app)
        .post("/token")
        .type("form")
        .send({ grant_type: "refresh_token", client_id: clientId, refresh_token: body });
    const rotated = (await refresh(tokens.refresh_token).expect(200)).body;
    expect(rotated.refresh_token).not.toBe(tokens.refresh_token);
    await rpc(ctx, rotated.access_token, "tools/list").expect(200);

    // Réutiliser l'ancien jeton de rafraîchissement révoque toute la connexion.
    expect((await refresh(tokens.refresh_token).expect(400)).body.error).toBe("invalid_grant");
    await rpc(ctx, rotated.access_token, "tools/list").expect(401);
  });
});

describe("Connecteur MCP : révocation par un admin", () => {
  const refresh = (ctx: Ctx, clientId: string, token: string) =>
    request(ctx.app)
      .post("/token")
      .type("form")
      .send({ grant_type: "refresh_token", client_id: clientId, refresh_token: token });

  it("liste les connexions actives et laisse un admin les couper", async () => {
    const ctx = testContext();
    const { cookie, clientId, tokens } = await connect(ctx);
    const admin = await loginAs(ctx, "admin@example.org", "admin");
    const authorId = (await ctx.users.findByEmail("auteur@example.org"))!.id;
    const connections = async () =>
      (await request(ctx.app).get("/api/admin/users").set("Cookie", admin).expect(200)).body.users.find(
        (u: { id: string }) => u.id === authorId,
      ).mcpConnections;
    expect(await connections()).toBe(1);

    await request(ctx.app).delete(`/api/admin/users/${authorId}/mcp-connections`).set("Cookie", cookie).expect(403);
    const res = await request(ctx.app)
      .delete(`/api/admin/users/${authorId}/mcp-connections`)
      .set("Cookie", admin)
      .expect(200);
    expect(res.body).toEqual({ revoked: 1 });
    expect(await connections()).toBe(0);

    // Le jeton d'accès et le jeton de rafraîchissement ne servent plus : l'assistant doit refaire le consentement.
    await rpc(ctx, tokens.access_token, "tools/list").expect(401);
    expect((await refresh(ctx, clientId, tokens.refresh_token).expect(400)).body.error).toBe("invalid_grant");
    expect(ctx.audit.events.map((e) => e.action)).toContain("user.mcp_connections_revoked");
    await request(ctx.app)
      .delete("/api/admin/users/00000000-0000-4000-8000-000000000000/mcp-connections")
      .set("Cookie", admin)
      .expect(404);
  });

  it("coupe les connexions d'un Auteur redevenu lecteur", async () => {
    const ctx = testContext();
    const { tokens } = await connect(ctx);
    const admin = await loginAs(ctx, "admin@example.org", "admin");
    const authorId = (await ctx.users.findByEmail("auteur@example.org"))!.id;
    await request(ctx.app)
      .patch(`/api/admin/users/${authorId}/role`)
      .set("Cookie", admin)
      .send({ role: "viewer" })
      .expect(200);
    await rpc(ctx, tokens.access_token, "tools/list").expect(401);
  });
});

describe("Connecteur MCP : outils", () => {
  it("expose les 12 outils avec leurs annotations", async () => {
    const ctx = testContext();
    const { tokens } = await connect(ctx);
    const init = await rpc(ctx, tokens.access_token, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    }).expect(200);
    expect(init.body.result.serverInfo.name).toBe("sharetifact");

    const list = await rpc(ctx, tokens.access_token, "tools/list").expect(200);
    const tools = list.body.result.tools as { name: string; annotations?: Record<string, boolean> }[];
    expect(tools.map((t) => t.name).sort()).toEqual([
      "append_chunk",
      "create_upload_url",
      "finish_upload",
      "get_artifact",
      "list_artifacts",
      "list_taxonomy",
      "list_versions",
      "publish_artifact",
      "restore_version",
      "set_status",
      "start_upload",
      "update_artifact",
    ]);
    expect(tools.find((t) => t.name === "get_artifact")!.annotations!.readOnlyHint).toBe(true);
    expect(tools.find((t) => t.name === "set_status")!.annotations!.destructiveHint).toBe(true);
  });

  it("publie, modifie par edits, relit et liste les versions", async () => {
    const ctx = testContext();
    const { tokens } = await connect(ctx);
    const token = tokens.access_token;

    const published = await callTool(ctx, token, "publish_artifact", {
      title: "Carte des équipes",
      type: "markdown",
      content: "# Équipes\n\nÉquipe produit : 12 personnes",
      category: "produit",
      tags: ["Organisation"],
    }).expect(200);
    expect(published.body.result.isError).toBeFalsy();
    const text = published.body.result.content[0].text as string;
    const id = /\/r\/([2-9a-z]{6})/.exec(text)![1]!;
    expect(text).toContain("✅ Artefact publié : « Carte des équipes » (version 1)");
    expect(text).toContain(`🔗 Lien à partager : https://sharetifact.test/r/${id}\n`);
    expect(text).toContain("Visible par toute personne autorisée");
    expect(JSON.parse(published.body.result.content[1].text)).toMatchObject({
      shareUrl: `https://sharetifact.test/r/${id}`,
      versionUrl: `https://sharetifact.test/a/${id}/v/1`,
    });

    const updated = await callTool(ctx, token, "update_artifact", {
      id,
      edits: [{ old: "12 personnes", new: "14 personnes" }],
      note: "Effectifs à jour",
    }).expect(200);
    expect(updated.body.result.content[0].text).toContain("Version 2 publiée");
    expect(updated.body.result.content[0].text).toContain(`🔗 Lien à partager : https://sharetifact.test/r/${id}`);

    const unchanged = await callTool(ctx, token, "update_artifact", { id, title: "Carte des équipes" }).expect(200);
    expect(unchanged.body.result.content[0].text).toMatch(
      /aucune nouvelle version[\s\S]*🔗 Lien à partager : https:\/\/sharetifact\.test\/r\//,
    );

    const draft = await callTool(ctx, token, "set_status", { id, status: "draft" }).expect(200);
    expect(draft.body.result.content[0].text).toMatch(/Brouillon : seul vous/);
    await callTool(ctx, token, "set_status", { id, status: "published" }).expect(200);

    const got = await callTool(ctx, token, "get_artifact", { id }).expect(200);
    const detail = JSON.parse(got.body.result.content[0].text);
    expect(detail).toMatchObject({
      id,
      version: 2,
      category: "produit",
      tags: ["organisation"],
      source: "# Équipes\n\nÉquipe produit : 14 personnes",
    });

    const versions = JSON.parse(
      (await callTool(ctx, token, "list_versions", { id }).expect(200)).body.result.content[0].text,
    );
    expect(versions.versions.map((v: { number: number; origin: string }) => [v.number, v.origin])).toEqual([
      [2, "mcp"],
      [1, "mcp"],
    ]);

    const found = JSON.parse(
      (await callTool(ctx, token, "list_artifacts", { query: "équipes" }).expect(200)).body.result.content[0].text,
    );
    expect(found.count).toBe(1);

    const taxonomy = JSON.parse(
      (await callTool(ctx, token, "list_taxonomy", {}).expect(200)).body.result.content[0].text,
    );
    expect(taxonomy.tags).toEqual([{ slug: "organisation", name: "Organisation", count: 1 }]);
  });

  it("publie pour une team si elle est donnée, en interne sinon", async () => {
    const ctx = testContext();
    const { tokens } = await connect(ctx);
    const token = tokens.access_token;
    await ctx.teamRepository.create({ slug: "rh", name: "RH" });

    const forTeam = await callTool(ctx, token, "publish_artifact", {
      title: "Bilan RH",
      type: "html",
      content: "<p>Bilan</p>",
      team: "RH",
    }).expect(200);
    expect(forTeam.body.result.content[0].text).toContain("Visible par les membres de la team « RH »");
    const data = JSON.parse(forTeam.body.result.content[1].text);
    expect(data.team).toEqual({ slug: "rh", name: "RH" });

    const open = await callTool(ctx, token, "publish_artifact", {
      title: "Note",
      type: "html",
      content: "<p>Note</p>",
    }).expect(200);
    expect(JSON.parse(open.body.result.content[1].text).team).toBeNull();

    const unknown = await callTool(ctx, token, "publish_artifact", {
      title: "x",
      type: "html",
      content: "<p>x</p>",
      team: "finance",
    }).expect(200);
    expect(unknown.body.result.isError).toBe(true);
    expect(unknown.body.result.content[0].text).toMatch(/Team inconnue[\s\S]*Teams : rh/);

    const everyone = await callTool(ctx, token, "update_artifact", { id: data.id, team: "tout le monde" }).expect(200);
    expect(JSON.parse(everyone.body.result.content[1].text).team).toBeNull();

    const taxonomy = JSON.parse(
      (await callTool(ctx, token, "list_taxonomy", {}).expect(200)).body.result.content[0].text,
    );
    expect(taxonomy.teams).toEqual([{ slug: "rh", name: "RH" }]);
  });

  it("renvoie l'erreur de compilation au client sans rien publier", async () => {
    const ctx = testContext();
    const { tokens } = await connect(ctx);
    const res = await callTool(ctx, tokens.access_token, "publish_artifact", {
      title: "Graphique",
      type: "react",
      content: "export default function App() {\n  return <div>\n}",
    }).expect(200);
    expect(res.body.result.isError).toBe(true);
    expect(res.body.result.content[0].text).toMatch(/La compilation de l'artefact \(react\) a échoué[\s\S]*Ligne \d+/);
    expect(ctx.content.objects.size).toBe(0);
  });

  it("refuse la publication si l'utilisateur a perdu le rôle Auteur", async () => {
    const ctx = testContext();
    const { tokens } = await connect(ctx);
    const user = (await ctx.users.findByEmail("auteur@example.org"))!;
    await ctx.users.update(user.id, { role: "viewer" });
    const res = await callTool(ctx, tokens.access_token, "publish_artifact", {
      title: "x",
      type: "html",
      content: "<p>x</p>",
    });
    expect(res.body.result.isError).toBe(true);
    expect(res.body.result.content[0].text).toMatch(/rôle Auteur/);
  });
});

describe("Connecteur MCP : gros contenus", () => {
  const text = (res: request.Response) => res.body.result.content[0].text as string;
  const json = (res: request.Response) => {
    const t = text(res);
    return JSON.parse(t.slice(t.indexOf("{")));
  };
  // ~150 Ko, avec des caractères accentués pour vérifier le comptage en octets UTF-8.
  const BIG = `<!doctype html><html><body>${Array.from({ length: 3000 }, (_, i) => `<p>Ligne ${i} : écart à réduire</p>`).join("\n")}</body></html>`;
  const split = (s: string, n: number) => {
    const size = Math.ceil(s.length / n);
    return Array.from({ length: n }, (_, i) => s.slice(i * size, (i + 1) * size));
  };

  it("publie puis met à jour un artefact envoyé en morceaux", async () => {
    const ctx = testContext();
    const { tokens } = await connect(ctx);
    const token = tokens.access_token;
    const chunks = split(BIG, 3);

    const { uploadId, recommendedChunkBytes } = json(await callTool(ctx, token, "start_upload", {}).expect(200));
    expect(recommendedChunkBytes).toBe(50 * 1024);

    const first = json(
      await callTool(ctx, token, "append_chunk", { upload_id: uploadId, part: 1, content: chunks[0] }),
    );
    expect(first).toMatchObject({ part: 1, receivedParts: 1 });
    // Reprise : renvoyer le même morceau est sans effet.
    json(await callTool(ctx, token, "append_chunk", { upload_id: uploadId, part: 1, content: chunks[0] }));
    const skipped = await callTool(ctx, token, "append_chunk", { upload_id: uploadId, part: 3, content: chunks[2] });
    expect(skipped.body.result.isError).toBe(true);
    expect(text(skipped)).toMatch(/le suivant attendu est le 2/);
    const altered = await callTool(ctx, token, "append_chunk", { upload_id: uploadId, part: 1, content: "autre" });
    expect(text(altered)).toMatch(/déjà été reçu avec un contenu différent/);

    json(await callTool(ctx, token, "append_chunk", { upload_id: uploadId, part: 2, content: chunks[1] }));
    const early = await callTool(ctx, token, "publish_artifact", { title: "BFF", type: "html", upload_id: uploadId });
    expect(text(early)).toMatch(/n'est pas terminé/);
    const incomplete = await callTool(ctx, token, "finish_upload", { upload_id: uploadId, expected_parts: 3 });
    expect(text(incomplete)).toMatch(/2 morceau\(x\) reçu\(s\), 3 annoncé\(s\)/);

    json(await callTool(ctx, token, "append_chunk", { upload_id: uploadId, part: 3, content: chunks[2] }));
    const sha = createHash("sha256").update(BIG).digest("hex");
    const bad = await callTool(ctx, token, "finish_upload", {
      upload_id: uploadId,
      expected_parts: 3,
      sha256: "0".repeat(64),
    });
    expect(text(bad)).toMatch(/Empreinte SHA-256 différente/);
    const done = json(
      await callTool(ctx, token, "finish_upload", { upload_id: uploadId, expected_parts: 3, sha256: sha }),
    );
    expect(done).toMatchObject({ parts: 3, sha256: sha, sizeBytes: Buffer.byteLength(BIG) });

    const published = await callTool(ctx, token, "publish_artifact", {
      title: "Socle commun des BFF",
      type: "html",
      upload_id: uploadId,
    });
    expect(published.body.result.isError).toBeFalsy();
    const id = /\/r\/([2-9a-z]{6})/.exec(text(published))![1]!;
    const stored = await ctx.artifacts.getSource((await ctx.users.findByEmail("auteur@example.org"))!, id);
    expect(stored.source).toBe(BIG);

    // Mise à jour complète par un second envoi.
    const v2 = BIG.replace("Ligne 0 ", "Ligne zéro ");
    const second = json(await callTool(ctx, token, "start_upload", {})).uploadId;
    for (const [i, content] of split(v2, 2).entries()) {
      await callTool(ctx, token, "append_chunk", { upload_id: second, part: i + 1, content }).expect(200);
    }
    json(await callTool(ctx, token, "finish_upload", { upload_id: second, expected_parts: 2 }));
    const updated = await callTool(ctx, token, "update_artifact", { id, upload_id: second });
    expect(text(updated)).toContain("Version 2 publiée");
    const both = await callTool(ctx, token, "update_artifact", { id, upload_id: second, content: "x" });
    expect(text(both)).toMatch(/soit content, soit upload_id/);
  });

  it("accepte un fichier envoyé tel quel sur une URL signée, une seule fois", async () => {
    const ctx = testContext();
    const { tokens } = await connect(ctx);
    const token = tokens.access_token;
    const created = json(await callTool(ctx, token, "create_upload_url", {}).expect(200));
    const url = new URL(created.url);
    expect(url.origin + url.pathname).toBe(`https://sharetifact.test/api/uploads/${created.uploadId}`);
    const path = url.pathname + url.search;

    await request(ctx.app).put(`${url.pathname}?token=faux`).send(BIG).expect(404);
    const wrong = await request(ctx.app)
      .put(path)
      .set("Content-Type", "text/html")
      .set("X-Content-SHA256", "f".repeat(64))
      .send(BIG)
      .expect(422);
    expect(wrong.body.error.message).toMatch(/Empreinte SHA-256 différente/);

    // curl --data-binary annonce du form-urlencoded : le corps doit rester brut.
    const put = await request(ctx.app)
      .put(path)
      .set("Content-Type", "application/x-www-form-urlencoded")
      .send(BIG)
      .expect(200);
    expect(put.body.upload).toMatchObject({ parts: 1, sizeBytes: Buffer.byteLength(BIG) });
    await request(ctx.app).put(path).set("Content-Type", "text/html").send(BIG).expect(422);

    const published = await callTool(ctx, token, "publish_artifact", {
      title: "BFF",
      type: "html",
      upload_id: created.uploadId,
    });
    expect(text(published)).toContain("Artefact publié");
  });

  it("refuse les envois aux lecteurs et isole les envois de chacun", async () => {
    const ctx = testContext();
    const { tokens } = await connect(ctx);
    const { uploadId } = json(await callTool(ctx, tokens.access_token, "start_upload", {}));

    const other = await loginAs(ctx, "autre@example.org", "publisher");
    const otherUser = (await ctx.users.findByEmail("autre@example.org"))!;
    await expect(ctx.uploadsService.appendChunk(otherUser, uploadId, 1, "x")).rejects.toThrow(/Envoi introuvable/);
    expect(other).toBeTruthy();

    const author = (await ctx.users.findByEmail("auteur@example.org"))!;
    await ctx.users.update(author.id, { role: "viewer" });
    const refused = await callTool(ctx, tokens.access_token, "start_upload", {});
    expect(text(refused)).toMatch(/rôle Auteur/);
  });
});
