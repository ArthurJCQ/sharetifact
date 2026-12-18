import type {
  AllowedDomainDto,
  ApiError,
  ArtifactDetailDto,
  ArtifactStatus,
  ArtifactVersionDto,
  ArtifactWriteResultDto,
  CategoryDto,
  GalleryFacetsDto,
  GalleryPageDto,
  MagicLinkRequest,
  PublishArtifactInput,
  Role,
  TeamDto,
  TeamRefDto,
  UpdateArtifactInput,
  UserDto,
} from "@sharetifact/shared";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Détails éventuels (par exemple les erreurs de compilation). */
    readonly details: unknown[] = [],
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: "same-origin",
    ...init,
    headers: { "content-type": "application/json", ...init.headers },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as (ApiError & { error: { details?: unknown[] } }) | null;
    throw new HttpError(
      res.status,
      body?.error.code ?? "http_error",
      body?.error.message ?? res.statusText,
      body?.error.details ?? [],
    );
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** A domain after a change, and how many existing users just joined its team. */
export interface DomainChange {
  domain: AllowedDomainDto;
  addedToTeam: number;
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export const api = {
  me: () => request<{ user: UserDto }>("/api/me").then((r) => r.user),
  requestMagicLink: (body: MagicLinkRequest) => request<{ ok: true }>("/api/auth/magic-link", json("POST", body)),
  logout: () => request<void>("/api/auth/logout", { method: "POST" }),
  categories: () => request<{ categories: CategoryDto[] }>("/api/categories").then((r) => r.categories),
  adminUsers: () => request<{ users: UserDto[] }>("/api/admin/users").then((r) => r.users),
  revokeMcpConnections: (id: string) =>
    request<{ revoked: number }>(`/api/admin/users/${id}/mcp-connections`, { method: "DELETE" }).then((r) => r.revoked),
  setRole: (id: string, role: Role) =>
    request<{ user: UserDto }>(`/api/admin/users/${id}/role`, json("PATCH", { role })).then((r) => r.user),
  setUserTeams: (id: string, teamIds: string[]) =>
    request<{ teams: TeamRefDto[] }>(`/api/admin/users/${id}/teams`, json("PUT", { teams: teamIds })).then(
      (r) => r.teams,
    ),

  // Teams
  teams: () => request<{ teams: TeamDto[] }>("/api/teams").then((r) => r.teams),
  createTeam: (name: string) =>
    request<{ team: TeamRefDto & { id: string } }>("/api/admin/teams", json("POST", { name })).then((r) => r.team),
  deleteTeam: (id: string) => request<void>(`/api/admin/teams/${id}`, { method: "DELETE" }),

  // Allowed domains
  domains: () => request<{ domains: AllowedDomainDto[] }>("/api/admin/domains").then((r) => r.domains),
  addDomain: (domain: string, teamId: string | null) =>
    request<DomainChange>("/api/admin/domains", json("POST", { domain, teamId })),
  setDomainTeam: (domain: string, teamId: string | null) =>
    request<DomainChange>(`/api/admin/domains/${encodeURIComponent(domain)}`, json("PATCH", { teamId })),
  deleteDomain: (domain: string) =>
    request<void>(`/api/admin/domains/${encodeURIComponent(domain)}`, { method: "DELETE" }),

  // Galerie
  gallery: (params: URLSearchParams) => request<GalleryPageDto>(`/api/artifacts?${params.toString()}`),
  facets: () => request<GalleryFacetsDto>("/api/gallery/facets"),

  // Artefacts (module artifacts)
  artifact: (id: string) =>
    request<{ artifact: ArtifactDetailDto }>(`/api/artifacts/${encodeURIComponent(id)}`).then((r) => r.artifact),
  versions: (id: string) =>
    request<{ versions: ArtifactVersionDto[] }>(`/api/artifacts/${encodeURIComponent(id)}/versions`).then(
      (r) => r.versions,
    ),
  publish: (input: PublishArtifactInput) => request<ArtifactWriteResultDto>("/api/artifacts", json("POST", input)),
  update: (id: string, input: UpdateArtifactInput) =>
    request<ArtifactWriteResultDto>(`/api/artifacts/${encodeURIComponent(id)}`, json("PATCH", input)),
  restore: (id: string, version: number) =>
    request<ArtifactWriteResultDto>(`/api/artifacts/${encodeURIComponent(id)}/versions/${version}/restore`, {
      method: "POST",
    }),
  setStatus: (id: string, status: ArtifactStatus) =>
    request<{ artifact: ArtifactDetailDto }>(
      `/api/artifacts/${encodeURIComponent(id)}/status`,
      json("POST", { status }),
    ),
  renderUrl: (id: string, version: number) => `/api/artifacts/${encodeURIComponent(id)}/versions/${version}/render`,
};
