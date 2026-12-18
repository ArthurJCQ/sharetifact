import { describe, expect, it } from "vitest";
import { type MailTransport, SmtpMailer } from "./smtp-mailer.js";

describe("SmtpMailer", () => {
  it("envoie le lien magique depuis l'expéditeur configuré", async () => {
    const sent: Parameters<MailTransport["sendMail"]>[0][] = [];
    const mailer = new SmtpMailer(
      { sendMail: async (m) => void sent.push(m) },
      { email: "no-reply@example.com", name: "Sharetifact" },
    );
    await mailer.sendMagicLink({
      to: "jane@example.com",
      url: "https://app.example.com/auth?t=1",
      expiresInMinutes: 15,
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: "jane@example.com",
      from: { address: "no-reply@example.com", name: "Sharetifact" },
    });
    expect(sent[0]!.html).toContain("https://app.example.com/auth?t=1");
    expect(sent[0]!.text).toContain("https://app.example.com/auth?t=1");
  });

  it("se construit depuis une URL SMTP sans se connecter", () => {
    expect(() =>
      SmtpMailer.fromUrl("smtp://user:pass@smtp.example.com:587", { email: "a@example.com", name: "S" }),
    ).not.toThrow();
  });
});
