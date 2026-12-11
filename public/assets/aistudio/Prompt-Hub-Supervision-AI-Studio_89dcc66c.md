Tu es un architecte logiciel senior et un développeur full-stack. Génère une application web complète, sobre et professionnelle, nommée « Hub de contrôle Super-Admin » : une console de supervision SaaS multi-projets destinée à un seul opérateur (le super-administrateur de la plateforme) qui gère plusieurs applications web multi-tenant indépendantes (ex. ClairLivre, Klasik ERP, Radyo Mab Yal FM, et d'autres projets futurs).

Langue de l'interface : français. Stack : React + TypeScript + Vite + Tailwind CSS + Lucide Icons + Recharts, avec un petit backend Node/Express (server.ts) qui joue le rôle de « collecteur ». Formats : nombres et montants en `fr-FR` via `Intl`, dates affichées dans le fuseau configurable (défaut America/Port-au-Prince). Mode clair et sombre. Responsive (mobile, tablette, desktop). Accessibilité complète (labels, aria-*, navigation clavier, contrastes).

Avant d'écrire du code, inspecte l'existant du projet s'il y en a un, et ne casse rien. À la fin, le build (`npm run build`) et `tsc --noEmit` doivent passer sans erreur.

====================================================================
1. RÔLE ET OBJECTIF
====================================================================
Le Hub permet au super-administrateur de voir, en un seul endroit, l'activité SaaS de tous ses projets sans ouvrir chaque console une par une.

« Trafic » ne signifie PAS visites web ni requêtes HTTP brutes. Il s'agit de l'activité opérationnelle et multi-tenant de chaque plateforme :
- Tenants (entreprises/établissements) : total, actifs, en essai, suspendus, gratuits, créés récemment.
- Abonnements et revenus : essais en cours, essais qui expirent bientôt, abonnements payants actifs, paiements en attente de validation, impayés, MRR estimé, montants encaissés.
- Utilisateurs et quotas : comptes actifs, adoption du 2FA, quotas consommés (sièges, apprenants, stockage…).
- Santé de l'instance : en ligne / dégradée / hors ligne, dernière synchronisation réussie, latence, erreurs critiques.

Le Hub ne montre JAMAIS de données métier détaillées d'un client (aucune écriture comptable, facture, transaction, nom ou e-mail d'utilisateur final). Uniquement des agrégats.

====================================================================
2. PRINCIPES D'ARCHITECTURE NON NÉGOCIABLES
====================================================================
a) Le navigateur ne reçoit et ne stocke JAMAIS les jetons des projets. Flux obligatoire :
   Navigateur (React)  →  Collecteur backend du Hub (Express)  →  Endpoint de télémétrie de chaque projet (HTTPS + jeton).
   Appeler directement les projets depuis le navigateur est interdit (fuite des jetons, CORS).
b) Couche « provider » interchangeable côté frontend : interface `HubDataProvider` avec deux implémentations, `MockProvider` (mode démo) et `HttpProvider` (appelle l'API interne du Hub). Aucun composant UI ne connaît la source des données.
c) Le collecteur est isolé derrière une API interne documentée (section 8) pour pouvoir être réécrit plus tard en Django sans toucher au frontend.
d) Persistance via une interface `HubRepository` (projets, instantanés, journal d'audit, paramètres). Implémentation de départ : SQLite (better-sqlite3) ou fichier JSON ; remplaçable par MySQL/Django sans changer le reste.
e) Le Hub lui-même est protégé : aucune page ni route API accessible sans session super-admin valide.

====================================================================
3. CONTRAT JSON DE L'ENDPOINT DE TÉLÉMÉTRIE (v1.0)
====================================================================
Chaque projet source expose : `GET /api/superadmin/telemetry/summary/` (HTTPS uniquement, en-tête `Authorization: Bearer <jeton du projet>`). Réponse 200 :

```json
{
  "schema_version": "1.0",
  "generated_at": "2026-12-10T19:54:00Z",
  "project": {
    "code": "clairlivre",
    "name": "ClairLivre",
    "type": "accounting_saas",
    "environment": "production",
    "app_version": "2026.12.1"
  },
  "capabilities": ["health", "tenants", "subscriptions", "users", "quotas"],
  "health": {
    "status": "ok",
    "database_ok": true,
    "db_latency_ms": 4,
    "critical_errors_24h": 0,
    "last_error_at": null
  },
  "tenants": {
    "total": 128, "active": 97, "trial": 21, "suspended": 6, "free": 4, "created_last_30d": 14
  },
  "subscriptions": {
    "paid_active": 76,
    "trials_running": 21,
    "trials_expiring_7d": 5,
    "pending_payments": 3,
    "overdue": 2,
    "mrr": [ { "currency": "USD", "amount_minor": 456000 } ],
    "collected_last_30d": [
      { "currency": "USD", "amount_minor": 512000 },
      { "currency": "HTG", "amount_minor": 18400000 }
    ]
  },
  "users": {
    "total": 412, "active_30d": 298, "mfa_enabled": 87, "mfa_adoption_pct": 21.1
  },
  "quotas": [
    { "key": "seats", "label": "Sièges utilisateurs", "used": 412, "limit": null }
  ],
  "alerts": [
    { "code": "payments_pending", "severity": "warning", "message": "3 paiements en attente de validation", "count": 3 }
  ],
  "custom_metrics": [
    { "key": "invoices_issued_30d", "label": "Factures émises (30 j)", "value": 1840, "unit": "count" }
  ]
}
```

