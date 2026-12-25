# Déploiement — jouer sans son PC

Le serveur Colyseus sert **aussi** le client buildé (`client/dist`) : un seul
service à héberger, page web + WebSocket sur la même origine (même port).

## Test en local (mode production)

```bash
npm run start:prod        # build le client puis démarre le serveur sur :2567
# puis ouvrir http://localhost:2567  (les téléphones du même Wi-Fi : http://<IP-du-PC>:2567)
```

En dev, `npm --prefix client run dev` (Vite :5173) continue de fonctionner avec
le proxy `/ws` vers `ws://localhost:2567`.

## Hébergement gratuit recommandé : Render

1. Pousser le dépôt sur GitHub.
2. Sur [render.com](https://render.com) → **New Web Service** → connecter le dépôt.
3. Réglages :
   - **Build command** : `npm install && npm --prefix client install && npm run build && npm --prefix server install`
   - **Start command** : `npm --prefix server start`
   - **Plan** : Free (le service s'endort après 15 min d'inactivité, gratuit)
4. L'URL fournie (ex. `https://champdecourse.onrender.com`) est directement
   partageable : les joueurs ouvrent la page, le client se connecte en
   `wss://champdecourse.onrender.com` automatiquement (même origine).

> Render free : possible « cold start » de quelques secondes au premier
> chargement après une période d'inactivité.

## Option itch.io (client statique) + serveur de jeu ailleurs

itch.io ne sert que des fichiers statiques : **pas de serveur WebSocket possible
dessus**. Par contre le client buildé (`client/dist`) s'y upload très bien, et
le serveur Colyseus tourne sur une autre plateforme (Render, Railway, Fly…).

1. Sur itch.io → New project → **HTML** → upload du contenu de `client/dist`
   (avec [butler](https://itch.io/docs/butler/) : `butler push client/dist user/game:web`).
2. Serveur de jeu déployé par ailleurs (voir Render ci-dessus), ex.
   `wss://champdecourse.onrender.com`.
3. Lien à partager aux joueurs :
   `https://<user>.itch.io/<game>?ws=wss://champdecourse.onrender.com`
   Le paramètre `?ws=` pré-remplit automatiquement le champ « serveur » de la
   page d'accueil (aucun réglage manuel pour les joueurs).

> HTTPS (itch.io) → `wss://` (serveur) : pas de problème de contenu mixte.

## Alternative : Railway / Fly.io (Docker)

Avec le `Dockerfile` à la racine :

```bash
fly launch          # ou déploiement équivalent
```

Le conteneur expose le port `2567` (variable d'environnement `PORT` prise en
charge par le serveur).

## Rappel : URLs WebSocket utilisées par le client

| Situation | URL ws déduite automatiquement |
|---|---|
| `?ws=...` dans l'URL de la page (ex. itch.io) | valeur du paramètre `ws` |
| `localhost` (dev) | `ws://localhost:2567` |
| Vite dev :5173 (ex. tunnel cloudflared) | `wss://<hote>/ws` (proxy Vite) |
| Page servie par le serveur de jeu (prod) | `wss://<hote>` (même origine) |

L'URL reste modifiable manuellement dans le champ de la page d'accueil
(sauvegardée dans `localStorage`).
