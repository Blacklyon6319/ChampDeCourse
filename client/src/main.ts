import { createGame, joinByCode, generateCode } from "./net.js";
import { mountHome, mountPages } from "./pages.js";
import { mountRace, mountGrid, mountDesignPreview } from "./race.js";

const app = document.getElementById("app")!;

let cleanup: (() => void) | null = null;

function setScreen(fn: (() => void) | null) {
  if (cleanup) { cleanup(); cleanup = null; }
  cleanup = fn;
}

async function goToGame(promise: Promise<any>) {
  app.innerHTML = `<div class="page" style="align-items:center;justify-content:center">
    <p>Connexion…</p></div>`;
  try {
    const room = await promise;
    room.onLeave(() => showHome());
    let inRace = false, inGrid = false;
    room.onStateChange(() => {
      const phase = (room.state as any).phase;
      if (phase === "grid" && !inGrid) {
        inGrid = true;
        setScreen(mountGrid(app, room)); // grille Phaser, sans cockpit
      } else if (phase !== "grid" && phase !== "countdown" && inGrid) {
        // on reste sur la grille pendant le countdown (transition caméra), on passe à la course à "race"
        inGrid = false;
        setScreen(null);
      }
      if (phase === "race" && !inRace) {
        inRace = true;
        setScreen(mountRace(app, room));
      } else if (phase !== "race" && inRace) {
        inRace = false;
        setScreen(null);
        mountPages(app, room, showHome);
      }
    });
    setScreen(null);
    mountPages(app, room, showHome);
  } catch (e: any) {
    alert("Impossible de joindre la partie : " + (e?.message || e));
    showHome();
  }
}

function showHome() {
  setScreen(null);
  mountHome(app, (name, url) => {
    goToGame((async () => {
      const room = await createGame(url, generateCode());
      await room.send("setName", name);
      return room;
    })());
  }, (name, url, code) => {
    goToGame((async () => {
      const room = await joinByCode(url, code);
      await room.send("setName", name);
      return room;
    })());
  });
}

// ?design dans l'URL → aperçu design hors ligne (pas de serveur requis)
if (new URLSearchParams(window.location.search).has("design")) {
  setScreen(mountDesignPreview(app));
} else {
  showHome();
}
