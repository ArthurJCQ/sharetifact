import { ActionButton, DataTable, Dropdown, InformationBanner, TextField, useToast } from "../ui";
import type { AllowedDomainDto, TeamDto } from "@sharetifact/shared";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { api, type DomainChange } from "../api";

const NO_TEAM = "";
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export function AdminDomainsPage() {
  const toast = useToast();
  const [domains, setDomains] = useState<AllowedDomainDto[] | null>(null);
  const [teams, setTeams] = useState<TeamDto[]>([]);
  const [domain, setDomain] = useState("");
  const [teamId, setTeamId] = useState(NO_TEAM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .domains()
      .then(setDomains)
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
    api
      .teams()
      .then(setTeams)
      .catch((e: Error) => setError(e.message));
  }, [load]);

  const teamOptions = [{ value: NO_TEAM, label: "Aucune team" }, ...teams.map((t) => ({ value: t.id, label: t.name }))];

  function confirm({ domain: d, addedToTeam }: DomainChange, done: string) {
    const added =
      addedToTeam > 0
        ? ` ; ${plural(addedToTeam, "utilisateur ajouté", "utilisateurs ajoutés")} à la team ${d.team?.name}`
        : "";
    toast.show(`${done}${added}`, { status: "positive" });
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const change = await api.addDomain(domain.trim(), teamId || null);
      setDomain("");
      setTeamId(NO_TEAM);
      load();
      confirm(change, `Domaine « ${change.domain.domain} » autorisé`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function link(d: AllowedDomainDto, id: string) {
    setError(null);
    try {
      const change = await api.setDomainTeam(d.domain, id || null);
      setDomains((list) => list?.map((x) => (x.domain === d.domain ? change.domain : x)) ?? null);
      confirm(
        change,
        change.domain.team
          ? `« ${d.domain} » lié à la team ${change.domain.team.name}`
          : `« ${d.domain} » n'est plus lié à une team`,
      );
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove(d: AllowedDomainDto) {
    setError(null);
    try {
      await api.deleteDomain(d.domain);
      load();
      toast.show(`Domaine « ${d.domain} » retiré`, { status: "positive" });
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <p className="eyebrow">Administration</p>
        <h1>Domaines autorisés</h1>
        <p className="page-head__subtitle">
          Seules les adresses de ces domaines (sous-domaines inclus) peuvent se connecter. Un domaine lié à une team y
          ajoute ses utilisateurs : les nouveaux à leur première connexion, ceux qui existent déjà au moment du lien.
          Les retraits se font depuis la page <Link to="/admin/users">Utilisateurs</Link>.
        </p>
      </header>

      {error && (
        <InformationBanner status="negative" role="alert">
          {error}
        </InformationBanner>
      )}

      <form className="panel team-form" onSubmit={(e) => void add(e)}>
        <TextField
          label="Nouveau domaine"
          required
          maxLength={253}
          value={domain}
          onChange={(e) => setDomain(e.target.value)}
          placeholder="Ex. : example.com"
        />
        <Dropdown label="Team" options={teamOptions} value={teamId} onValueChange={(v) => setTeamId(v ?? NO_TEAM)} />
        <ActionButton type="submit" loading={busy} disabled={!domain.trim()}>
          Autoriser le domaine
        </ActionButton>
      </form>

      <div className="panel">
        <DataTable
          caption="Domaines autorisés"
          loading={!domains}
          rows={domains ?? []}
          rowKey={(d) => d.domain}
          columns={[
            { key: "domain", header: "Domaine", render: (d) => <strong>{d.domain}</strong> },
            {
              key: "users",
              header: "Utilisateurs",
              render: (d) => plural(d.userCount, "utilisateur", "utilisateurs"),
            },
            {
              key: "team",
              header: "Team",
              render: (d) => (
                <Dropdown
                  label={`Team du domaine ${d.domain}`}
                  hideLabel
                  className="role-select"
                  options={teamOptions}
                  value={d.team?.id ?? NO_TEAM}
                  onValueChange={(v) => (v ?? NO_TEAM) !== (d.team?.id ?? NO_TEAM) && void link(d, v ?? NO_TEAM)}
                />
              ),
            },
            {
              key: "actions",
              header: "Actions",
              render: (d) => (
                <ActionButton variant="tertiary" onClick={() => void remove(d)}>
                  Retirer
                </ActionButton>
              ),
            },
          ]}
        />
        {domains?.length === 0 && (
          <p className="muted">Aucun domaine : seules les adresses de ADMIN_EMAILS peuvent se connecter.</p>
        )}
        {teams.length === 0 && (
          <p className="muted small">
            Aucune team pour l'instant (<Link to="/admin/teams">en créer</Link>).
          </p>
        )}
      </div>
    </div>
  );
}
