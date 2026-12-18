import { ALLOWED_CDN_HOSTS } from "./compat.js";

const cdn = ALLOWED_CDN_HOSTS.map((h) => `https://${h}`).join(" ");

/**
 * CSP appliquée au HTML d'un artefact quand on le sert.
 * La directive sandbox (sans allow-same-origin) donne au document une origine opaque :
 * même chargé depuis l'origine de l'app, il n'a accès ni aux cookies ni à l'API.
 */
export const RENDER_CSP = [
  "sandbox allow-scripts allow-popups allow-forms allow-modals allow-downloads",
  "default-src 'none'",
  `script-src 'unsafe-inline' 'unsafe-eval' blob: ${cdn}`,
  `style-src 'unsafe-inline' ${cdn}`,
  `font-src data: ${cdn}`,
  "img-src data: blob: https:",
  "media-src data: blob: https:",
  `connect-src data: blob: ${cdn}`,
  "worker-src blob:",
  "frame-ancestors 'self'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");
