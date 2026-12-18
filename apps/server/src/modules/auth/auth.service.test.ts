import { describe, expect, it } from "vitest";
import { buildTestContext, tokenFromUrl } from "../../test/helpers.js";
import { MAGIC_LINK_TTL_MINUTES } from "./auth.service.js";

describe("AuthService", () => {
  it("envoie un lien aux adresses autorisées et ne stocke que l'empreinte du jeton", async () => {
    const { auth, mailer, magicLinks } = buildTestContext();
    await auth.requestMagicLink({ email: "jane@example.com" });

    expect(mailer.sent).toHaveLength(1);
    const token = tokenFromUrl(mailer.sent[0]!.url);
    expect(mailer.sent[0]!.url).toMatch(/^https:\/\/sharetifact\.test\/auth\/callback\?token=/);
    expect(magicLinks.rows[0]!.tokenHash).not.toBe(token);
  });

  it("n'envoie rien, en silence, aux domaines non autorisés", async () => {
    const { auth, mailer } = buildTestContext();
    await expect(auth.requestMagicLink({ email: "jane@gmail.com" })).resolves.toBeUndefined();
    expect(mailer.sent).toHaveLength(0);
  });

  it("crée un utilisateur lecteur et une session au premier clic", async () => {
    const { auth, mailer, users } = buildTestContext();
    await auth.requestMagicLink({ email: "jane@example.org", redirectTo: "/a/xyz" });

    const session = await auth.consumeMagicLink(tokenFromUrl(mailer.sent[0]!.url));
    expect(session.redirectTo).toBe("/a/xyz");
    expect(session.user.role).toBe("viewer");
    expect(await users.findByEmail("jane@example.org")).not.toBeNull();
    expect((await auth.authenticate(session.token))?.email).toBe("jane@example.org");
  });

  it("refuse un lien déjà utilisé", async () => {
    const { auth, mailer } = buildTestContext();
    await auth.requestMagicLink({ email: "jane@example.org" });
    const token = tokenFromUrl(mailer.sent[0]!.url);

    await auth.consumeMagicLink(token);
    await expect(auth.consumeMagicLink(token)).rejects.toMatchObject({ status: 401 });
  });

  it("refuse un lien expiré", async () => {
    const { auth, mailer, clock } = buildTestContext();
    await auth.requestMagicLink({ email: "jane@example.org" });
    clock.advance((MAGIC_LINK_TTL_MINUTES + 1) * 60_000);

    await expect(auth.consumeMagicLink(tokenFromUrl(mailer.sent[0]!.url))).rejects.toMatchObject({ status: 401 });
  });

  it("promeut admin les adresses de ADMIN_EMAILS", async () => {
    const { auth, mailer } = buildTestContext({ adminEmails: ["boss@example.org"] });
    await auth.requestMagicLink({ email: "boss@example.org" });
    const session = await auth.consumeMagicLink(tokenFromUrl(mailer.sent[0]!.url));
    expect(session.user.role).toBe("admin");
  });

  it("invalide la session à la déconnexion", async () => {
    const { auth, mailer } = buildTestContext();
    await auth.requestMagicLink({ email: "jane@example.org" });
    const session = await auth.consumeMagicLink(tokenFromUrl(mailer.sent[0]!.url));

    await auth.logout(session.token);
    expect(await auth.authenticate(session.token)).toBeNull();
  });
});
