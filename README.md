# ToolShare — API pour le frontend React

API Express/Mongoose du Sprint 2, completee pour les parcours Client, Manager et Administrateur du Sprint 3. Le code de cette application est un backend ; le frontend React se connecte aux endpoints ci-dessous.

## Installation

Prerequis : Node.js 24, npm et MongoDB en **replica set** (transactions obligatoires). Docker Compose configure automatiquement un replica set MongoDB a un membre.

```powershell
npm ci
Copy-Item .env.example .env
```

Renseigner `.env` :

- `PORT=3000`
- `MONGO_URI=mongodb://127.0.0.1:27017/toolshare?replicaSet=rs0&directConnection=true`
- `JWT_SECRET` : une valeur aleatoire privee, obligatoire.
- `CORS_ORIGINS=http://localhost:5173,http://localhost:3001` : origines exactes du frontend, separees par des virgules, sans slash final.

```powershell
# Avec MongoDB local deja configure en replica set
npm run dev

# Ou API + MongoDB dans Docker, depuis le depot backend
docker compose up --build -d --wait
```

L'API est disponible sur `http://localhost:3000`. `GET /health` renvoie 200 lorsque MongoDB est connecte, sinon 503. Le serveur initialise les index de tous les modeles avant d'accepter des requetes. Le Compose de ce depot lance le backend et son propre MongoDB sans dependre du depot frontend. L'image backend lance `npm start` avec uniquement les dependances de production.

Dans l'espace de travail `ToolShare-FrontEnd` qui contient ce dossier `Backend/`, le Compose du dossier parent lance la plateforme complete (frontend, backend, MongoDB), avec le frontend sur `http://localhost:5173`. Les deux Compose utilisent des projets et volumes distincts : lancer celui qui correspond a l'environnement souhaite.

Au premier lancement, appeler `POST /api/installation` avec `nom`, `prenom`, `email`, `motDePasse` pour creer le premier administrateur. `GET /api/installation/status` indique si cette initialisation est deja effectuee. Un nouvel appel apres installation renvoie 409.

Pour consulter les donnees du Compose backend dans MongoDB Compass, utiliser `mongodb://127.0.0.1:27018/toolshare?replicaSet=rs0&directConnection=true`. La connexion locale sur 27017 correspond a un autre serveur MongoDB. Les utilisateurs sont dans la collection `utilisateurs`. Les ports sont configurables avec `BACKEND_PORT` et `MONGO_PORT`.

## Session et roles

`POST /api/auth/login` attend `{ "email": "...", "motDePasse": "..." }` et retourne `{ token, user, message }`. Toutes les routes metier necessitent `Authorization: Bearer <token>`.

| Role API | Espace frontend | Acces |
| --- | --- | --- |
| `UTILISATEUR` | Client | Catalogue actif de tous les magasins et ses propres reservations |
| `GESTIONNAIRE` | Manager | Magasin affecte, son materiel et ses reservations ; creation de comptes clients |
| `ADMIN` | Administrateur | Supervision globale, magasins, materiel, utilisateurs et affectation des managers |

Il n'existe pas d'inscription publique. `POST /api/auth/register` et `POST /api/utilisateurs` creent un compte autorise, avec le meme contrat : `nom`, `prenom`, `email`, `motDePasse`, `role` (par defaut `UTILISATEUR`), et `magasinId` obligatoire pour `GESTIONNAIRE`. Un administrateur peut creer des managers et des clients ; un manager peut creer des clients. Le role `ADMIN` est cree uniquement par l'installation initiale.

Le JWT expire apres une heure. `POST /api/auth/logout`, un changement de mot de passe et une nouvelle affectation du manager invalident les anciens tokens. Le frontend efface sa session sur 401 ; sur 403 il affiche un acces refuse. Les mots de passe haches et versions de session sont exclus du JSON.

## Contrat des routes

Toutes les URL du tableau commencent par `/api`. Les lectures de listes renvoient `{ data: [...], pagination: { page, limit, total, totalPages } }`. Les details et modifications des nouvelles routes renvoient `{ data: {...} }`. Les routes historiques auth/profil conservent leur enveloppe `{ user: {...} }`.