Règles du contrat :
- `schema_version` : le Hub accepte toute version « 1.x » et signale « schéma incompatible » pour une autre version majeure.
- `generated_at` : ISO 8601 en UTC (suffixe Z).
- `project.type` : `accounting_saas` | `education_erp` | `radio_media` | `generic_saas` | `other`.
- `project.environment` : `production` | `staging` | `development`.
- `health.status` : `ok` | `degraded` | `down`.
- `alerts[].severity` : `info` | `warning` | `critical`.
- Montants : entiers en unité mineure (centimes) + code devise ISO 4217. Jamais de nombres à virgule pour l'argent. Plusieurs devises possibles (HTG, USD…).
- Les sections sont facultatives. Une section absente ou `null` signifie « non supportée par ce projet » (ex. un site radio sans abonnements). Le Hub affiche alors « Non applicable », jamais 0.
- `mfa_adoption_pct` : nombre entre 0 et 100 ou `null`.
- Valeurs inconnues ignorées (compatibilité ascendante). Aucun nom, e-mail, identifiant de tenant ou donnée financière détaillée dans la réponse.
- Le lien vers la console d'administration du projet n'est PAS dans le contrat : il est configuré dans le Hub.

Valide chaque réponse avec un schéma Zod strict sur les types attendus (tolérant aux champs en plus). En cas d'échec : statut `schema_error`, on conserve le dernier instantané valide, on affiche le détail technique dans le journal de synchronisation, et on ne plante jamais l'interface.

Statuts d'un projet dans le Hub : `online`, `degraded` (le projet répond mais `health.status=degraded`, latence élevée ou erreurs critiques), `offline` (injoignable, timeout ou erreur 5xx), `auth_error` (401/403), `schema_error`, `disabled` (désactivé par l'opérateur), `never_synced`.

====================================================================
4. RÈGLES DE CONSOLIDATION (KPIs globaux)
====================================================================
- Somme des tenants actifs, essais, abonnements payants, paiements en attente sur les projets activés et valides.
- Les projets sans la section concernée sont exclus de la somme et signalés (« 4 projets sur 5 »).
- Utilisateurs : afficher « comptes actifs cumulés (non dédupliqués) » : une même personne peut avoir un compte dans plusieurs projets, ne présente jamais ce total comme un nombre de personnes uniques.
- Revenus : ne JAMAIS additionner des devises différentes. Afficher un montant par devise. Optionnel : une conversion indicative avec des taux saisis dans les paramètres, clairement étiquetée « estimation ».
- Instantané ancien : si la dernière synchro réussie date de plus de 2 intervalles, afficher le badge « Données obsolètes » avec l'heure exacte, sans masquer les chiffres.
- Un projet en échec ne bloque jamais les autres : synchronisation avec `Promise.allSettled`, concurrence limitée (ex. 4).

====================================================================
5. ÉCRANS ET COMPOSANTS
====================================================================
A. Connexion super-admin (voir sécurité).

B. Tableau de bord consolidé
- Bandeau de KPIs en haut : organisations actives, essais en cours, abonnements payants, comptes actifs cumulés, alertes + paiements en attente, projets en ligne (ex. 3/5). MRR par devise sur une seconde ligne.
- Barre de filtres : recherche par nom, type de projet, statut, environnement, « seulement les projets avec alertes », période (24 h / 7 j / 30 j / 90 j), tri (nom, statut, alertes, dernière synchro).
- Bascule Cartes / Tableau.
- Carte projet : nom, badge type, badge environnement, pastille de statut (couleur + icône + texte, jamais la couleur seule), dernière synchro (relative + date exacte en infobulle), latence, 4 indicateurs clés, mini-courbe (sparkline) de l'évolution des tenants actifs, alertes ouvertes, boutons « Synchroniser », « Ouvrir la console » (nouvel onglet, `rel="noopener noreferrer"`, uniquement URL https), « Détails ».
- Bouton « Tout synchroniser » + indicateur de synchro automatique (intervalle configurable, défaut 5 min, minimum 1 min, backoff exponentiel après échecs).

