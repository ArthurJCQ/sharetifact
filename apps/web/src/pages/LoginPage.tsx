import { ActionButton, InformationBanner, TextField } from "../ui";
import { type FormEvent, useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { api, HttpError } from "../api";
import { Brand } from "../layout/AppShell";
import { useSession } from "../session";

export function LoginPage() {
  const { user } = useSession();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(
    params.get("error") === "invalid_link" ? "Ce lien est invalide ou a expiré. Demandez-en un nouveau." : null,
  );

  const next = params.get("next");
  const redirectTo = next && next.startsWith("/") && !next.startsWith("//") ? next : undefined;

  if (user) return <Navigate to={redirectTo ?? "/"} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setState("sending");
    setError(null);
    try {
      await api.requestMagicLink({ email, redirectTo });
      setState("sent");
    } catch (err) {
      setState("idle");
      setError(
        err instanceof HttpError && err.status === 429
          ? "Trop de demandes, réessayez dans quelques minutes."
          : "Adresse invalide.",
      );
    }
  }

  return (
    <div className="login">
      <section className="login__intro" aria-hidden="true">
        <div className="login__mosaic">
          {["Tableau de bord RH", "Simulateur", "Schéma d'architecture", "Note de cadrage", "Quiz", "Carte"].map(
            (label, i) => (
              <span key={label} className={`login__tile login__tile--${i}`}>
                {label}
              </span>
            ),
          )}
        </div>
      </section>
      <main className="login__panel">
        <Brand />
        <div className="login__card">
          <h1>Bienvenue sur Sharetifact</h1>
          <p className="login__lead">
            La galerie des artefacts créés par vos équipes : tableaux de bord, outils, schémas, documents.
          </p>
          {state === "sent" ? (
            <InformationBanner status="positive" title="Vérifiez votre boîte mail" role="status">
              Si <strong>{email}</strong> est une adresse autorisée, vous allez recevoir un lien de connexion, valable
              15 minutes.
            </InformationBanner>
          ) : (
            <form onSubmit={onSubmit} className="login__form">
              <TextField
                label="Adresse email professionnelle"
                type="email"
                required
                autoComplete="email"
                helpText="prenom.nom@votre-entreprise.fr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                error={error ?? undefined}
              />
              <ActionButton type="submit" fullWidth loading={state === "sending"}>
                Recevoir un lien de connexion
              </ActionButton>
              <p className="muted small">Pas de mot de passe : un lien de connexion vous est envoyé par email.</p>
            </form>
          )}
          {state === "sent" && (
            <ActionButton variant="link" onClick={() => setState("idle")}>
              Utiliser une autre adresse
            </ActionButton>
          )}
        </div>
      </main>
    </div>
  );
}
