import { describe, expect, it } from "vitest";
import { AppError } from "../../../shared/errors.js";
import { DefaultArtifactBuilder } from "./builder.js";

const builder = new DefaultArtifactBuilder();

async function buildError(type: Parameters<typeof builder.build>[0], source: string): Promise<AppError> {
  try {
    await builder.build(type, source);
  } catch (err) {
    if (err instanceof AppError) return err;
    throw err;
  }
  throw new Error("La compilation aurait dû échouer");
}

const COUNTER = `
import { useState } from "react";
import { Plus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export default function Counter() {
  const [n, setN] = useState(0);
  return (
    <Card className="m-8 max-w-sm">
      <CardHeader><CardTitle>Compteur</CardTitle></CardHeader>
      <CardContent className="flex items-center gap-4">
        <span className="text-3xl font-bold text-emerald-600">{n}</span>
        <Button onClick={() => setN(n + 1)}><Plus className="h-4 w-4" />Ajouter</Button>
      </CardContent>
    </Card>
  );
}
`;

describe("DefaultArtifactBuilder", () => {
  it("compile un composant React avec lucide, shadcn/ui et Tailwind", async () => {
    const { html } = await builder.build("react", COUNTER, "Compteur");
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain('<div id="root"></div>');
    expect(html).toContain(".text-emerald-600");
    expect(html).toContain(".bg-primary");
    expect(html).not.toContain("@/components/ui");
  }, 30_000);

  it("refuse une bibliothèque hors liste avec un message clair", async () => {
    const err = await buildError(
      "react",
      `import axios from "axios";\nexport default () => <div>{String(axios)}</div>;`,
    );
    expect(err.status).toBe(422);
    expect(err.code).toBe("build_failed");
    expect(err.details![0]).toMatch(/Bibliothèque non disponible : "axios"/);
  });

  it("donne la ligne d'une erreur de syntaxe", async () => {
    const err = await buildError("react", `export default function A() {\n  return <div>;\n}`);
    expect(err.details![0]).toMatch(/^Ligne \d+, colonne \d+/);
  });

  it("exige un export par défaut", async () => {
    const err = await buildError("react", `export function A() { return <div/>; }`);
    expect(err.details![0]).toMatch(/export default/);
  });

  it("refuse un composant shadcn inconnu", async () => {
    const err = await buildError(
      "react",
      `import { Dialog } from "@/components/ui/dialog";\nexport default () => <Dialog/>;`,
    );
    expect(err.details![0]).toMatch(/shadcn\/ui non disponible/);
  });

  it("enveloppe un fragment HTML et garde une page complète telle quelle", async () => {
    expect((await builder.build("html", "<h1>Salut</h1>")).html).toMatch(/^<!doctype html>[\s\S]*<h1>Salut<\/h1>/);
    const page = "<!DOCTYPE html><html><body>ok</body></html>";
    expect((await builder.build("html", page)).html).toBe(page);
  });

  it("signale un composant React publié comme HTML", async () => {
    const err = await buildError("html", `import React from "react";\nexport default function A() { return <div/>; }`);
    expect(err.details![0]).toMatch(/type="react"/);
  });

  it("convertit le Markdown, le SVG et le Mermaid", async () => {
    expect((await builder.build("markdown", "# Titre\n\n| a | b |\n|---|---|\n| 1 | 2 |")).html).toContain(
      "<h1>Titre</h1>",
    );
    expect((await builder.build("svg", '<?xml version="1.0"?><svg viewBox="0 0 1 1"></svg>')).html).toContain(
      "<svg viewBox",
    );
    await expect(builder.build("svg", "<div/>")).rejects.toThrow(AppError);
    const mermaid = await builder.build("mermaid", "graph TD; A-->B");
    expect(mermaid.html).toContain('<pre class="mermaid">graph TD; A--&gt;B</pre>');
  });

  it("détecte les dépendances à l'assistant d'origine et les ressources externes", async () => {
    const { compat } = await builder.build(
      "html",
      `<script src="https://cdn.jsdelivr.net/npm/x"></script><script src="https://evil.example/x.js"></script><script>window.claude.complete("x")</script>`,
    );
    expect(compat.dependsOnHostApi).toBe(true);
    expect(compat.dependsOnConnector).toBe(false);
    expect(compat.externalHosts).toEqual(["evil.example"]);
    expect(compat.warnings).toHaveLength(2);
  });
});
