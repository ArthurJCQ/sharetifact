# Sharetifact: guidelines for coding agents

- Write in English: replies, code comments, commit messages and documentation.
- Architecture (below): ports in `modules/<x>/<x>.ts`, logic in the services, SQL only in `adapters/`, wiring only in `container.ts`.
- Every new route: zod validation (schema shared in packages/shared if the front end uses it), an HTTP test in the style of `app.test.ts`.
- Schema change: edit `src/db/schema.ts` then `npm run db:generate`, and commit the generated migration. Never modify a migration that has already been applied.
- Before handing back: `npm run typecheck && npm run lint && npm run format:check && npm test` (same checks as CI). SQL tests run if `TEST_DATABASE_URL` points to a throwaway Postgres.
- Migrations must stay compatible with the running version: they are applied before the new code is deployed.

## Architecture

```
packages/shared      types and zod schemas shared by front end and server
apps/web             React + Vite SPA; in-house components in src/ui (--ui-* tokens)
apps/server
  src/config         reading and validating the environment
  src/db             Drizzle schema, SQL migrations, reference data
  src/modules/<x>    one folder per domain (auth, artifacts, gallery, mcp, oauth, uploads…)
     <x>.ts          entities and ports (repository interfaces)
     <x>.service.ts  business logic, no Express or SQL
     <x>.routes.ts   HTTP adapter
     adapters/       Drizzle and in-memory implementations of the ports
  src/infra          external services (SMTP, storage: S3, GCS or disk)
  src/http           cross-cutting middlewares (session, roles, errors)
  src/container.ts   composition root: the only place that wires concrete implementations
  src/app.ts         builds the Express app from its dependencies
```

Services depend only on ports; routes validate input with zod then call a service; tests mount the full app with the in-memory adapters.

Teams (`modules/teams`): an artifact without a team is internal: visible only to publishers and admins, never to viewers; linked to a team, only to its members, its author and admins. The visibility filter is applied in the `artifacts` and `gallery` repositories; MCP accepts a `team` parameter (slug or name). A team linked to artifacts cannot be deleted.

Allowed domains (`modules/domains`): admins add and remove the email domains allowed to sign in (subdomains included); `ALLOWED_EMAIL_DOMAINS` fills the list once, on the first start where it is empty (a `seed_markers` row then stops it), and `ADMIN_EMAILS` can always sign in. A domain linked to a team adds its users to the team at their first sign-in (`lastLoginAt` still null, so a failure is retried), and its existing users when the link is made, in the same transaction; unlinking removes nobody.
