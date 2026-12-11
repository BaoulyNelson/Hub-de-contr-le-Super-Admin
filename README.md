# Hub de contrôle Super-Admin

Console de supervision SaaS multi-projets destinée au super-administrateur pour suivre en un point unique l'activité multi-tenant, les abonnements, les quotas et la santé de ses plateformes indépendantes (ClairLivre, Klasik ERP, Radyo Mab Yal FM, etc.).

## Architecture

- **Frontend** (`src/`) : React + TypeScript + Vite + Tailwind CSS v4 + Recharts + Lucide Icons. Aucun composant UI ne dépend directement d'une source réseau : tout passe par l'interface `HubDataProvider` (`MockProvider` ou `HttpProvider`).
- **Collecteur backend** (`server/`) : Express + Zod + Helmet + cookies signés `HttpOnly` + chiffrement `AES-256-GCM` des jetons + protection SSRF sur tous les appels sortants.
- **Persistance** (`server/repository/`) : Interface `HubRepository` implémentée par `JsonHubRepository` (écriture atomique sur disque). Remplaçable ultérieurement par SQLite/MySQL/Django sans modifier le reste du système.

## Lancement rapide en mode démonstration

Sans aucune variable d'environnement, l'application démarre en mode démonstration (`HUB_MODE=demo`) avec 5 projets réalistes et 90 jours d'historique déterministe :

```bash
npm install
npm run dev
```

Sur l'écran de connexion, cliquez sur **Ouvrir le mode démonstration (données fictives)** ou initialisez votre compte administrateur. Aucun serveur externe n'est contacté en mode démo.

## Passage en mode réel (`HUB_MODE=live`)

1. Générez une clé de chiffrement AES-256 (32 octets en hexadécimal) :
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
2. Générez le hash bcrypt du mot de passe super-administrateur :
   ```bash
   node -e "const b=require('bcryptjs'); console.log(b.hashSync('VOTRE_MOT_DE_PASSE_FORT', 12))"
   ```
3. Générez un secret de signature de session :
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
4. Renseignez votre fichier `.env` (voir `.env.example`) :
   ```env
   HUB_MODE=live
   HUB_ENCRYPTION_KEY=<clé hex 64 caractères>
   HUB_ADMIN_EMAIL=superadmin@votre-domaine.ht
   HUB_ADMIN_PASSWORD_HASH=<hash bcrypt>
   SESSION_SECRET=<secret hex 64 caractères>
   HUB_COOKIE_SAMESITE=Strict
   HUB_STRICT_FRAME_DENY=true
   ```
   En mode réel, le serveur refuse de démarrer si `HUB_ENCRYPTION_KEY` est absente ou invalide.

## Intégration avec les projets Django (PythonAnywhere)

Chaque projet source expose `GET /api/superadmin/telemetry/summary/` en HTTPS uniquement, en utilisant le fichier fourni `telemetry_summary.py` (et ses tests `test_telemetry_summary.py`) :

1. **Générer un jeton unique pour le projet** (sur votre poste) :
   ```bash
   python -c "import secrets,hashlib; t=secrets.token_urlsafe(48); print('JETON :', t); print('HASH :', hashlib.sha256(t.encode()).hexdigest())"
   ```
2. **Configurer le projet Django** :
   - Ajouter le hash SHA-256 dans le `.env` du projet source : `TELEMETRY_TOKEN_SHA256=<hash>`.
   - Renseigner `TELEMETRY_PROJECT` dans `settings.py` et monter `telemetry_summary` dans `urls.py`.
   - Ne pas exposer l'URL dans `CORS_ALLOWED_ORIGINS` (appels serveur à serveur uniquement).
   - Recharger l'application WSGI sur PythonAnywhere.
3. **Connecter le projet dans le Hub** :
   - Ouvrir **Projets connectés → Ajouter un projet**.
   - Saisir l'URL de base HTTPS, le chemin `/api/superadmin/telemetry/summary/`, et coller le jeton en clair (écriture seule).
   - Cliquer sur **Tester la connexion** pour vérifier la joignabilité, l'authentification, le schéma `1.x` et la latence, puis enregistrer.

## Rotation d'un jeton sans coupure

1. Générez un nouveau jeton et son hash SHA-256.
2. Côté projet Django, placez temporairement les deux hash séparés par une virgule :
   `TELEMETRY_TOKEN_SHA256=<ancien_hash>,<nouveau_hash>` puis rechargez l'application.
3. Dans le Hub (**Projets connectés → Pivoter jeton**), saisissez le nouveau jeton.
4. Vérifiez avec **Tester**, puis retirez `<ancien_hash>` du `.env` du projet Django.

## Commandes de vérification et production

```bash
npm run lint    # Vérification TypeScript (tsc --noEmit)
npm test        # Suite de tests automatisés
npm run build   # Build de production Vite
NODE_ENV=production npm start
```
