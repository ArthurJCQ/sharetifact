import {
  ActionButton,
  Breadcrumb,
  BreadcrumbItem,
  Dropdown,
  FileUpload,
  InformationBanner,
  Switch,
  TabsSegmented,
  TabsSegmentedList,
  TabsSegmentedPanel,
  TabsSegmentedTab,
  Textarea,
  TextField,
} from "../ui";
import {
  ARTIFACT_TYPES,
  type ArtifactType,
  type CategoryDto,
  MAX_ARTIFACT_BYTES,
  type TeamDto,
  type UpdateArtifactInput,
} from "@sharetifact/shared";
import { type FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, HttpError } from "../api";
import { TagInput } from "../components/TagInput";
import { TYPE_LABELS } from "../format";

const EXTENSIONS: Record<string, ArtifactType> = {
  html: "html",
  htm: "html",
  jsx: "react",
  tsx: "react",
  md: "markdown",
  markdown: "markdown",
  svg: "svg",
  mmd: "mermaid",
  mermaid: "mermaid",
};

const ACCEPT = ".html,.htm,.jsx,.tsx,.md,.markdown,.svg,.mmd,.mermaid";
const NO_CATEGORY = "none";
/** Valeur du sélecteur de visibilité pour « pas de team ». */
const EVERYONE = "__everyone__";

function guessType(fileName: string, content: string): ArtifactType | null {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (EXTENSIONS[ext]) return EXTENSIONS[ext];
  const head = content.trimStart().slice(0, 200).toLowerCase();
  if (head.startsWith("<!doctype html") || head.startsWith("<html")) return "html";
  if (head.startsWith("<svg") || head.startsWith("<?xml")) return "svg";
  if (/export default|import react/.test(content.slice(0, 2000).toLowerCase())) return "react";
  return null;
}

function formatSize(bytes: number): string {
  return bytes < 1024
    ? `${bytes} o`
    : bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} Ko`
      : `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}

