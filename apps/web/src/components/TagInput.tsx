import { Tag, TextField } from "../ui";
import { type KeyboardEvent, useState } from "react";

/** Saisie de tags : Entrée ou virgule pour valider, suggestions issues des tags existants. */
export function TagInput({
  value,
  onChange,
  suggestions,
  max = 20,
}: {
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions: string[];
  max?: number;
}) {
  const [draft, setDraft] = useState("");

  const add = (raw: string) => {
    const tag = raw.trim().replace(/,$/, "").trim();
    if (!tag || value.length >= max || value.some((t) => t.toLowerCase() === tag.toLowerCase())) return;
    onChange([...value, tag]);
    setDraft("");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add(draft);
    } else if (e.key === "Backspace" && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  const matching = draft
    ? suggestions.filter((s) => s.toLowerCase().includes(draft.toLowerCase()) && !value.includes(s)).slice(0, 6)
    : [];

  return (
    <div className="tag-input">
      <TextField
        id="tags"
        label="Tags"
        helpText={`Entrée ou virgule pour ajouter un tag (${value.length}/${max}).`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => add(draft)}
        disabled={value.length >= max}
      />
      {matching.length > 0 && (
        <div className="tag-input__suggestions" aria-label="Suggestions">
          {matching.map((s) => (
            <Tag
              key={s}
              outlined
              render={<button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => add(s)} />}
            >
              + {s}
            </Tag>
          ))}
        </div>
      )}
      {value.length > 0 && (
        <ul className="tag-row" aria-label="Tags choisis">
          {value.map((t) => (
            <li key={t}>
              <Tag status="info" onRemove={() => onChange(value.filter((x) => x !== t))} removeLabel={`Retirer ${t}`}>
                {t}
              </Tag>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
