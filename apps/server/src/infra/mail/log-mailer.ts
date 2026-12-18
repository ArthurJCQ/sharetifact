import type { Logger } from "pino";
import type { Mailer } from "../../modules/auth/ports.js";

/** Développement uniquement : écrit le lien dans les logs au lieu de l'envoyer. */
export class LogMailer implements Mailer {
  constructor(private readonly logger: Logger) {}

  async sendMagicLink(input: { to: string; url: string }): Promise<void> {
    this.logger.warn({ to: input.to, url: input.url }, "Lien magique (non envoyé, pas de BREVO_API_KEY)");
  }
}
