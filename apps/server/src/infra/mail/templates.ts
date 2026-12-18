const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Couleurs de l'interface (apps/web/src/ui/tokens.css), en dur : les messageries ignorent
 * les variables CSS et les polices web.
 */
const THEME = {
  brand: "#d33857",
  brandSoft: "#fdf0f3",
  accent: "#001733",
  pageBg: "#f5f6f8",
  surface: "#ffffff",
  line: "#e5e7eb",
  text: "#2b3a52",
  textSoft: "#5d6b80",
  title: "#001733",
  font: "'Inter', 'Segoe UI', Arial, Helvetica, sans-serif",
};

/** Logo Sharetifact (quatre tuiles), en tableau pour Outlook. */
function brandMark(): string {
  const tile = (radius: number, opacity: number) =>
    `<td width="12" height="12" style="width:12px;height:12px;background:${THEME.brand};border-radius:${radius}px;opacity:${opacity};font-size:0;line-height:0">&nbsp;</td>`;
  const gap = `<td width="4" style="width:4px;font-size:0;line-height:0">&nbsp;</td>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate">
<tr>${tile(3, 1)}${gap}${tile(6, 0.55)}</tr>
<tr><td colspan="3" height="4" style="height:4px;font-size:0;line-height:0">&nbsp;</td></tr>
<tr>${tile(6, 0.55)}${gap}${tile(3, 1)}</tr>
</table>`;
}

export function magicLinkEmail({ url, expiresInMinutes }: { url: string; expiresInMinutes: number }) {
  const subject = "Votre lien de connexion à Sharetifact";
  const text = `Bonjour,\n\nCliquez sur ce lien pour vous connecter à Sharetifact :\n${url}\n\nIl est valable ${expiresInMinutes} minutes et ne fonctionne qu'une fois. Si vous n'avez rien demandé, ignorez ce message.`;
  const safeUrl = escapeHtml(url);
  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${subject}</title>
</head>
<body style="margin:0;padding:0;background:${THEME.pageBg};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">Votre lien de connexion, valable ${expiresInMinutes} minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${THEME.pageBg}" style="background:${THEME.pageBg}">
<tr><td align="center" style="padding:32px 16px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px">
    <tr><td style="padding:0 8px 20px">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="vertical-align:middle">${brandMark()}</td>
        <td style="vertical-align:middle;padding-left:10px;font-family:${THEME.font};font-size:20px;line-height:28px;font-weight:600;color:${THEME.title}">Sharetifact</td>
      </tr></table>
    </td></tr>
    <tr><td bgcolor="${THEME.surface}" style="background:${THEME.surface};border:1px solid ${THEME.line};border-radius:20px;padding:36px 32px">
      <h1 style="margin:0 0 12px;font-family:${THEME.font};font-size:24px;line-height:32px;font-weight:600;color:${THEME.title}">Connexion à Sharetifact</h1>
      <p style="margin:0 0 28px;font-family:${THEME.font};font-size:16px;line-height:24px;color:${THEME.text}">Bonjour,<br>cliquez sur le bouton ci-dessous pour vous connecter à la galerie d'artefacts Sharetifact.</p>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td align="center" bgcolor="${THEME.brand}" style="border-radius:999px;background:${THEME.brand};background-image:linear-gradient(90deg, ${THEME.brand} 65%, ${THEME.accent} 100%)">
          <a href="${safeUrl}" style="display:inline-block;padding:12px 32px;font-family:${THEME.font};font-size:16px;line-height:24px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:999px">Me connecter</a>
        </td>
      </tr></table>
      <p style="margin:28px 0 0;padding:12px 16px;background:${THEME.brandSoft};border-radius:12px;font-family:${THEME.font};font-size:14px;line-height:20px;color:${THEME.text}">Ce lien est valable <strong>${expiresInMinutes} minutes</strong> et ne fonctionne qu'une fois.</p>
      <p style="margin:20px 0 0;font-family:${THEME.font};font-size:12px;line-height:16px;color:${THEME.textSoft}">Le bouton ne marche pas ? Copiez ce lien dans votre navigateur :<br><a href="${safeUrl}" style="color:${THEME.textSoft};word-break:break-all">${safeUrl}</a></p>
    </td></tr>
    <tr><td style="padding:20px 8px 0;font-family:${THEME.font};font-size:12px;line-height:16px;color:${THEME.textSoft}">Si vous n'avez rien demandé, ignorez ce message : personne ne pourra se connecter sans ce lien.</td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
  return { subject, text, html };
}