/** Publication web : création (/publish) ou modification et nouvelle version (/a/:id/edit). */
export function PublishPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();

  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [teams, setTeams] = useState<TeamDto[]>([]);
  const [team, setTeam] = useState("");
  const [knownTags, setKnownTags] = useState<string[]>([]);
  const [originalTitle, setOriginalTitle] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [type, setType] = useState<ArtifactType>("html");
  const [source, setSource] = useState<"file" | "code">("file");
  const [content, setContent] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ message: string; details: string[] } | null>(null);

  useEffect(() => {
    api.categories().then(setCategories).catch(console.error);
    api.teams().then(setTeams).catch(console.error);
    api
      .facets()
      .then((f) => setKnownTags(f.tags.map((t) => t.name)))
      .catch(console.error);
    if (id) {
      api
        .artifact(id)
        .then((a) => {
          setOriginalTitle(a.title);
          setTitle(a.title);
          setDescription(a.description ?? "");
          setCategory(a.category?.slug ?? "");
          setTeam(a.team?.slug ?? "");
          setTags(a.tags.map((t) => t.name));
          setType(a.type);
        })
        .catch((e: Error) => setError({ message: e.message, details: [] }));
    }
  }, [id]);

  async function onFilesChange(next: File[]) {
    const file = next.at(-1);
    setFiles(file ? [file] : []);
    setError(null);
    if (!file) {
      setContent("");
      return;
    }
    const text = await file.text();
    setContent(text);
    const guessed = guessType(file.name, text);
    if (guessed) setType(guessed);
    if (!title) setTitle(file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const metadata = {
      title: title.trim(),
      description: description.trim() || null,
      category: category || null,
      team: team || null,
      tags,
      note: note.trim() || undefined,
    };
    try {
      if (editing && id) {
        const input: UpdateArtifactInput = { ...metadata, ...(content ? { content, type } : {}) };
        await api.update(id, input);
        navigate(`/a/${id}`);
      } else {
        if (!content)
          throw new HttpError(400, "empty", "Ajoutez le contenu de l'artefact : un fichier ou du code collé.");
        const res = await api.publish({ ...metadata, type, content, status: draft ? "draft" : "published" });
        navigate(`/a/${res.artifact.id}`);
      }
    } catch (err) {
      const details =
        err instanceof HttpError
          ? err.details.map((d) =>
              typeof d === "string" ? d : ((d as { message?: string }).message ?? JSON.stringify(d)),
            )
          : [];
      setError({ message: (err as Error).message, details });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setSubmitting(false);
    }
  }

  const cancelTo = editing && id ? `/a/${id}` : "/";

  return (
    <div className="page publish">
      <Breadcrumb aria-label="Fil d'Ariane">
        <BreadcrumbItem home aria-label="Galerie" render={<Link to="/" />} />
        {editing && id && (
          <BreadcrumbItem render={<Link to={`/a/${id}`} />}>{originalTitle || "Artefact"}</BreadcrumbItem>
        )}
        <BreadcrumbItem>{editing ? "Modifier" : "Publier"}</BreadcrumbItem>
      </Breadcrumb>

      <header className="page-head">
        <h1>{editing ? "Modifier l'artefact" : "Publier un artefact"}</h1>
        <p className="page-head__subtitle">
          {editing
            ? "Changez ses informations, ou déposez un nouveau contenu pour créer une nouvelle version."
            : "Le plus simple : demandez à votre assistant IA de le publier avec le connecteur MCP Sharetifact. Sinon, déposez-le ici."}
        </p>
      </header>

      {error && (
        <InformationBanner status="negative" role="alert" title={error.message}>
          {error.details.length > 0 ? (
            <ul className="plain-list">
              {error.details.map((d) => (
                <li key={d}>
                  <code>{d}</code>
                </li>
              ))}
            </ul>
          ) : (
            "Corrigez puis réessayez."
          )}
        </InformationBanner>
      )}

      <form className="publish__form" onSubmit={onSubmit}>
        <section className="panel" aria-labelledby="content-title">
          <div className="panel__head">
            <h2 id="content-title">{editing ? "Nouvelle version" : "Contenu"}</h2>
            {editing && <p className="panel__hint">Facultatif : laissez vide pour ne changer que les informations.</p>}
          </div>
          <TabsSegmented value={source} onValueChange={(v) => setSource(v as "file" | "code")}>
            <TabsSegmentedList aria-label="Source du contenu">
              <TabsSegmentedTab value="file">Déposer un fichier</TabsSegmentedTab>
              <TabsSegmentedTab value="code">Coller le code</TabsSegmentedTab>
            </TabsSegmentedList>
            <TabsSegmentedPanel value="file" className="panel__tab">
              <FileUpload
                accept={ACCEPT}
                files={files}
                onFilesChange={(f) => void onFilesChange(f)}
                maxFileSize={MAX_ARTIFACT_BYTES}
                onFilesRejected={(r) =>
                  setError({
                    message:
                      r[0]?.reason === "type"
                        ? "Ce type de fichier n'est pas accepté."
                        : `Le fichier dépasse ${MAX_ARTIFACT_BYTES / 1024 / 1024} Mo.`,
                    details: [],
                  })
                }
                formatsText="Formats : .html, .jsx, .tsx, .md, .svg, .mmd"
                helpText={`Un fichier, ${MAX_ARTIFACT_BYTES / 1024 / 1024} Mo au plus. Le type est détecté tout seul.`}
                describeFile={(f) => formatSize(f.size)}
                removeLabel={(f) => `Retirer ${f.name}`}
              >
                Choisir ou déposer un fichier
              </FileUpload>
            </TabsSegmentedPanel>
            <TabsSegmentedPanel value="code" className="panel__tab">
              <Textarea
                className="code-field"
                label="Code de l'artefact"
                rows={14}
                spellCheck={false}
                value={content}
                onChange={(e) => {
                  setContent(e.target.value);
                  setFiles([]);
                }}
                placeholder={editing ? "Laisser vide pour ne changer que les informations." : "<!doctype html>…"}
              />
            </TabsSegmentedPanel>
          </TabsSegmented>
          <div className="form-row">
            <Dropdown
              label="Type"
              options={ARTIFACT_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] }))}
              value={type}
              onValueChange={(v) => v && setType(v as ArtifactType)}
            />
            <TextField
              label="Note de version"
              helpText="Ce qui change, en une phrase (facultatif)."
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </section>

        <section className="panel" aria-labelledby="info-title">
          <div className="panel__head">
            <h2 id="info-title">Informations</h2>
            <p className="panel__hint">Elles aident vos collègues à trouver l'artefact dans la galerie.</p>
          </div>
          <TextField label="Titre" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
          <Textarea
            label="Description"
            rows={3}
            maxLength={2000}
            helpText="À quoi sert cet artefact, pour qui ?"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Dropdown
            label="Catégorie"
            options={[
              { value: NO_CATEGORY, label: "Aucune" },
              ...categories.map((c) => ({ value: c.slug, label: c.name })),
            ]}
            value={category || NO_CATEGORY}
            onValueChange={(v) => setCategory(!v || v === NO_CATEGORY ? "" : v)}
          />
          <TagInput value={tags} onChange={setTags} suggestions={knownTags} />
          {teams.length > 0 && (
            <Dropdown
              label="Visible par"
              helpText="Une team (un client, par exemple) ouvre l'artefact à ses membres. Sans team, il reste interne : visible par les Auteurs et les admins seulement."
              options={[
                { value: EVERYONE, label: "Interne (Auteurs et admins)" },
                ...teams.map((t) => ({ value: t.slug, label: `Team ${t.name}` })),
              ]}
              value={team || EVERYONE}
              onValueChange={(v) => setTeam(!v || v === EVERYONE ? "" : v)}
            />
          )}
        </section>

        <div className="publish__footer">
          {!editing ? (
            <label className="switch-label">
              <Switch checked={draft} onChange={(e) => setDraft(e.target.checked)} />
              <span>
                <strong>Brouillon</strong>
                <span className="muted small">Visible par vous seul jusqu'à sa publication.</span>
              </span>
            </label>
          ) : (
            <span />
          )}
          <p className="publish__disclaimer muted small">
            Pas de données confidentielles : vous êtes responsable de ce que vous partagez.
          </p>
          <div className="publish__buttons">
            <ActionButton variant="secondary" render={<Link to={cancelTo} />}>
              Annuler
            </ActionButton>
            <ActionButton type="submit" loading={submitting}>
              {editing ? "Enregistrer" : draft ? "Enregistrer le brouillon" : "Publier"}
            </ActionButton>
          </div>
        </div>
      </form>
    </div>
  );
}
