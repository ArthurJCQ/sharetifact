import type { Mailer } from "../../modules/auth/ports.js";
import { magicLinkEmail } from "./templates.js";

const BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email";

export class BrevoMailer implements Mailer {
  constructor(
    private readonly apiKey: string,
    private readonly sender: { email: string; name: string },
  ) {}

  async sendMagicLink(input: { to: string; url: string; expiresInMinutes: number }): Promise<void> {
    const { subject, html, text } = magicLinkEmail(input);
    const res = await fetch(BREVO_ENDPOINT, {
      method: "POST",
      headers: { "api-key": this.apiKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: this.sender,
        to: [{ email: input.to }],
        subject,
        htmlContent: html,
        textContent: text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      throw new Error(`Brevo a répondu ${res.status} : ${await res.text().catch(() => "")}`);
    }
  }
}
