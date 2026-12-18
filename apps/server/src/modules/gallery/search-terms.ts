const ACCENTS = "àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæ";
const PLAIN = "aaaaaaceeeeiiiinooooouuuuyyoa";

/** Même normalisation que la colonne search_vector (voir db/schema.ts). */
export function unaccent(text: string): string {
  let out = "";
  for (const ch of text.toLowerCase()) {
    const i = ACCENTS.indexOf(ch);
    out += i >= 0 ? PLAIN[i] : ch;
  }
  return out;
}

/** Découpe une saisie libre en mots exploitables par to_tsquery (lettres et chiffres seulement). */
export function toSearchTerms(query: string | undefined): string[] {
  if (!query) return [];
  return unaccent(query)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0)
    .slice(0, 8);
}
