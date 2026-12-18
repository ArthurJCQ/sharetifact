# Sharetifact : consignes pour les agents de code

- Répondre en français.
- Architecture (ci-dessous) : ports dans `modules/<x>/<x>.ts`, logique dans les services, SQL uniquement dans `adapters/`, assemblage uniquement dans `container.ts`.
- Toute nouvelle route : validation zod (schéma partagé dans packages/shared si le front l'utilise), test HTTP dans le style de `app.test.ts`.
- Modification du schéma : éditer `src/db/schema.ts` puis `npm run db:generate`, et committer la migration générée. Ne jamais modifier une migration déjà appliquée.
- Avant de rendre la main : `npm run typecheck && npm run lint && npm run format:check && npm test` (mêmes contrôles que la CI). Les tests SQL tournent si `TEST_DATABASE_URL` pointe vers un Postgres jetable.
- Migrations compatibles avec la version en service : elles s'appliquent avant le déploiement du nouveau code.

## Architecture

```
packages/shared      types et schémas zod partagés front/serveur
apps/web             SPA React + Vite ; composants maison dans src/ui (tokens --ui-*)
apps/server
  src/config         lecture et validation de l'environnement
  src/db             schéma Drizzle, migrations SQL, données de référence
  src/modules/<x>    un dossier par domaine (auth, artifacts, gallery, mcp, oauth, uploads…)
     <x>.ts          entités et ports (interfaces des dépôts)
     <x>.service.ts  logique métier, sans Express ni SQL
     <x>.routes.ts   adaptateur HTTP
     adapters/       implémentations Drizzle et en mémoire des ports
  src/infra          services externes (SMTP, stockage : S3, GCS ou disque)
  src/http           middlewares transverses (session, rôles, erreurs)
  src/container.ts   racine de composition : seul endroit qui assemble le concret
  src/app.ts         construit l'app Express à partir de ses dépendances
```

Les services ne dépendent que de ports ; les routes valident les entrées avec zod puis appellent un service ; les tests montent l'app complète avec les adaptateurs en mémoire.

Teams (`modules/teams`) : un artefact sans team est visible par tous ; lié à une team, seulement par ses membres, son auteur et les admins. Le filtre de visibilité est appliqué dans les dépôts `artifacts` et `gallery` ; le MCP accepte un paramètre `team` (slug ou nom). Une team liée à des artefacts ne peut pas être supprimée.
