# Le Monde Des Saveurs

Gestion du magasin, de l'entrepôt, des commandes internes et pro, des réceptions fournisseurs et de la facturation.
Application Next.js 15 avec une base PostgreSQL. Aucune dépendance à Firebase.

## Démarrer en local

```bash
npm install
npm run dev
```

L'application s'ouvre sur http://localhost:9002. Sans variable `DATABASE_URL`, elle utilise **PGlite**, un PostgreSQL embarqué stocké dans `./data/pglite` : rien à installer.

Au premier démarrage, quatre comptes sont créés avec les identifiants historiques (`arul`, `magasin`, `depot`, `caucri`). Changez les mots de passe dans **Paramètres → Utilisateurs**, et créez un compte par personne.

## Héberger

Toute plateforme capable d'exécuter Node 20+ convient.

- **Docker (application + PostgreSQL)** : `docker compose up -d` puis http://localhost:3000.
- **Serveur Node** : `npm run build` puis `npm start`, avec `DATABASE_URL` vers un PostgreSQL (Neon, Supabase, Railway, OVH, serveur maison…).
- **Sans PostgreSQL** : sans `DATABASE_URL`, PGlite stocke la base dans `./data`. À réserver à un serveur unique avec disque persistant ; sauvegardez ce dossier.

Les migrations s'appliquent automatiquement au démarrage. Toutes les variables sont décrites dans `.env.example`.

## Importer les données Firestore

À faire une fois, application arrêtée :

```bash
FIREBASE_API_KEY=... FIREBASE_PROJECT_ID=... npm run import:firestore
```

L'import lit Firestore sans rien y modifier. Il conserve les identifiants, convertit les catégories en identifiants et transfère les photos. Les anciens documents de facturation reçoivent un numéro `ANC-…`. Il peut être relancé sans créer de doublons. L'option `-- --dry` affiche seulement les volumes.

## Notifications

- **Dans l'application** : toujours actives (cloche).
- **Push** : chaque utilisateur les active dans **Mon compte**. Il faut HTTPS en production. Les clés sont générées automatiquement.
- **E-mail** : renseignez `SMTP_URL` (ou `SMTP_HOST`…), puis activez l'envoi dans **Paramètres → Notifications**.

## Développement

| Commande | Rôle |
|---|---|
| `npm test` | Tests (calculs, codes-barres, stock, réceptions, livraisons, facturation) sur base en mémoire |
| `npm run typecheck` | Vérification TypeScript |
| `npm run lint` | ESLint |
| `npm run db:generate` | Nouvelle migration après modification de `src/server/db/schema.ts` |

La CI GitHub exécute typage, lint, tests et build à chaque push.

### Organisation

- `src/server/db` : schéma et connexion (PostgreSQL ou PGlite).
- `src/server/services` : règles métier. Tout changement de stock passe par `stock.ts` et laisse un mouvement dans le journal.
- `src/app/api` : routes HTTP, minces, qui appellent les services.
- `src/lib/pdf` : génération des PDF, chargée seulement au moment du téléchargement.
- `drizzle/` : migrations SQL.
