import { ActionButton, DataTable, InformationBanner, TextField, useToast } from "../ui";
import type { TeamDto } from "@sharetifact/shared";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../api";

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export function AdminTeamsPage() {
  const toast = useToast();
  const [teams, setTeams] = useState<TeamDto[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .teams()
      .then(setTeams)
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(load, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const team = await api.createTeam(name.trim());
      setName("");
      load();
      toast.show(`Team « ${team.name} » créée`, { status: "positive" });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(team: TeamDto) {
    setError(null);
    try {
      await api.deleteTeam(team.id);
      load();
      toast.show(`Team « ${team.name} » supprimée`, { status: "positive" });
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <p className="eyebrow">Administration</p>
        <h1>Teams</h1>
        <p className="page-head__subtitle">
          Un artefact lié à une team n'est visible que par ses membres (et par son auteur et les admins). Sans team, il
          est interne : seuls les Auteurs et les admins le voient, jamais les lecteurs. Les membres s'ajoutent depuis la
          page <Link to="/admin/users">Utilisateurs</Link>, ou automatiquement en liant un{" "}
          <Link to="/admin/domains">domaine</Link> à la team.
        </p>
      </header>

      {error && (
        <InformationBanner status="negative" role="alert">
          {error}
        </InformationBanner>
      )}

      <form className="panel team-form" onSubmit={(e) => void create(e)}>
        <TextField
          label="Nouvelle team"
          required
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex. : RH, Finance…"
        />
        <ActionButton type="submit" loading={busy} disabled={!name.trim()}>
          Créer la team
        </ActionButton>
      </form>

      <div className="panel">
        <DataTable
          caption="Teams"
          loading={!teams}
          rows={teams ?? []}
          rowKey={(t) => t.id}
          columns={[
            { key: "name", header: "Team", render: (t) => <strong>{t.name}</strong> },
            { key: "members", header: "Membres", render: (t) => plural(t.memberCount, "membre", "membres") },
            {
              key: "artifacts",
              header: "Artefacts",
              render: (t) => plural(t.artifactCount, "artefact", "artefacts"),
            },
            {
              key: "actions",
              header: "Actions",
              render: (t) => (
                <ActionButton
                  variant="tertiary"
                  disabled={t.artifactCount > 0}
                  title={
                    t.artifactCount > 0 ? "Passez d'abord ses artefacts à une autre team ou en interne" : undefined
                  }
                  onClick={() => void remove(t)}
                >
                  Supprimer
                </ActionButton>
              ),
            },
          ]}
        />
        {teams?.length === 0 && (
          <p className="muted">
            Aucune team pour l'instant : les artefacts sont internes, les lecteurs n'en voient aucun.
          </p>
        )}
      </div>
    </div>
  );
}
