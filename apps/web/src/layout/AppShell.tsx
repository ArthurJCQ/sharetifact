import { ActionButton, DropdownMenu, DropdownMenuItem, IconButton } from "../ui";
import type { ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { GlobeIcon, GridIcon, LogoutIcon, PlusIcon, TeamIcon, UserIcon, UsersIcon } from "../components/icons";
import { personName } from "../format";
import { useSession } from "../session";

export function Brand() {
  return (
    <Link to="/" className="brand" aria-label="Sharetifact, accueil">
      <span className="brand__mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="32" height="32">
          <rect x="2" y="2" width="12" height="12" rx="3" />
          <rect x="18" y="2" width="12" height="12" rx="6" opacity=".55" />
          <rect x="2" y="18" width="12" height="12" rx="6" opacity=".55" />
          <rect x="18" y="18" width="12" height="12" rx="3" />
        </svg>
      </span>
      <span className="brand__name">Sharetifact</span>
    </Link>
  );
}

/** Lien de la barre de navigation : `aria-current` suit le chemin et, pour « Mes artefacts », le filtre. */
function NavItem({
  to,
  current,
  icon,
  children,
}: {
  to: string;
  current: boolean;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <Link to={to} className="topnav__link" aria-current={current ? "page" : undefined}>
      {icon}
      <span>{children}</span>
    </Link>
  );
}

function Header() {
  const { user, logout } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const canPublish = user?.role === "publisher" || user?.role === "admin";
  const onGallery = location.pathname === "/";
  const mine = onGallery && new URLSearchParams(location.search).get("mine") === "1";

  return (
    <header className="topbar">
      <div className="topbar__inner">
        <Brand />
        {user && (
          <>
            <nav className="topnav" aria-label="Menu principal">
              <NavItem to="/" current={onGallery && !mine} icon={<GridIcon />}>
                Galerie
              </NavItem>
              {canPublish && (
                <NavItem to="/?mine=1" current={mine} icon={<UserIcon />}>
                  Mes artefacts
                </NavItem>
              )}
              {user.role === "admin" && (
                <>
                  <NavItem
                    to="/admin/users"
                    current={location.pathname.startsWith("/admin/users")}
                    icon={<UsersIcon />}
                  >
                    Utilisateurs
                  </NavItem>
                  <NavItem to="/admin/teams" current={location.pathname.startsWith("/admin/teams")} icon={<TeamIcon />}>
                    Teams
                  </NavItem>
                  <NavItem
                    to="/admin/domains"
                    current={location.pathname.startsWith("/admin/domains")}
                    icon={<GlobeIcon />}
                  >
                    Domaines
                  </NavItem>
                </>
              )}
            </nav>
            <div className="topbar__actions">
              {canPublish && location.pathname !== "/publish" && (
                <ActionButton className="topbar__publish" iconLeft={<PlusIcon />} render={<Link to="/publish" />}>
                  Publier
                </ActionButton>
              )}
              <DropdownMenu
                trigger={
                  <IconButton
                    icon={<span className="avatar">{initials(personName(user))}</span>}
                    aria-label="Mon compte"
                  />
                }
                header={
                  <span className="account">
                    <strong>{personName(user)}</strong>
                    <span>{user.email}</span>
                  </span>
                }
              >
                {canPublish && (
                  <DropdownMenuItem icon={<PlusIcon />} onClick={() => navigate("/publish")}>
                    Publier un artefact
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem icon={<LogoutIcon />} tone="brand" onClick={() => void logout()}>
                  Se déconnecter
                </DropdownMenuItem>
              </DropdownMenu>
            </div>
          </>
        )}
      </div>
    </header>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="shell">
      <a className="skip-link" href="#contenu">
        Aller au contenu
      </a>
      <Header />
      <main id="contenu" className="shell__main" tabIndex={-1}>
        {children}
      </main>
      <footer className="shell__footer">
        Sharetifact · la galerie d'artefacts de vos équipes. Ne partagez pas de données confidentielles.
      </footer>
    </div>
  );
}
