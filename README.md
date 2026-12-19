# Sharetifact

A private gallery for sharing, within an organization, the artifacts produced by AI assistants: HTML pages, React components, Markdown documents, SVG or Mermaid diagrams.

- Publish from the web interface, or straight from your assistant (Claude, ChatGPT, or any MCP client) through the built-in MCP connector.
- Each artifact has a stable share link, a version history, a category and tags; the gallery can be filtered and searched.
- Sign-in is passwordless, by a magic link sent by email, and only allowed email domains get in.
- Viewers only see the artifacts of their teams (for instance, one team per client); an artifact without a team is internal, visible to publishers and admins only.

## How it works

A single Node application (API + interface) with a PostgreSQL database. On publish, the content is compiled into a standalone HTML page (React compiled, Markdown and diagrams laid out), versioned, then displayed in an isolated sandbox. Roles: **viewer** by default, **publisher** to publish (granted by an admin), **admin**.

## Deploy

You need a server with Docker, a domain name with HTTPS and an SMTP account to send sign-in emails (Brevo, Mailgun, Amazon SES, Postmark, your internal server…).

```bash
curl -O https://raw.githubusercontent.com/ArthurJCQ/sharetifact/main/docker-compose.prod.yml
curl -o .env https://raw.githubusercontent.com/ArthurJCQ/sharetifact/main/.env.example
# edit .env (see below), then:
docker compose -f docker-compose.prod.yml up -d
```

The application listens on port 8080, published on `127.0.0.1` only: put an HTTPS reverse proxy in front of it on the same machine (Caddy, Traefik, nginx). If your proxy runs in another Docker network, attach it to this compose network instead of opening the port. Migrations run on every start. The image is published to `ghcr.io/arthurjcq/sharetifact`; CI updates it on every push to `main`.

### Configuration (`.env`)

| Variable                                                                 | Purpose                                                                                             |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `APP_BASE_URL`                                                           | public URL, e.g. `https://artifacts.example.com`                                                    |
| `AUTH_SECRET`                                                            | secret of 32 characters or more: `openssl rand -base64 48`                                          |
| `POSTGRES_PASSWORD`                                                      | password of the database created by the compose file                                                |
| `ALLOWED_EMAIL_DOMAINS`                                                  | optional: first domains allowed to sign in, e.g. `example.com`; then managed in Admin → Domains     |
| `ADMIN_EMAILS`                                                           | your email: admin from your first sign-in, and always allowed to sign in                            |
| `SMTP_URL`                                                               | `smtp://user:password@host:587` (or `smtps://…:465`), from your provider                            |
| `MAIL_FROM_EMAIL`                                                        | sender, on a domain verified with that provider                                                     |
| `S3_BUCKET`, `S3_ENDPOINT`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | optional: store content in an S3 or compatible bucket (R2, Scaleway, OVH, MinIO) instead of on disk |
| `GCS_BUCKET`                                                             | optional: store content in Google Cloud Storage                                                     |

Without a bucket, content is written to the compose `content` volume: back it up along with the database.

### Connect your assistant

Add a remote MCP connector with the URL `https://<your-domain>/mcp`. The connection goes through OAuth; only publishers and admins can authorize it. Claude and ChatGPT redirects are accepted out of the box; for another client, add its redirect URL to `OAUTH_EXTRA_REDIRECT_URIS`.

## Develop

```bash
cp .env.example .env
docker compose up -d db
npm install
npm run db:migrate
npm run db:seed-demo -w @sharetifact/server   # optional: demo artifacts
npm run dev                                   # interface on http://localhost:5173
```

Without `SMTP_URL`, the sign-in link is printed in the server logs. Coding guidelines and architecture are in [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE)
