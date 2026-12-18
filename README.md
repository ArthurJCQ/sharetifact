# Sharetifact

Galerie d'artefacts générés par IA (pages HTML, composants React, documents, schémas) à partager au sein d'une organisation, avec publication depuis n'importe quel assistant compatible MCP.

- Galerie filtrable (catégories, tags, type, recherche plein texte), lecteur plein écran et historique des versions.
- Publication depuis l'interface ou depuis votre assistant IA (connecteur MCP distant avec OAuth 2.1, ou local en stdio).
- Connexion sans mot de passe par lien magique, limitée aux domaines email que vous autorisez.
- Artefacts HTML, React (compilé à la publication), Markdown, SVG et Mermaid, rendus dans un bac à sable.

Le déploiement est décrit dans [docs/deploy.md](docs/deploy.md).

## Démarrer en local

```bash
cp .env.example .env            # renseignez ALLOWED_EMAIL_DOMAINS et ADMIN_EMAILS
docker compose up -d db          # Postgres 17 sur :5432
npm install
npm run db:migrate               # schéma + catégories + domaines autorisés
npm run db:seed-demo -w @sharetifact/server   # facultatif : 12 artefacts fictifs pour la galerie
npm run dev                      # API sur :8080, front sur :5173
```

Sans `BREVO_API_KEY`, le lien de connexion s'affiche dans les logs du serveur.
Ajoutez votre email dans `ADMIN_EMAILS` pour être admin dès la première connexion.

## Commandes

| Commande              | Effet                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `npm test`            | tests (Vitest). Les tests SQL tournent si `TEST_DATABASE_URL` pointe vers un Postgres jetable (la CI en fournit un) |
| `npm run typecheck`   | vérification TypeScript de tous les paquets                                                                         |
| `npm run build`       | build du front (Vite) puis du serveur (tsup)                                                                        |
| `npm run db:generate` | génère une migration SQL après modification de `schema.ts`                                                          |
| `npm run db:migrate`  | applique les migrations et les données de référence                                                                 |

## Architecture

```
packages/shared      types et schémas zod partagés front/serveur
apps/web             SPA React + Vite
apps/server
  src/config         lecture et validation de l'environnement
  src/db             schéma Drizzle, migrations SQL, données de référence
  src/modules/<x>    un dossier par domaine (auth, users, taxonomy, audit…)
     <x>.ts          entités et ports (interfaces des dépôts)
     <x>.service.ts  logique métier, sans Express ni SQL
     <x>.routes.ts   adaptateur HTTP
     adapters/       implémentations Drizzle et en mémoire des ports
  src/infra          services externes (Brevo, stockage des contenus : GCS ou disque)
  src/http           middlewares transverses (session, rôles, erreurs)
  src/container.ts   racine de composition : seul endroit qui assemble le concret
  src/app.ts         construit l'app Express à partir de ses dépendances
```

Règles : les services ne dépendent que de ports ; les routes valident les entrées avec zod puis appellent un service ;
les tests montent l'app complète avec les adaptateurs en mémoire.

## Publication et connecteur MCP