| Methode et route | Utilisation | Roles |
| --- | --- | --- |
| `GET /profile/infos` | Session et profil courant | Tous |
| `PATCH /profile` | Modifier `nom`, `prenom`, `email` | Tous |
| `PATCH /profile/password` | `motDePasseActuel`, `nouveauMotDePasse` | Tous |
| `GET /magasins` | Liste, `q`, `page`, `limit` | Tous, scope manager applique |
| `GET /magasins/:id` | Detail | Tous, scope manager applique |
| `POST /magasins` | `nom`, `site`, `adresse`, option `actif` | Admin |
| `PATCH /magasins/:id` | Modifier ces memes champs | Admin |
| `GET /materiels` | Catalogue, `q`, `categorie`, `magasinId`, `disponible=true/false`, `page`, `limit` | Tous, scope manager applique |
| `GET /materiels/:id` | Detail avec magasin | Tous, scope manager applique |
| `GET /materiels/:id/disponibilite` | Parametres `dateDebut`, `dureeHeures` ; retourne `data.disponible` | Tous, scope manager applique |
| `POST /materiels` | `reference`, `nom`, `categorie`, `magasinId` ; options `description`, `actif`, `disponible` | Admin / manager du magasin |
| `PATCH /materiels/:id` | Modifier les memes champs sauf `magasinId` | Admin / manager du magasin |
| `GET /reservations` | `statut`, `magasinId`, `materielId`, `utilisateurId`, `q`, `page`, `limit` | Client : les siennes ; manager : son magasin ; admin : toutes |
| `GET /reservations/:id` | Detail, actions possibles et historique `mouvements` | Meme scope |
| `POST /reservations` | `materielId`, `magasinId`, `dateDebut`, `dureeHeures` | Client |
| `PATCH /reservations/:id/annuler` | Sans corps, avant le debut d'une reservation confirmee | Proprietaire / personnel autorise |
| `PATCH /reservations/:id/remise` | Sans corps, remise du materiel | Admin / manager du magasin |
| `PATCH /reservations/:id/retour` | `etatRetour` et option `commentaireRetour` | Admin / manager du magasin |
| `GET /utilisateurs` | `q`, `role`, `magasinId`, `page`, `limit` | Admin |
| `GET /utilisateurs/:id` | Detail utilisateur | Admin |
| `POST /utilisateurs` | Creation de compte, contrat de `/auth/register` | Admin / manager |
| `PATCH /utilisateurs/:id/magasin` | Affecter un manager existant : `{ "magasinId": "..." }` | Admin |
| `GET /dashboard` | Compteurs magasins, materiels, reservations par statut, emprunts et retours en retard ; utilisateurs pour admin | Admin / manager, scope applique |

`page` commence a 1 ; `limit` vaut 20 par defaut, maximum 100. `q` recherche du texte litteral : magasins (nom/site/adresse), materiel (nom/reference/categorie/description), utilisateurs (nom/prenom/email), reservations (nom du materiel ou identifiant de reservation). Les listes sont triees de la plus recente a la plus ancienne.

Les clients consultent uniquement les magasins et materiels actifs. L'administrateur voit aussi les elements desactives. Les reservations restent consultables pour conserver l'historique. Un acces a une reservation hors scope renvoie 404. Une demande explicite d'un autre magasin par un manager renvoie 403.

## Reservation depuis React

Convertir la valeur de `datetime-local` en ISO avec fuseau et envoyer la duree comme **nombre d'heures**, strictement positif. Les durees fractionnaires sont acceptees. L'utilisateur proprietaire et le statut sont imposes par le serveur.

```js
const body = {
  materielId,
  magasinId,
  dateDebut: new Date(dateLocale).toISOString(),
  dureeHeures: Number(duree),
};
// api = instance Axios dont baseURL vaut http://localhost:3000/api
// et qui transmet Authorization: Bearer <token>.
const { data: response } = await api.post('/reservations', body);
const reservation = response.data;
// Afficher le succes uniquement apres cette reponse HTTP 201.
```

