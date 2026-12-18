import { createTransport } from "nodemailer";
import type { Mailer } from "../../modules/auth/ports.js";
import { magicLinkEmail } from "./templates.js";

/** Ce dont le mailer a besoin d'un transport nodemailer (remplaçable dans les tests). */
export interface MailTransport {
  sendMail(message: {
    from: { address: string; name: string };
    to: string;
    subject: string;
    html: string;
    text: string;
  }): Promise<unknown>;
}

/**
 * Envoi par SMTP, chez n'importe quel fournisseur (Brevo, Mailgun, SES, Postmark, Gmail, serveur interne…).
 * SMTP_URL au format smtp://utilisateur:mot-de-passe@hôte:587 (STARTTLS) ou smtps://…:465 (TLS).
 */
export class SmtpMailer implements Mailer {
  constructor(
    private readonly transport: MailTransport,
    private readonly sender: { email: string; name: string },
  ) {}

  static fromUrl(url: string, sender: { email: string; name: string }): SmtpMailer {
    return new SmtpMailer(createTransport(url), sender);
  }

  async sendMagicLink(input: { to: string; url: string; expiresInMinutes: number }): Promise<void> {
    const { subject, html, text } = magicLinkEmail(input);
    await this.transport.sendMail({
      from: { address: this.sender.email, name: this.sender.name },
      to: input.to,
      subject,
      html,
      text,
    });
  }
}