C. Détail d'un projet (onglets)
- Vue d'ensemble : toutes les sections du contrat, avec « Non applicable » pour les sections absentes.
- Historique : graphiques Recharts sur la période (tenants actifs, essais/payants, MRR par devise, comptes actifs, latence).
- Santé : statut, latence, erreurs critiques, base de données.
- Journal de synchronisation : date, durée, résultat, code HTTP, message d'erreur technique sans secret.
- Configuration : voir D.

D. Gestion des projets connectés
- Liste + formulaire d'ajout/modification : nom, code, type, environnement, URL de base (https obligatoire), chemin de l'endpoint de télémétrie (défaut `/api/superadmin/telemetry/summary/`), URL de la console d'administration, jeton (champ en écriture seule), intervalle propre au projet, activé/désactivé.
- Actions : « Tester la connexion » (résultat détaillé : joignable, authentifié, schéma valide, latence, version), activer/désactiver, faire pivoter le jeton, supprimer (confirmation explicite en tapant le nom du projet).
- Le jeton n'est jamais réaffiché : on montre seulement « Jeton configuré » + les 4 derniers caractères masqués.

E. Centre d'alertes : alertes consolidées par gravité, projet concerné, ancienneté, lien vers le projet. Règles seuils configurables : projet hors ligne depuis N minutes, latence > X ms, paiements en attente > N, adoption 2FA < X %, essais expirant bientôt.

F. Paramètres : intervalle global, fuseau horaire, seuils d'alerte, taux de change indicatifs, rétention de l'historique (défaut 90 jours), bascule mode démo/réel.

G. Journal d'audit : connexions, ajout/modification/suppression de projet, rotation de jeton, tests de connexion, changements de paramètres (qui, quand, quoi, jamais de secret).

====================================================================
6. ÉTATS, ERREURS ET MODE DÉMO
====================================================================
- Chargement : squelettes (skeletons) pour les KPIs et les cartes ; boutons avec spinner et désactivés pendant l'action.
- Erreur par projet : carte avec message clair en français (« Projet injoignable », « Jeton refusé », « Réponse invalide »), bouton « Réessayer », dernier instantané conservé et marqué obsolète.
- Hub hors ligne (navigateur) : bannière « Vous êtes hors ligne », données en cache en lecture seule, actions de synchro désactivées.
- État vide : « Aucun projet connecté » avec bouton « Ajouter un projet » et bouton « Essayer le mode démo ».
- Mode démo / mock : bandeau permanent et visible « MODE DÉMONSTRATION — données fictives » pour ne jamais confondre démo et réel. Les données mock sont réalistes et déterministes (graine fixe) : 5 projets — ClairLivre (en ligne, USD + HTG), Klasik ERP (dégradé, latence élevée), Radyo Mab Yal FM (en ligne, sections tenants/abonnements non applicables), un projet hors ligne, un projet en erreur d'authentification — avec 90 jours d'historique. Le mode démo ne contacte aucun serveur externe.
- Le basculement démo/réel se fait par `HubDataProvider` et par une variable d'environnement `HUB_MODE=demo|live`.

