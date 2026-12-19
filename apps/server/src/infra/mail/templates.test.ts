import { describe, expect, it } from "vitest";
import { magicLinkEmail } from "./templates.js";

describe("magicLinkEmail", () => {
  it("met le lien dans le bouton et en clair, échappé, avec la durée de validité", () => {
    const url = 'https://sharetifact.test/auth/callback?token=a&b"c';
    const { subject, html, text } = magicLinkEmail({ url, expiresInMinutes: 15 });
    expect(subject).toBe("Votre lien de connexion à Sharetifact");
    expect(html).not.toContain(url);
    expect(html.match(/href="https:\/\/sharetifact\.test\/auth\/callback\?token=a&amp;b&quot;c"/g)).toHaveLength(2);
    expect(html).toContain("15 minutes");
    // Repli en fond uni pour les messageries qui ignorent les dégradés (Outlook).
    expect(html).toContain('bgcolor="#d33857"');
    expect(text).toContain(url);
  });
});
