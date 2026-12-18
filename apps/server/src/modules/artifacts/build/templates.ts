export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

interface PageOptions {
  title?: string;
  head?: string;
  body: string;
}

export function htmlPage({ title = "Artefact", head = "", body }: PageOptions): string {
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
${head}
</head>
<body>
${body}
</body>
</html>
`;
}

export const MARKDOWN_STYLE = `<style>
  :root { color-scheme: light; }
  body { margin: 0; background: #fff; color: #1f2933; font: 16px/1.65 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 780px; margin: 0 auto; padding: 40px 24px 64px; }
  h1, h2, h3, h4 { color: #001733; line-height: 1.25; margin: 1.6em 0 0.6em; }
  h1 { font-size: 2em; margin-top: 0; } h2 { font-size: 1.5em; border-bottom: 1px solid #e4e7eb; padding-bottom: .3em; }
  a { color: #d33857; }
  code { background: #f1f3f5; padding: .15em .35em; border-radius: 4px; font-size: .9em; }
  pre { background: #f1f3f5; padding: 14px 16px; border-radius: 8px; overflow: auto; }
  pre code { background: none; padding: 0; }
  blockquote { margin: 0; padding: 0 1em; color: #52606d; border-left: 4px solid #d33857; }
  table { border-collapse: collapse; width: 100%; margin: 1em 0; }
  th, td { border: 1px solid #e4e7eb; padding: 6px 10px; text-align: left; }
  th { background: #f5f7fa; }
  img { max-width: 100%; }
  hr { border: 0; border-top: 1px solid #e4e7eb; margin: 2em 0; }
</style>`;

export const CENTERED_STYLE = `<style>
  html, body { margin: 0; height: 100%; }
  body { display: flex; align-items: center; justify-content: center; background: #fff; }
  body > svg, body > .mermaid { max-width: 100%; max-height: 100vh; }
  .mermaid { padding: 24px; box-sizing: border-box; }
</style>`;

/** Version figée de Mermaid, chargée depuis un CDN autorisé par la CSP de rendu. */
export const MERMAID_SCRIPT = `<script type="module">
  import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
  mermaid.initialize({ startOnLoad: true, securityLevel: "strict" });
</script>`;