====================================================================
7. SÉCURITÉ (obligatoire)
====================================================================
Authentification du Hub
- Un seul rôle : super-administrateur. Identifiants via variables d'environnement : `HUB_ADMIN_EMAIL`, `HUB_ADMIN_PASSWORD_HASH` (argon2 ou bcrypt, jamais de mot de passe en clair), option TOTP (2FA) activable.
- Session par cookie signé `HttpOnly`, `Secure`, `SameSite=Strict`, durée limitée avec expiration glissante ; AUCUN jeton ni session dans localStorage/sessionStorage.
- Limitation des tentatives de connexion (verrouillage temporaire), messages d'erreur génériques.
- Protection CSRF : `SameSite=Strict` + en-tête personnalisé obligatoire sur toutes les requêtes d'écriture + vérification de l'en-tête `Origin`.
- En-têtes de sécurité (CSP stricte, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY`) via helmet ou équivalent.

Gestion des jetons des projets
- Chiffrés au repos (AES-256-GCM) avec une clé `HUB_ENCRYPTION_KEY` lue dans l'environnement, jamais en dur, jamais commitée, sans valeur par défaut : le serveur refuse de démarrer si elle manque.
- Écriture seule : aucune route API ne renvoie un jeton, ni en liste, ni en détail, ni dans les logs, ni dans les erreurs, ni dans l'audit. Les réponses ne contiennent que `tokenConfigured` et `tokenLast4`.
- Un jeton distinct par projet, rotation possible.

Appels sortants du collecteur (protection SSRF)
- HTTPS uniquement ; refuser les URL avec identifiants intégrés ; résoudre le DNS puis refuser les adresses privées, loopback, link-local et métadonnées cloud (127.0.0.0/8, 10/8, 172.16/12, 192.168/16, 169.254/16, ::1, fc00::/7) ; ne pas suivre les redirections ; timeout court (8 s) ; taille de réponse limitée (1 Mo) ; type de contenu `application/json` obligatoire.
- Les chaînes reçues sont toujours affichées comme du texte (jamais injectées en HTML).

Isolation des données
- Le Hub ne stocke que les agrégats du contrat. Les champs inattendus sont supprimés avant enregistrement.
- Aucune donnée de tenant individuel n'est demandée, affichée ni conservée.

====================================================================
8. API INTERNE DU HUB (contrat frontend ↔ collecteur)
====================================================================
Toutes les routes exigent la session super-admin (sauf login). Réponses JSON ; erreurs au format `{ "error": { "code": string, "message": string } }` en français.
- `POST /api/hub/auth/login`, `POST /api/hub/auth/logout`, `GET /api/hub/auth/me`
- `GET /api/hub/overview?period=7d` : KPIs consolidés + liste des projets avec dernier instantané
- `GET /api/hub/projects`, `POST /api/hub/projects`, `PATCH /api/hub/projects/:id`, `DELETE /api/hub/projects/:id`
- `POST /api/hub/projects/:id/test`, `POST /api/hub/projects/:id/sync`, `POST /api/hub/sync-all`
- `POST /api/hub/projects/:id/rotate-token`
- `GET /api/hub/projects/:id/snapshots?period=30d`, `GET /api/hub/projects/:id/sync-log`
- `GET /api/hub/alerts`, `GET /api/hub/audit-log`
- `GET /api/hub/settings`, `PUT /api/hub/settings`

====================================================================
9. STRUCTURE MODULAIRE DU PROJET
====================================================================
```
src/
  domain/            types TypeScript + schémas Zod du contrat de télémétrie, règles d'agrégation pures
  providers/         HubDataProvider.ts (interface), MockProvider.ts, HttpProvider.ts, données démo
  features/
    dashboard/       KPIs, filtres, cartes et tableau de projets
    project-detail/  onglets, graphiques
    projects-admin/  formulaire, test de connexion, rotation du jeton
    alerts/
    settings/
    audit/
    auth/
  components/        composants UI partagés (StatusPill, KpiCard, Sparkline, EmptyState, ErrorState, Skeleton, OfflineBanner, ConfirmDialog)
  lib/               format (Intl), dates, apiClient (gestion centralisée des erreurs réseau, 401, timeout)
server/
  index.ts           Express, sécurité, routes /api/hub/*
  collector/         fetchTelemetry (SSRF guard, timeout, validation Zod), scheduler, alertes
  repository/        HubRepository.ts (interface) + implémentation SQLite
  crypto.ts          chiffrement AES-GCM des jetons
  auth.ts            session, hash, TOTP, anti brute-force
```
Aucune dépendance circulaire. L'UI dépend uniquement de `HubDataProvider`. Les règles d'agrégation sont des fonctions pures testées.

====================================================================
10. INTÉGRATION AVEC LES PROJETS DJANGO
====================================================================
Chaque projet Django (hébergé sur PythonAnywhere, en HTTPS) implémente l'endpoint du contrat section 3 :
- authentification par jeton dédié, comparé en temps constant, jeton stocké côté projet sous forme de hash SHA-256 uniquement ;
- GET uniquement, `Cache-Control: no-store`, limitation de débit, aucun CORS (appel serveur à serveur) ;
- le projet répond « 404 » si la télémétrie n'est pas activée.
Dans le README, documente la procédure : générer un jeton, enregistrer son hash côté projet, enregistrer le jeton dans le Hub, tester la connexion.

====================================================================
11. LIVRABLES ET CRITÈRES D'ACCEPTATION
====================================================================
- Application complète fonctionnant en mode démo dès le premier lancement, sans configuration externe.
- `.env.example` documenté (HUB_MODE, HUB_ADMIN_EMAIL, HUB_ADMIN_PASSWORD_HASH, HUB_ENCRYPTION_KEY, SESSION_SECRET, etc.) et README (installation, mode démo, passage en mode réel, déploiement, rotation des jetons).
- Tests automatisés : validation du contrat (cas valide, champs en plus, section absente, mauvaise version, types invalides), agrégation (multi-devises jamais additionnées, sections nulles exclues), garde SSRF (IP privées, redirections, HTTP simple), preuve qu'aucune réponse API ne contient de jeton.
- `npm run build` et `tsc --noEmit` sans erreur ; aucune utilisation de localStorage/sessionStorage.
- Rapport final : liste des fichiers créés (une ligne chacun), commandes exécutées avec sorties brutes, et statut RÉUSSI / ÉCHEC / PARTIEL / NON TESTÉ pour chaque exigence, avec ce qui reste à configurer manuellement.
