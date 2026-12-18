import { Checkbox, DataTable, Dropdown, InformationBanner, SearchField, useToast } from "../ui";
import { ROLES, type Role, type TeamDto, type UserDto } from "@sharetifact/shared";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../api";
import { personName } from "../format";
import { useSession } from "../session";

const ROLE_LABELS: Record<Role, string> = { viewer: "Lecteur", publisher: "Auteur", admin: "Admin" };

export function AdminUsersPage() {
  const { user: me } = useSession();
  const toast = useToast();
  const [users, setUsers] = useState<UserDto[] | null>(null);
  const [teams, setTeams] = useState<TeamDto[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .adminUsers()
      .then(setUsers)
      .catch((e: Error) => setError(e.message));
    api
      .teams()
      .then(setTeams)
      .catch((e: Error) => setError(e.message));
  }, []);

  async function toggleTeam(u: UserDto, team: TeamDto) {
    setError(null);
    const isMember = u.teams.some((t) => t.slug === team.slug);
    const ids = teams
      .filter((t) => (t.slug === team.slug ? !isMember : u.teams.some((m) => m.slug === t.slug)))
      .map((t) => t.id);
    try {
      const updated = await api.setUserTeams(u.id, ids);
      setUsers((list) => list?.map((x) => (x.id === u.id ? { ...x, teams: updated } : x)) ?? null);
      toast.show(`${personName(u)} ${isMember ? "retiré(e) de" : "ajouté(e) à"} la team ${team.name}`, {
        status: "positive",
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function changeRole(u: UserDto, role: Role) {
    setError(null);
    try {
      const updated = await api.setRole(u.id, role);
      setUsers((list) => list?.map((x) => (x.id === u.id ? updated : x)) ?? null);
      toast.show(`${personName(u)} est maintenant ${ROLE_LABELS[role].toLowerCase()}`, { status: "positive" });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const q = query.trim().toLowerCase();
  const rows = (users ?? []).filter((u) => !q || u.email.toLowerCase().includes(q));
  const counts = ROLES.map((r) => ({ role: r, count: (users ?? []).filter((u) => u.role === r).length }));

  return (
    <div className="page">
      <header className="page-head">
        <p className="eyebrow">Administration</p>
        <h1>Utilisateurs</h1>
        <p className="page-head__subtitle">
          Les comptes sont créés à la première connexion. Passez les personnes qui publient en « Auteur » pour qu'ils
          puissent publier.
        </p>
      </header>

      <ul className="stats" aria-label="Répartition des rôles">
        {counts.map(({ role, count }) => (
          <li key={role} className="stats__item">
            <span className="stats__value">{users ? count : "–"}</span>
            <span className="stats__label">{ROLE_LABELS[role]}</span>
          </li>
        ))}
      </ul>

      {error && (
        <InformationBanner status="negative" role="alert">
          {error}
        </InformationBanner>
      )}

      <div className="panel">
        <search className="admin__search">
          <SearchField
            aria-label="Rechercher un utilisateur"
            clearLabel="Effacer la recherche"
            placeholder="Rechercher par email…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </search>
        <DataTable
          caption="Utilisateurs, rôles et teams"
          loading={!users}
          rows={rows}
          rowKey={(u) => u.id}
          columns={[
            {
              key: "name",
              header: "Utilisateur",
              render: (u) => (
                <span className="user-cell">
                  <strong>{personName(u)}</strong>
                  <span className="muted small">{u.email}</span>
                </span>
              ),
            },
            {
              key: "role",
              header: "Rôle",
              render: (u) => (
                <Dropdown
                  label={`Rôle de ${personName(u)}`}
                  hideLabel
                  className="role-select"
                  options={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                  value={u.role}
                  disabled={u.id === me?.id}
                  helpText={u.id === me?.id ? "C'est vous" : undefined}
                  onValueChange={(v) => v && v !== u.role && void changeRole(u, v as Role)}
                />
              ),
            },
            {
              key: "teams",
              header: "Teams",
              render: (u) =>
                teams.length === 0 ? (
                  <span className="muted small">
                    Aucune team (<Link to="/admin/teams">en créer</Link>)
                  </span>
                ) : (
                  <span className="team-checks">
                    {teams.map((t) => (
                      <Checkbox
                        key={t.id}
                        checked={u.teams.some((m) => m.slug === t.slug)}
                        onChange={() => void toggleTeam(u, t)}
                      >
                        {t.name}
                      </Checkbox>
                    ))}
                  </span>
                ),
            },
          ]}
        />
      </div>
    </div>
  );
}
