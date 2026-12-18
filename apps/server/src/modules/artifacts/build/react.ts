import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import { htmlPage } from "./templates.js";
import { LIB_UTILS, SHADCN_CSS_VARIABLES, SHADCN_THEME, UI_COMPONENTS } from "./ui-components.js";

/**
 * Bibliothèques utilisables dans un artefact React, alignées sur celles qu'utilisent couramment les assistants IA.
 * Un import hors de cette liste fait échouer la compilation avec un message clair.
 */
export const REACT_ALLOWED_PACKAGES = [
  "react",
  "react-dom",
  "recharts",
  "lucide-react",
  "lodash",
  "d3",
  "three",
  "papaparse",
  "mathjs",
  "chart.js",
  "date-fns",
] as const;

export class ReactBuildError extends Error {
  constructor(readonly details: string[]) {
    super(details[0] ?? "Compilation échouée");
  }
}

/** Les imports sont résolus depuis ce dossier, qui voit le node_modules du serveur. */
const RESOLVE_DIR = path.dirname(fileURLToPath(import.meta.url));

const ARTIFACT_MODULE = "sharetifact:artifact";
const ENTRY = `
import * as React from "react";
import { createRoot } from "react-dom/client";
import App from "${ARTIFACT_MODULE}";
createRoot(document.getElementById("root")).render(React.createElement(App));
`;

function packageName(specifier: string): string {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
}

const artifactPlugin = (source: string): esbuild.Plugin => ({
  name: "sharetifact-artifact",
  setup(build) {
    build.onResolve({ filter: /^sharetifact:artifact$/ }, () => ({ path: "artefact.jsx", namespace: "artifact" }));
    build.onLoad({ filter: /.*/, namespace: "artifact" }, () => ({
      contents: source,
      loader: "tsx",
      resolveDir: RESOLVE_DIR,
    }));

    build.onResolve({ filter: /^@\/lib\/utils$/ }, () => ({ path: "utils", namespace: "ui-lib" }));
    build.onLoad({ filter: /.*/, namespace: "ui-lib" }, () => ({ contents: LIB_UTILS, loader: "js" }));

    build.onResolve({ filter: /^@\/components\/ui\// }, (args) => {
      const name = args.path.slice("@/components/ui/".length);
      if (!UI_COMPONENTS[name]) {
        return {
          errors: [
            {
              text: `Composant shadcn/ui non disponible : "${args.path}". Disponibles : ${Object.keys(UI_COMPONENTS).join(", ")}.`,
            },
          ],
        };
      }
      return { path: name, namespace: "ui" };
    });
    build.onLoad({ filter: /.*/, namespace: "ui" }, (args) => ({
      contents: UI_COMPONENTS[args.path]!,
      loader: "jsx",
      resolveDir: RESOLVE_DIR,
    }));

    // Imports écrits dans l'artefact : uniquement la liste fixe de bibliothèques.
    build.onResolve({ filter: /.*/, namespace: "artifact" }, (args) => {
      if (args.path.startsWith("@/")) return undefined;
      if (args.path.startsWith(".") || args.path.startsWith("/")) {
        return {
          errors: [
            { text: `Import relatif non pris en charge : "${args.path}". L'artefact doit tenir dans un seul fichier.` },
          ],
        };
      }
      if (/^https?:/.test(args.path)) {
        return { errors: [{ text: `Import depuis une URL non pris en charge : "${args.path}".` }] };
      }
      if (!(REACT_ALLOWED_PACKAGES as readonly string[]).includes(packageName(args.path))) {
        return {
          errors: [
            {
              text: `Bibliothèque non disponible : "${args.path}". Bibliothèques disponibles : ${REACT_ALLOWED_PACKAGES.join(", ")}, et les composants @/components/ui/*.`,
            },
          ],
        };
      }
      return undefined; // résolution normale dans node_modules
    });
  },
});

function formatMessage(m: esbuild.Message): string {
  if (/No matching export in "artifact:.*" for import "default"/.test(m.text)) {
    return "Le composant doit être exporté par défaut (export default function App() { … }).";
  }
  const loc =
    m.location && m.location.file.startsWith("artifact:")
      ? `Ligne ${m.location.line}, colonne ${m.location.column + 1} : `
      : "";
  const line = loc && m.location?.lineText ? `\n    ${m.location.lineText.trim()}` : "";
  return `${loc}${m.text}${line}`;
}

async function compileTailwind(source: string): Promise<string> {
  const result = await postcss([
    tailwindcss({
      content: [{ raw: [source, ...Object.values(UI_COMPONENTS)].join("\n"), extension: "jsx" }],
      theme: SHADCN_THEME,
    }),
  ]).process(
    `@tailwind base;\n@tailwind components;\n@tailwind utilities;\n@layer base {\n${SHADCN_CSS_VARIABLES}\n}`,
    {
      from: undefined,
    },
  );
  return result.css;
}

/** Compile un composant React (JSX, export default) en une page HTML autonome. */
export async function buildReact(source: string, title?: string): Promise<string> {
  if (!/\bexport\s+default\b|\bas\s+default\b/.test(source)) {
    throw new ReactBuildError(["Le composant doit être exporté par défaut (export default function App() { … })."]);
  }

  let js: string;
  try {
    const result = await esbuild.build({
      stdin: { contents: ENTRY, resolveDir: RESOLVE_DIR, loader: "jsx", sourcefile: "entree.jsx" },
      bundle: true,
      write: false,
      format: "iife",
      platform: "browser",
      target: "es2020",
      minify: true,
      jsx: "automatic",
      legalComments: "none",
      define: { "process.env.NODE_ENV": '"production"' },
      logLevel: "silent",
      plugins: [artifactPlugin(source)],
    });
    js = result.outputFiles[0]!.text;
  } catch (err) {
    const failure = err as esbuild.BuildFailure;
    if (Array.isArray(failure.errors) && failure.errors.length > 0) {
      throw new ReactBuildError(failure.errors.slice(0, 10).map(formatMessage));
    }
    throw err;
  }

  const css = await compileTailwind(source);
  return htmlPage({
    title,
    head: `<style>${css}</style>`,
    // esbuild échappe déjà « </script » dans les chaînes du bundle.
    body: `<div id="root"></div>\n<script>${js}</script>`,
  });
}
