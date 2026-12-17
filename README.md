# ⛵ ChampDeCourse

Course de bateaux multijoueur en temps réel. La vitesse dépend du niveau de gris
du terrain (bruit de Perlin), l'énergie se récupère par aspiration et se dépense
en boost. Multijoueur en ligne : jusqu'à 8 joueurs sur leurs smartphones.

## Contenu

```
champdecourse/
├── shared/rules.ts      ← règles du jeu (communes serveur/client, testées)
├── server/              ← serveur Colyseus (Node.js + TypeScript)
└── client/              ← client web (Vite + Phaser + TypeScript)
```

## Prérequis (une seule fois)

1. Installer **Node.js 18 ou plus récent** : https://nodejs.org (version LTS)
2. Vérifier dans un terminal : `node --version`

## Démarrer le serveur

```bash
cd server
npm install
npm start
```

Le serveur affiche : `⛵ ChampDeCourse — serveur démarré` sur le port **2567**.

> Si `npm install` affiche une erreur ERESOLVE, utilisez :
> `npm install --legacy-peer-deps`

## Démarrer le client

Dans un **autre** terminal :

```bash
cd client
npm install
npm run dev
```

Vite affiche deux adresses :
- `http://localhost:5173` → pour jouer sur l'ordinateur
- `http://192.168.x.x:5173` → **l'adresse à ouvrir sur les téléphones** (même Wi-Fi)

## Jouer à plusieurs

1. Sur l'accueil, entrez votre nom et l'adresse du serveur.
   - Sur l'ordinateur : `ws://localhost:2567`
   - Sur les téléphones : `ws://IP-de-l'ordinateur:2567`
     (l'IP est celle affichée par Vite, par ex. `ws://192.168.1.42:2567` ;
      sous Windows : `ipconfig`, sous macOS/Linux : `ip addr`)
2. Un joueur choisit **Créer une partie** → il devient le Capitaine et reçoit
   un **code à 4 chiffres**.
3. Les autres choisissent **Rejoindre une partie** et saisissent ce code.
4. Quand tout le monde est là, le Capitaine valide, règle distance et vitesse
   moyenne (le temps estimé s'affiche), puis tout le monde se place sur la
   grille de départ (2 lignes de 8 places, places exclusives).
5. Le Capitaine lance le compte à rebours : la course commence !

## Commandes

- **◀ ▶** : gouvernail (bâbord / tribord). Le safran reste en position :
  contre-gouvernez pour revenir au cap. Cap limité à ±50°.
- **Manche BOOST** : glissez vers le haut. `v = √(Energie + v_terrain²)`.
  Consomme jusqu'à 1000 unités/s.
- **F** : frein, -20 % de vitesse par seconde (maintenir).
- **Énergie** (4000 max) : se recharge uniquement en **aspiration**, dans le
  sillage d'un bateau devant vous (moins de 4 longueurs, aligné).

## Architecture

- Le **serveur est autoritaire** : il fait tourner la physique à 20 Hz
  (vitesse, boost, aspiration, collisions, arrivées). Les téléphones
  n'envoient que leurs intentions (safran, boost, frein) et affichent l'état
  officiel. Pas de triche possible, pas de désynchronisation.
- Reconnexion : si le réseau d'un joueur saute, Colyseus le reconnecte
  automatiquement à la partie en cours.
- Le terrain est généré par un **seed partagé** : serveur et clients
  calculent exactement le même bruit de Perlin (`shared/rules.ts`).

## Vérifier les règles du jeu

```bash
node --experimental-strip-types test-rules.ts
```

## Aller plus loin

- Publier sur **itch.io** : `npm run build` dans client/, puis déposez le
  contenu de `dist/` en jeu HTML sur itch.io.
- Héberger le serveur gratuitement : Fly.io ou Render (plan gratuit).
  Pensez à changer l'adresse du serveur sur la page d'accueil.
- Intégrer vos images (roue, bateau, cockpit) : déposez-les dans
  `client/public/` et remplacez les SVG de `src/race.ts` par des sprites.
