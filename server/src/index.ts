import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { RaceRoom } from "./RaceRoom.js";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import { fileURLToPath } from "url";
import express from "express";

const PORT = Number(process.env.PORT || 2567);
// date du dernier build de RaceRoom → preuve que le serveur tourne la dernière version
const BUILD_STAMP = fs.statSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "RaceRoom.js")).mtime.toISOString();

// ---------------------------------------------------------------------------
// En production le serveur sert aussi le client buildé (client/dist) :
// un seul service à héberger (Render, Railway, Fly, etc.), le navigateur et
// le WebSocket passent alors par la même origine.
// ---------------------------------------------------------------------------
const here = path.dirname(fileURLToPath(import.meta.url)); // .../server/dist/server/src
const CLIENT_DIST =
  fs.existsSync(path.resolve(here, "../../../../client/dist"))
    ? path.resolve(here, "../../../../client/dist")
    : path.resolve(process.cwd(), "../client/dist");

const app = express();
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  // fallback SPA : toute route non-fichier renvoie index.html
  app.use((_req, res) => res.sendFile(path.join(CLIENT_DIST, "index.html")));
  console.log(`  → client statique : ${CLIENT_DIST}`);
} else {
  app.get("/", (_req, res) =>
    res.send("ChampDeCourse server — build the client (client/dist) to serve the game here."));
}

const httpServer = http.createServer(app);

const transport = new WebSocketTransport({ server: httpServer });
const gameServer = new Server({ transport });

// filterBy("code") : le code à 4 chiffres sert au matchmaking
// (les joueurs qui "rejoignent" sont dirigés vers la bonne partie)
gameServer.define("race", RaceRoom).filterBy(["code"]);

gameServer.onShutdown(() => console.log("Serveur arrêté."));

gameServer.attach({ server: httpServer, transport });

httpServer.listen(PORT, () => {
  console.log("");
  console.log("  ⛵ ChampDeCourse — serveur démarré");
  console.log(`  → version du code : ${BUILD_STAMP}`);
  console.log(`  → Adresse locale :  ws://localhost:${PORT}`);
  console.log(`  → Jeu en ligne (même PC) : http://localhost:${PORT}`);
  console.log(`  → Sur les téléphones (même Wi-Fi) : http://<IP-de-votre-PC>:${PORT}`);
  console.log("");
  console.log("  Astuce pour trouver l'IP de ce PC :");
  console.log("     Windows : ipconfig   |   macOS/Linux : ip addr");
  console.log("");
});
