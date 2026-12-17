import { createGame, joinByCode, generateCode } from "./net.js";
import { mountHome, mountPages } from "./pages.js";
import { mountRace } from "./race.js";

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
    let inRace = false;
    room.onStateChange(() => {
      const phase = (room.state as any).phase;
      if ((phase === "race" || phase === "countdown") && !inRace) {
        inRace = true;
        setScreen(mountRace(app, room));
      } else if (phase !== "race" && phase !== "countdown" && inRace) {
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

showHome();
