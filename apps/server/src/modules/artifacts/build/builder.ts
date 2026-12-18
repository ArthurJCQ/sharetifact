import type { ArtifactType, CompatReport } from "@sharetifact/shared";
import { marked } from "marked";
import { unprocessable } from "../../../shared/errors.js";
import type { ArtifactBuilder, BuildOutput } from "../artifacts.js";
import { analyzeCompat } from "./compat.js";
import { buildReact, ReactBuildError } from "./react.js";
import { CENTERED_STYLE, escapeHtml, htmlPage, MARKDOWN_STYLE, MERMAID_SCRIPT } from "./templates.js";

const buildFailed = (type: ArtifactType, details: string[]) =>
  unprocessable("build_failed", `La compilation de l'artefact (${type}) a échoué : rien n'a été publié.`, details);

const looksLikeReact = (s: string) => /^\s*import\s.+from\s+["']react["']/m.test(s) && /\bexport\s+default\b/.test(s);
const looksLikeHtmlDocument = (s: string) => /^\s*(<!doctype html|<html[\s>])/i.test(s);
const SVG_START = /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!doctype svg[^>]*>\s*)?<svg[\s>]/i;

/** Compilation de tous les types d'artefacts Claude en page HTML autonome (PLAN 6bis). */
export class DefaultArtifactBuilder implements ArtifactBuilder {
  analyze(_type: ArtifactType, source: string): CompatReport {
    return analyzeCompat(source);
  }

  async build(type: ArtifactType, source: string, title?: string): Promise<BuildOutput> {
    const html = await this.render(type, source, title);
    return { html, compat: this.analyze(type, source) };
  }

  private async render(type: ArtifactType, source: string, title?: string): Promise<string> {
    if (!source.trim()) throw buildFailed(type, ["Le contenu est vide."]);

    switch (type) {
      case "html":
        if (looksLikeReact(source)) {
          throw buildFailed(type, ['Ce contenu ressemble à un composant React : publiez-le avec type="react".']);
        }
        // Un fragment HTML est enveloppé dans une page complète.
        return looksLikeHtmlDocument(source) ? source : htmlPage({ title, body: source });

      case "react":
        if (looksLikeHtmlDocument(source)) {
          throw buildFailed(type, ['Ce contenu est une page HTML : publiez-le avec type="html".']);
        }
        try {
          return await buildReact(source, title);
        } catch (err) {
          if (err instanceof ReactBuildError) throw buildFailed(type, err.details);
          throw err;
        }

      case "markdown": {
        const body = await marked.parse(source, { gfm: true });
        return htmlPage({ title, head: MARKDOWN_STYLE, body: `<main>${body}</main>` });
      }

      case "svg":
        if (!SVG_START.test(source) || !/<\/svg>\s*$/i.test(source)) {
          throw buildFailed(type, ["Le contenu doit être un document SVG qui commence par <svg et finit par </svg>."]);
        }
        return htmlPage({ title, head: CENTERED_STYLE, body: source.replace(/^\s*<\?xml[^>]*>\s*/i, "") });

      case "mermaid":
        if (/^\s*</.test(source)) {
          throw buildFailed(type, [
            "Le contenu doit être la définition Mermaid brute (par exemple « graph TD; A-->B »), sans HTML.",
          ]);
        }
        return htmlPage({
          title,
          head: CENTERED_STYLE + MERMAID_SCRIPT,
          body: `<pre class="mermaid">${escapeHtml(source)}</pre>`,
        });
    }
  }
}