Le controle de disponibilite sert au formulaire ; seule la transaction de creation confirme la reservation. Pour les query strings, utiliser `URLSearchParams` ou `params` d'Axios afin d'encoder correctement les fuseaux `+01:00`.

Deux intervalles actifs (`CONFIRMEE`, `EN_COURS`) qui se chevauchent sont refuses avec HTTP 409 et `code: "RESERVATION_CONFLICT"`. Les demandes sont serialisees par une ecriture sur le document du materiel, dans la meme transaction que la reservation. Une reservation peut commencer exactement a la fin d'une autre. L'annulation libere le creneau.

Parcours : `CONFIRMEE` → `EN_COURS` → `TERMINEE`, ou `CONFIRMEE` → `ANNULEE` avant le debut. La remise est possible a partir du debut et avant la fin prevue, si le materiel est actif, disponible, et qu'aucun autre emprunt physique n'est encore en cours. Un retour tardif reste possible ; `enRetard` est calcule pour les emprunts en cours ayant depasse leur fin prevue.

Le retour accepte `etatRetour: "BON"` ou `"ENDOMMAGE"`, et un commentaire de 2000 caracteres maximum. Un retour endommage rend le materiel indisponible ; le personnel peut le rendre a nouveau disponible apres reparation. La reservation, le mouvement et la disponibilite sont modifies atomiquement. Un materiel ayant des reservations actives ne peut pas etre desactive ou rendu indisponible manuellement.

Chaque reservation renvoie `actions: { annuler, remise, retour }` pour afficher les boutons pertinents. Ces indications correspondent au moment de lecture ; le serveur reverifie les conditions lors de l'action. Invalider les queries de reservations, materiels et dashboard apres mutation.

## Erreurs

Format JSON : `{ "message_error": "...", "code": "..." }`, avec `code` optionnel. Afficher le message du serveur dans les formulaires.

- 400 : champs, identifiants, dates ou pagination invalides.
- 401 : token absent, expire ou revoque.
- 403 : role ou magasin interdit.
- 404 : ressource introuvable ou reservation hors scope.
- 409 : conflit (`RESERVATION_CONFLICT`), indisponibilite (`INDISPONIBLE`), transition impossible (`INVALID_TRANSITION`) ou doublon.
- 500 : erreur interne, sans details techniques dans la reponse.

## Tests

```powershell
npm test
```

Execute les tests de modeles et les contrats HTTP sans base ; les deux suites necessitant MongoDB sont ignorees si `TEST_MONGO_URI` est absent.

Pour tout executer avec une base temporaire isolee, utiliser un binaire `mongod` deja installe (aucun telechargement automatique) :

```powershell
$env:MONGOD_BINARY = 'C:\Program Files\MongoDB\Server\9.0\bin\mongod.exe'
npm run test:integration
```

Le runner lance un replica set local sur un port libre et supprime uniquement son dossier temporaire apres les tests. Si `mongod` est dans le PATH, `MONGOD_BINARY` est facultatif. Autre possibilite : definir `TEST_MONGO_URI` vers un replica set de test existant. Chaque suite cree et supprime sa propre base portant un nom unique `toolshare_*_test_*`.

Les scenarios couvrent les trois roles, les routes protegees, CORS, le catalogue, les validations, six reservations simultanees sur un meme creneau, les intervalles adjacents, l'annulation, la remise, le retour endommage, le rollback de transaction, l'historique, les tableaux de bord et la revocation de session.

## CI/CD et Render

Le workflow [ci.yaml](.github/workflows/ci.yaml) execute les verifications sur
les push et pull requests vers `main`, avec un MongoDB replica set temporaire,
une validation Compose, les tests, le build Docker et un test de sante de l'image.
Render deploie `main` apres la reussite des checks. Voir
[DEPLOYMENT.md](DEPLOYMENT.md) pour renseigner MongoDB, JWT et CORS, puis relier
l'API au frontend.
