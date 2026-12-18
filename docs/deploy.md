# Déployer Sharetifact

Sharetifact tient dans une seule image Docker (API Express + front React servi en statique), qui a besoin de :

- **PostgreSQL** 15 ou plus ;
- **un bucket Google Cloud Storage** pour les contenus des artefacts (obligatoire en production ; en local, le disque suffit) ;
- **une clé API [Brevo](https://www.brevo.com/)** pour envoyer les liens de connexion (obligatoire en production) ;
- **une URL publique en HTTPS** : elle sert aux liens magiques, aux liens de partage et au connecteur MCP.

## Image

La CI publie l'image sur `ghcr.io/<propriétaire>/<dépôt>` à chaque push vert sur `main` (`:sha-<commit>` et `:latest`). Pour la construire à la main :

```bash
docker build -t sharetifact .
```

La même image sert au serveur (`node apps/server/dist/main.js`, commande par défaut, port 8080) et aux migrations (`node apps/server/dist/migrate.js`).

## Variables d'environnement

| Variable                    | Obligatoire | Rôle                                                                                          |
| --------------------------- | ----------- | --------------------------------------------------------------------------------------------- |
| `NODE_ENV`                  | oui         | `production`                                                                                  |
| `DATABASE_URL`              | oui         | `postgres://user:mot-de-passe@hôte:5432/sharetifact`                                          |
| `APP_BASE_URL`              | oui         | URL publique, sans `/` final (ex. `https://artefacts.example.com`)                            |
| `AUTH_SECRET`               | oui         | secret de signature, 32 caractères au moins (`openssl rand -base64 48`)                       |
| `BREVO_API_KEY`             | oui         | clé API Brevo                                                                                 |
| `MAIL_FROM_EMAIL`           | oui         | expéditeur des emails, sur un domaine validé dans Brevo                                       |
| `MAIL_FROM_NAME`            | non         | nom de l'expéditeur (`Sharetifact` par défaut)                                                |
| `STORAGE_BUCKET`            | oui         | nom du bucket GCS des contenus                                                                |
| `GCS_UNIVERSE_DOMAIN`       | non         | domaine d'univers Google Cloud, pour un cloud souverain ou dédié                              |
| `ALLOWED_EMAIL_DOMAINS`     | migration   | domaines autorisés à se connecter, ajoutés à chaque migration (ex. `example.com,example.org`) |
| `ADMIN_EMAILS`              | non         | emails promus admin à leur connexion                                                          |
| `OAUTH_EXTRA_REDIRECT_URIS` | non         | redirections OAuth de clients MCP en plus des assistants web courants et des boucles locales  |

L'accès au bucket passe par les identifiants Google par défaut (ADC) : compte de service attaché sur Google Cloud, ou `GOOGLE_APPLICATION_CREDENTIALS` ailleurs.

## Ordre de déploiement

1. Appliquer les migrations avec la nouvelle image : `node apps/server/dist/migrate.js` (avec `DATABASE_URL` et `ALLOWED_EMAIL_DOMAINS`). Elles restent compatibles avec la version en service.
2. Déployer le serveur avec la nouvelle image.
3. Vérifier `GET /health`.

## Exemple : Cloud Run

```bash
REGION=europe-west1
IMAGE=ghcr.io/<propriétaire>/<dépôt>:latest   # ou une copie dans Artifact Registry

# Job de migration
gcloud run jobs deploy sharetifact-migrate --image "$IMAGE" --region "$REGION" \
  --command node --args apps/server/dist/migrate.js \
  --set-secrets DATABASE_URL=sharetifact-database-url:latest \
  --set-env-vars ALLOWED_EMAIL_DOMAINS=example.com
gcloud run jobs execute sharetifact-migrate --region "$REGION" --wait

# Service
gcloud run deploy sharetifact --image "$IMAGE" --region "$REGION" --allow-unauthenticated \
  --set-env-vars NODE_ENV=production,APP_BASE_URL=https://artefacts.example.com,STORAGE_BUCKET=sharetifact-content,MAIL_FROM_EMAIL=no-reply@example.com \
  --set-secrets DATABASE_URL=sharetifact-database-url:latest,AUTH_SECRET=sharetifact-auth-secret:latest,BREVO_API_KEY=sharetifact-brevo-api-key:latest
```

Le compte de service du service et du job doit pouvoir lire et écrire dans le bucket (`roles/storage.objectAdmin` sur le bucket) et joindre la base.

## Connecteur MCP

Une fois en ligne, ajoutez un connecteur MCP distant dans votre assistant avec l'URL `https://<votre-domaine>/mcp`. Si votre client refuse l'enregistrement OAuth (« redirect_uri non autorisée »), ajoutez son URL de redirection à `OAUTH_EXTRA_REDIRECT_URIS`. La connexion passe par OAuth : seuls les comptes `publisher` et `admin` peuvent l'autoriser.
