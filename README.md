# Sharetifact

Une galerie privée pour partager, dans une organisation, les artefacts produits par les assistants IA : pages HTML, composants React, documents Markdown, schémas SVG ou Mermaid.

- On publie depuis l'interface, ou directement depuis son assistant (Claude, ChatGPT, ou tout client MCP) grâce au connecteur MCP intégré.
- Chaque artefact a un lien de partage stable, un historique de versions, une catégorie et des tags ; la galerie se filtre et se cherche.
- On se connecte sans mot de passe, par lien magique envoyé par email, et seuls les domaines email autorisés entrent.
- Un artefact peut être réservé à une team ; sans team, il est visible par tous les connectés.

## Comment ça marche

Une seule application Node (API + interface) avec une base PostgreSQL. À la publication, le contenu est compilé en page HTML autonome (React compilé, Markdown et diagrammes mis en page), versionné, puis affiché dans un bac à sable isolé. Les rôles : **lecteur** par défaut, **auteur** pour publier (attribué par un admin), **admin**.

## Déployer

Il vous faut un serveur avec Docker, un nom de domaine en HTTPS et un compte SMTP pour envoyer les emails de connexion (Brevo, Mailgun, Amazon SES, Postmark, votre serveur interne…).

```bash
curl -O https://raw.githubusercontent.com/ArthurJCQ/sharetifact/main/docker-compose.prod.yml
curl -o .env https://raw.githubusercontent.com/ArthurJCQ/sharetifact/main/.env.example
# éditez .env (voir ci-dessous), puis :
docker compose -f docker-compose.prod.yml up -d
```

L'application écoute sur le port 8080 : mettez devant un reverse proxy HTTPS (Caddy, Traefik, nginx). Les migrations s'appliquent à chaque démarrage. L'image est publiée sur `ghcr.io/arthurjcq/sharetifact` ; la CI la met à jour à chaque push sur `main`.

### Configuration (`.env`)

| Variable                                                                 | Rôle                                                                                               |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `APP_BASE_URL`                                                           | URL publique, ex. `https://artefacts.example.com`                                                  |
| `AUTH_SECRET`                                                            | secret de 32 caractères ou plus : `openssl rand -base64 48`                                        |
| `POSTGRES_PASSWORD`                                                      | mot de passe de la base créée par le compose                                                       |
| `ALLOWED_EMAIL_DOMAINS`                                                  | domaines autorisés à se connecter, ex. `example.com,example.org`                                   |
| `ADMIN_EMAILS`                                                           | votre email, pour être admin dès la première connexion                                             |
| `SMTP_URL`                                                               | `smtp://utilisateur:mot-de-passe@hôte:587` (ou `smtps://…:465`), fourni par votre service          |
| `MAIL_FROM_EMAIL`                                                        | expéditeur, sur un domaine validé chez ce service                                                  |
| `S3_BUCKET`, `S3_ENDPOINT`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | facultatif : contenus dans un bucket S3 ou compatible (R2, Scaleway, OVH, MinIO) au lieu du disque |
| `GCS_BUCKET`                                                             | facultatif : contenus dans Google Cloud Storage                                                    |

Sans bucket, les contenus sont écrits dans le volume `content` du compose : sauvegardez-le avec la base.

### Connecter votre assistant

Ajoutez un connecteur MCP distant avec l'URL `https://<votre-domaine>/mcp`. La connexion passe par OAuth ; seuls les auteurs et les admins peuvent l'autoriser. Les redirections de Claude et ChatGPT sont acceptées d'office ; pour un autre client, ajoutez son URL de redirection dans `OAUTH_EXTRA_REDIRECT_URIS`.

## Développer

```bash
cp .env.example .env
docker compose up -d db
npm install
npm run db:migrate
npm run db:seed-demo -w @sharetifact/server   # facultatif : artefacts de démonstration
npm run dev                                   # interface sur http://localhost:5173
```

Sans `SMTP_URL`, le lien de connexion s'affiche dans les logs du serveur. Les consignes de code et l'architecture sont dans [AGENTS.md](AGENTS.md).
