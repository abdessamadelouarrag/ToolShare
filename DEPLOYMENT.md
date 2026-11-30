# CI/CD du backend sur Render

Ce dossier est le depot GitHub `abdessamadelouarrag/ToolShare`. Son workflow
`.github/workflows/ci.yaml` s'execute sur les push et pull requests vers `main`.

## Verifications automatiques

La CI installe Node.js 24 et les dependances verrouillees, verifie la syntaxe
JavaScript et lance un MongoDB 7 temporaire configure en replica set. `npm test`
execute les tests de modeles et d'integration avec `TEST_MONGO_URI` defini : les
tests MongoDB ne sont donc pas ignores. Chaque suite utilise sa propre base
temporaire, sans acceder a la base de production.

La CI construit ensuite l'image avec `dockerfile`, la lance en mode production
et verifie `GET /health` sur le port 10000. Le test echoue si le serveur ou MongoDB n'est
pas disponible. Les conteneurs de test sont supprimes a la fin du job.

Les pull requests executent les checks. Apres un push ou une fusion sur `main`,
Render deploie automatiquement lorsque tous les checks du commit passent.
La CI ne lance pas le Compose de l'espace de travail frontend.

Render et GitHub Actions utilisent la version commitee et poussee sur GitHub.
Les modifications locales du code backend doivent aussi etre commitees et
poussees pour etre testees et deployees par ce pipeline.

## Configuration Render (une seule fois)

1. Connecter le compte GitHub a Render et autoriser le depot **ToolShare**.
   Creer un Blueprint depuis ce depot pour utiliser `render.yaml`. Il cree
   un **Web Service Docker**, branche `main`, Dockerfile `./dockerfile`,
   contexte `.`, health check `/health` et **Auto-Deploy: After CI Checks Pass**.
   Pour un service existant, appliquer ces memes parametres dans Render.
2. Renseigner `MONGO_URI` avec la connexion privee a MongoDB Atlas ou a un autre
   MongoDB accessible depuis Render. Le serveur doit etre un **replica set**
   car l'application utilise des transactions. Utiliser une base dediee a
   ToolShare et autoriser la connexion depuis le service Render dans les
   parametres reseau du fournisseur MongoDB. Ne pas utiliser `localhost` ni
   le hostname Docker local `mongo` pour une base externe.
3. `JWT_SECRET` est genere par le Blueprint. Pour un service cree manuellement,
   definir une longue valeur aleatoire privee dans Render. Ne jamais la placer
   dans GitHub, dans le code ni dans une variable frontend.
4. Renseigner `CORS_ORIGINS` avec l'origine HTTPS exacte du frontend, par exemple
   `https://votre-frontend.onrender.com`, sans `/api` ni slash final. Plusieurs
   origines sont separees par des virgules.
5. Dans le service frontend Render, definir `VITE_API_URL` avec l'URL publique
   de ce backend suivie de `/api`, par exemple
   `https://votre-backend.onrender.com/api`, puis reconstruire le frontend.
6. Verifier `https://votre-backend.onrender.com/health`. Une reponse 200 avec
   `database: connected` confirme la connexion MongoDB. L'endpoint
   `/api/installation/status` permet de verifier la premiere initialisation.

Aucun deploy hook ni token Render dans GitHub n'est necessaire. Render lit
directement les checks GitHub Actions. Les logs de test sont dans GitHub Actions,
les logs de build et de deploiement dans Render. Une CI reussie ne confirme pas
a elle seule la configuration de la base externe ni le deploiement Render.

Le Blueprint propose le plan gratuit pour les essais ; le choix du plan reste
modifiable dans Render. La base MongoDB est configuree separement.

References : [CI et auto-deploy](https://render.com/docs/deploys#integrating-with-ci),
[Docker sur Render](https://render.com/docs/docker),
[Blueprints](https://render.com/docs/blueprint-spec).
