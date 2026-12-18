import { ActionButton, EmptyState } from "./ui";
import type { Role } from "@sharetifact/shared";
import type { ReactNode } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router";
import { PageLoading } from "./components/PageLoading";
import { AppShell } from "./layout/AppShell";
import { AdminDomainsPage } from "./pages/AdminDomainsPage";
import { AdminTeamsPage } from "./pages/AdminTeamsPage";
import { AdminUsersPage } from "./pages/AdminUsersPage";
import { ArtifactPage } from "./pages/ArtifactPage";
import { GalleryPage } from "./pages/GalleryPage";
import { LoginPage } from "./pages/LoginPage";
import { PublishPage } from "./pages/PublishPage";
import { useSession } from "./session";

function RequireAuth({ children, roles }: { children: ReactNode; roles?: Role[] }) {
  const { user, loading } = useSession();
  const location = useLocation();
  if (loading) return <PageLoading />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (roles && !roles.includes(user.role)) {
    return (
      <EmptyState
        className="page-empty"
        title="Accès réservé"
        titleRender={<h1 />}
        action={
          <ActionButton variant="secondary" render={<Link to="/" />}>
            Retour à la galerie
          </ActionButton>
        }
      >
        Vous n'avez pas accès à cette page. Demandez à un administrateur si vous pensez que c'est une erreur.
      </EmptyState>
    );
  }
  return <>{children}</>;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="*"
        element={
          <AppShell>
            <Routes>
              <Route
                path="/"
                element={
                  <RequireAuth>
                    <GalleryPage />
                  </RequireAuth>
                }
              />
              {["/a/:id", "/a/:id/v/:version"].map((path) => (
                <Route
                  key={path}
                  path={path}
                  element={
                    <RequireAuth>
                      <ArtifactPage />
                    </RequireAuth>
                  }
                />
              ))}
              {["/publish", "/a/:id/edit"].map((path) => (
                <Route
                  key={path}
                  path={path}
                  element={
                    <RequireAuth roles={["publisher", "admin"]}>
                      <PublishPage />
                    </RequireAuth>
                  }
                />
              ))}
              <Route
                path="/admin/users"
                element={
                  <RequireAuth roles={["admin"]}>
                    <AdminUsersPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/admin/teams"
                element={
                  <RequireAuth roles={["admin"]}>
                    <AdminTeamsPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/admin/domains"
                element={
                  <RequireAuth roles={["admin"]}>
                    <AdminDomainsPage />
                  </RequireAuth>
                }
              />
              <Route
                path="*"
                element={
                  <EmptyState
                    className="page-empty"
                    title="Page introuvable"
                    titleRender={<h1 />}
                    action={
                      <ActionButton variant="secondary" render={<Link to="/" />}>
                        Retour à la galerie
                      </ActionButton>
                    }
                  >
                    Le lien est peut-être incomplet, ou la page a été déplacée.
                  </EmptyState>
                }
              />
            </Routes>
          </AppShell>
        }
      />
    </Routes>
  );
}