- **Versions immuables** : chaque publication ou mise à jour du contenu crée une version (`artifact_versions`) ; la source et le HTML compilé vont dans le bucket (`STORAGE_BUCKET`, ou `STORAGE_DIR` en local) sous une clé dérivée de leur sha256. Un contenu identique ne crée pas de version ; restaurer crée une nouvelle version.
- **Compilation** (`modules/artifacts/build`) : HTML servi tel quel, React compilé par esbuild avec une liste fixe de bibliothèques, Tailwind et des équivalents des composants shadcn/ui ; Markdown, SVG et Mermaid enveloppés dans une page. Un échec renvoie une 422 `build_failed` avec `details`, et rien n'est publié.
- **Rendu** : `GET /api/artifacts/:id/versions/:n/render` sert le HTML avec une CSP `sandbox` (origine opaque, pas d'accès aux cookies ni à l'API).
- **MCP** : `POST /mcp` (Streamable HTTP sans état), 8 outils (`publish_artifact`, `update_artifact`, `get_artifact`, `list_artifacts`, `list_versions`, `restore_version`, `set_status`, `list_taxonomy`).
- **Gros contenus** (jusqu'à 5 Mo) : `start_upload`, `append_chunk` (~50 Ko par morceau) et `finish_upload` (contrôle du nombre de morceaux et, si fourni, du SHA-256), ou `create_upload_url` pour un `curl -T` depuis un terminal (URL signée, 15 min, usage unique, `PUT /api/uploads/:id`). L'envoi scellé se publie avec `upload_id` dans `publish_artifact` ou `update_artifact`.
- **Compatibilité** : à la publication, une analyse signale ce qui ne marchera pas hors de l'assistant d'origine (API injectées comme `window.claude`, appels directs à une API de modèle, ressources externes bloquées).
- **OAuth 2.1** : Sharetifact est son propre serveur d'autorisation (`/.well-known/*`, `/authorize`, `/token`, `/register`, `/revoke`, via le SDK MCP). Le consentement (`/oauth/consent/:id`) réutilise la session magic link et n'est accordé qu'aux rôles `publisher` et `admin`. Jetons hachés, accès 1 h, rafraîchissement tournant. Les redirections des assistants web courants sont acceptées par défaut (`DEFAULT_REDIRECT_URIS` dans `oauth.service.ts`), plus les boucles locales ; ajoutez celles d'autres clients avec `OAUTH_EXTRA_REDIRECT_URIS`.

Tester le connecteur en local : `npx @modelcontextprotocol/inspector`, URL `http://localhost:5173/mcp`.

### Connecteur MCP local en stdio

Pour publier depuis un assistant de code ou de bureau sur une instance locale, sans OAuth : renseignez `MCP_STDIO_USER_EMAIL` dans `.env` (le compte est créé en `publisher` au premier lancement, `admin` s'il figure dans `ADMIN_EMAILS`), lancez la base (`docker compose up -d db`, `npm run db:migrate`), puis déclarez le serveur dans la configuration MCP de votre client (format `mcpServers` le plus courant) :

```json
{
  "mcpServers": {
    "sharetifact-local": {
      "command": "npm",
      "args": ["run", "-s", "--prefix", "/chemin/vers/sharetifact/apps/server", "mcp:stdio"]
    }
  }
}
```

Le `-s` est indispensable : stdout est réservé au protocole MCP (les logs partent sur stderr). Les liens renvoyés pointent vers `APP_BASE_URL` : lancez `npm run dev` pour les ouvrir, et pour `create_upload_url` (l'envoi `curl -T` passe par l'API HTTP). Le mode stdio refuse de démarrer avec `NODE_ENV=production`.

## CI et livraison

GitHub Actions : `ci.yml` (actionlint, gitleaks, typecheck, lint, format, tests, migrations à jour, build) sur chaque PR et sur `main` ; sur `main`, `delivery.yml` publie l'image Docker sur ghcr.io (`:sha-<commit>` et `:latest`). Le déploiement dépend de votre hébergeur : voir [docs/deploy.md](docs/deploy.md).

## Accès

- Connexion par lien magique, réservée aux domaines de la table `allowed_domains` (sous-domaines inclus). Ils sont ajoutés à chaque migration depuis `ALLOWED_EMAIL_DOMAINS` (séparés par des virgules) ; rien n'est retiré automatiquement.
- Rôles : `viewer` (par défaut), `publisher` (attribué par un admin, peut publier), `admin`.
- Teams : un admin les crée (page Teams) et y range les utilisateurs (page Utilisateurs). Un artefact sans team est visible par tout le monde ; lié à une team, il n'est visible que par ses membres, son auteur et les admins. La team se choisit à la publication (paramètre `team` du MCP, slug ou nom ; absent = tout le monde) et l'admin peut la changer sur la page de l'artefact. Une team encore liée à des artefacts ne peut pas être supprimée.
- Catégories par défaut : Produit, Tech, Analyses, Prototypes, Présentation (`apps/server/src/db/seed.ts`).

## Personnaliser

- Couleurs et typographie de l'interface : tokens `--ui-*` de `apps/web/src/ui/ui.css` ; thème des emails dans `apps/server/src/infra/mail/templates.ts`.
- Composants d'interface : `apps/web/src/ui/` (kit maison, sans dépendance).
- Les jetons (lien et session) ne sont stockés que sous forme d'empreinte HMAC.
