# Sharetifact : consignes pour les agents de code

- Répondre en français.
- Respecter l'architecture décrite dans README.md : ports dans `modules/<x>/<x>.ts`, logique dans les services, SQL uniquement dans `adapters/`, assemblage uniquement dans `container.ts`.
- Toute nouvelle route : validation zod (schéma partagé dans packages/shared si le front l'utilise), test HTTP dans le style de `app.test.ts`.
- Modification du schéma : éditer `src/db/schema.ts` puis `npm run db:generate`, et committer la migration générée. Ne jamais modifier une migration déjà appliquée.
- Avant de rendre la main : `npm run typecheck && npm run lint && npm run format:check && npm test` (mêmes contrôles que la CI).
- Migrations compatibles avec la version en service : elles s'appliquent avant le déploiement du nouveau code.
