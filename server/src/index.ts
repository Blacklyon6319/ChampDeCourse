import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { RaceRoom } from "./RaceRoom.js";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const PORT = Number(process.env.PORT || 2567);
// date du dernier build de RaceRoom → preuve que le serveur tourne la dernière version
const BUILD_STAMP = fs.statSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "RaceRoom.js")).mtime.toISOString();

const gameServer = new Server({
  transport: new WebSocketTransport(),
});

// filterBy("code") : le code à 4 chiffres sert au matchmaking
// (les joueurs qui "rejoignent" sont dirigés vers la bonne partie)
gameServer.define("race", RaceRoom).filterBy(["code"]);

gameServer.onShutdown(() => console.log("Serveur arrêté."));

gameServer.listen(PORT).then(() => {
  console.log("");
  console.log("  ⛵ ChampDeCourse — serveur démarré");
  console.log(`  → version du code : ${BUILD_STAMP}`);
  console.log(`  → Adresse locale :  ws://localhost:${PORT}`);
  console.log(`  → Sur les téléphones (même Wi-Fi) : ws://<IP-de-votre-PC>:${PORT}`);
  console.log("");
  console.log("  Astuce pour trouver l'IP de ce PC :");
  console.log("     Windows : ipconfig   |   macOS/Linux : ip addr");
  console.log("");
});
