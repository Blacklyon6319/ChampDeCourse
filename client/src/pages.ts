import type { NetRoom } from "./net.js";
import { SLOTS, MAX_PLAYERS } from "../../shared/rules.js";

const C = {
  panel: "#292018", wood: "#78350f", orange: "#ea580c",
  orangeLight: "#fb923c", cream: "#fed7aa", metal: "#9ca3af",
};
const playerColors = ["#78350f", "#3f6212", "#5b21b6", "#7c2d12", "#155e75", "#713f12", "#4a044e", "#365314"];

export function boatSVG(color: string, letters: string, size = 34): string {
  return `
  <svg viewBox="0 0 120 100" width="${size}" height="${Math.round(size * 0.83)}">
    <ellipse cx="60" cy="50" rx="55" ry="42" fill="${color}" stroke="#1c1917" stroke-width="3"/>
    <path d="M60 22 C72 36 72 64 60 78 C48 64 48 36 60 22 Z" fill="${C.orange}" stroke="#7c2d12" stroke-width="2"/>
    <circle cx="60" cy="46" r="8" fill="#fef3c7" stroke="#7c2d12" stroke-width="2"/>
    <circle cx="60" cy="46" r="3.5" fill="#1c1917"/>
    <text x="60" y="56" text-anchor="middle" font-size="14" font-weight="900" fill="#fff" font-family="monospace">${letters}</text>
  </svg>`;
}

function el(html: string): HTMLElement {
  const d = document.createElement("div");
  d.innerHTML = html;
  return d.firstElementChild as HTMLElement;
}

/** Affiche les écrans du jeu selon l'état de la salle. */
export function mountPages(app: HTMLElement, room: NetRoom, onExit: () => void) {
  let currentPage = "";

  const players = () => Array.from((room.state as any).players.values());
  const me = () => (room.state as any).players.get(room.sessionId);
  const isCaptain = () => !!me()?.isCaptain;

  function render() {
    const phase: string = (room.state as any).phase;
    if (phase === "race" || phase === "countdown") return; // géré par race.ts
    if (phase === currentPage) {
      updateDynamic();
      return;
    }
    currentPage = phase;
    app.innerHTML = "";
    if (phase === "lobby") app.appendChild(renderLobby());
    if (phase === "settings") app.appendChild(renderSettings());
    if (phase === "grid") app.appendChild(renderGrid());
    if (phase === "results") app.appendChild(renderResults());
    updateDynamic();
  }

  /** Met à jour les parties dynamiques sans tout reconstruire. */
  function updateDynamic() {
    const phase: string = (room.state as any).phase;
    if (phase === "lobby") {
      const dyn = document.getElementById("dyn");
      if (!dyn) return;
      dyn.innerHTML = players().map((p: any) => `
        <div class="player-row">
          ${boatSVG(playerColors[p.colorIndex % 8], p.letters)}
          <span style="flex:1;font-weight:700">${p.name}</span>
          <span class="tag ${p.isCaptain ? "captain" : ""}">${p.isCaptain ? "CAPITAINE" : "PRÊT"}</span>
        </div>`).join("")
        + `<div class="hint">En attente… (${players().length}/${MAX_PLAYERS})</div>`;
      (document.getElementById("btn-validate") as HTMLButtonElement)
        .disabled = !isCaptain() || players().length < 2;
    }
    if (phase === "settings") {
      const st = room.state as any;
      const t = st.distance / st.avgSpeed;
      document.getElementById("est-time")!.textContent =
        t < 60 ? `${Math.round(t)} s` : `${Math.floor(t / 60)} min ${Math.round(t % 60)} s`;
    }
    if (phase === "grid") {
      const grid = document.getElementById("grid-slots")!;
      grid.querySelectorAll(".slot").forEach((s) => {
        s.className = "slot";
        (s as HTMLElement).textContent = String(Number((s as HTMLElement).dataset.slot) + 1);
      });
      players().forEach((p: any) => {
        if (p.slot >= 0) {
          const s = grid.querySelector(`[data-slot="${p.slot}"]`) as HTMLElement;
          if (s) {
            s.className = "slot " + (p.sessionId === room.sessionId ? "mine" : "taken");
            s.innerHTML = `<span class="letters" style="color:${playerColors[p.colorIndex % 8]}">${p.letters}</span>`;
          }
        }
      });
      (document.getElementById("btn-launch") as HTMLButtonElement).disabled = !isCaptain();
      const allPlaced = players().every((p: any) => p.slot >= 0);
      document.getElementById("launch-hint")!.textContent =
        allPlaced ? "Tout est prêt !" : "Chaque joueur doit choisir une place…";
    }
    if (phase === "results") {
      const dyn = document.getElementById("dyn");
      if (!dyn) return;
      const st = room.state as any;
      const rank = st.ranking.map((sid: string) => (st.players as any).get(sid));
      dyn.innerHTML = rank.map((p: any, i: number) => `
        <div class="result-row">
          <span class="rank">${i + 1}</span>
          ${boatSVG(playerColors[p.colorIndex % 8], p.letters, 30)}
          <span style="flex:1;font-weight:700">${p.name}</span>
          <span>${p.finished >= 0 ? p.finished.toFixed(1) + " s" : "—"}</span>
        </div>`).join("");
      (document.getElementById("btn-restart") as HTMLButtonElement).disabled = !isCaptain();
    }
  }

  // ---------- LOBBY ----------
  function renderLobby(): HTMLElement {
    return el(`
      <div class="page" style="justify-content:center;padding:16px">
        <div class="panel">
          <h2>Lobby</h2>
          <div class="code-box">
            <div style="font-size:12px">Code à transmettre</div>
            <div class="big" id="code">${(room.state as any).code}</div>
          </div>
          <div id="dyn"></div>
          <button class="btn" id="btn-validate" disabled>Valider</button>
          <button class="btn small" id="btn-quit">Quitter</button>
        </div>
      </div>`);
  }

  // ---------- PARAMÈTRES ----------
  function renderSettings(): HTMLElement {
    const st = room.state as any;
    const page = el(`
      <div class="page" style="justify-content:center;padding:16px">
        <div class="panel">
          <h2>Paramètres de la course</h2>
          <label style="font-weight:700">Distance : <span id="lbl-dist"></span> px</label>
          <input type="range" id="in-dist" min="2500" max="10000" step="500" value="${st.distance}">
          <label style="font-weight:700">Vitesse moyenne : <span id="lbl-speed"></span> px/s</label>
          <input type="range" id="in-speed" min="15" max="50" step="1" value="${st.avgSpeed}">
          <div class="code-box" style="border-color:var(--wood)">
            <div style="font-size:12px">Temps estimé</div>
            <div id="est-time" style="font-size:26px;font-weight:900;color:var(--orange-light)"></div>
          </div>
          <p class="hint">Vitesse de référence : niveau de gris 128. Zones claires ×3 plus rapides que les sombres.</p>
          <button class="btn" id="btn-togrid">Valider</button>
        </div>
      </div>`);
    const dist = page.querySelector("#in-dist") as HTMLInputElement;
    const speed = page.querySelector("#in-speed") as HTMLInputElement;
    const upd = () => {
      (page.querySelector("#lbl-dist") as HTMLElement).textContent = dist.value;
      (page.querySelector("#lbl-speed") as HTMLElement).textContent = speed.value;
      const t = +dist.value / +speed.value;
      (page.querySelector("#est-time") as HTMLElement).textContent =
        t < 60 ? `${Math.round(t)} s` : `${Math.floor(t / 60)} min ${Math.round(t % 60)} s`;
    };
    dist.oninput = () => { upd(); room.send("setSettings", { distance: +dist.value, avgSpeed: +speed.value }); };
    speed.oninput = () => { upd(); room.send("setSettings", { distance: +dist.value, avgSpeed: +speed.value }); };
    upd();
    (page.querySelector("#btn-togrid") as HTMLElement).onclick = () => {
      if (isCaptain()) room.send("goToGrid");
    };
    if (!isCaptain()) {
      (page.querySelector("#btn-togrid") as HTMLElement).textContent = "En attente du Capitaine…";
      (page.querySelector("#btn-togrid") as HTMLButtonElement).disabled = true;
      dist.disabled = true; speed.disabled = true;
    }
    return page;
  }

  // ---------- GRILLE DE DÉPART ----------
  function renderGrid(): HTMLElement {
    const page = el(`
      <div class="page">
        <div class="grid-top"><span class="go">GO</span></div>
        <p class="hint" style="margin:4px 0">Touchez une place pour positionner votre bateau (places exclusives)</p>
        <div class="grid" id="grid-slots">
          <div class="start-line"></div>
        </div>
        <div style="padding:8px 12px">
          <p class="hint" id="launch-hint"></p>
          <button class="btn" id="btn-launch" disabled>Lancer la course</button>
        </div>
      </div>`);
    const grid = page.querySelector("#grid-slots") as HTMLElement;
    for (let slot = 0; slot < SLOTS; slot++) {
      const col = slot % 8, row = Math.floor(slot / 8);
      const s = document.createElement("button");
      s.className = "slot";
      s.dataset.slot = String(slot);
      s.style.cssText = `left:${1.5 + col * 12.4}%;top:${row === 0 ? "22%" : "62%"};width:11.4%;height:20%;`;
      s.textContent = String(slot + 1);
      s.onclick = () => room.send("takeSlot", slot);
      grid.appendChild(s);
    }
    (page.querySelector("#btn-launch") as HTMLElement).onclick = () => room.send("startRace");
    return page;
  }

  // ---------- RÉSULTATS ----------
  function renderResults(): HTMLElement {
    return el(`
      <div class="page" style="justify-content:center;padding:16px">
        <div class="panel">
          <h2>Classement</h2>
          <div id="dyn" class="result-list"></div>
          <button class="btn" id="btn-restart">Rejouer</button>
          <button class="btn small" id="btn-home">Retour à l'accueil</button>
        </div>
      </div>`);
  }

  room.onStateChange(() => render());
  (room as any).onMessage("slotTaken", () => {
    const h = document.getElementById("launch-hint");
    if (h) { h.textContent = "Place déjà prise, choisissez-en une autre !"; }
  });
  document.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.id === "btn-quit" || t.id === "btn-home") onExit();
    if (t.id === "btn-restart") room.send("restart");
    if (t.id === "btn-validate") room.send("goToSettings");
  });
  render();
  return () => { currentPage = ""; };
}

/** Page d'accueil (avant connexion) : nom, adresse du serveur, créer/rejoindre. */
export function mountHome(
  app: HTMLElement,
  onCreate: (name: string, url: string) => void,
  onJoin: (name: string, url: string, code: string) => void
) {
  const savedName = localStorage.getItem("cdc-name") || "";
  const savedUrl = localStorage.getItem("cdc-url") || "ws://localhost:2567";
  app.innerHTML = `
    <div class="page home">
      <div class="home-title" style="position:relative;padding:24px 0">
        <div class="lane side" style="left:25%"></div>
        <div class="lane center" style="left:50%"></div>
        <div class="lane side" style="left:75%"></div>
        <h1>Champ de Course</h1>
      </div>
      <div class="panel">
        <label style="font-size:13px;font-weight:700">Votre nom</label>
        <input type="text" id="in-name" maxlength="12" value="${savedName}" placeholder="Entrez votre nom">
        <label style="font-size:13px;font-weight:700;margin-top:12px;display:block">Adresse du serveur</label>
        <input type="text" id="in-url" value="${savedUrl}" placeholder="ws://IP-de-votre-PC:2567">
        <p class="hint" style="margin:6px 0 0">Sur téléphone : l'adresse IP de l'ordinateur qui héberge le serveur, en Wi-Fi.</p>
        <button class="btn" id="btn-create">Créer une partie</button>
        <button class="btn" id="btn-join">Rejoindre une partie</button>
      </div>
    </div>`;

  const name = () => {
    const v = (document.getElementById("in-name") as HTMLInputElement).value.trim() || "Joueur";
    localStorage.setItem("cdc-name", v);
    return v;
  };
  const url = () => {
    const v = (document.getElementById("in-url") as HTMLInputElement).value.trim();
    localStorage.setItem("cdc-url", v);
    return v;
  };
  document.getElementById("btn-create")!.onclick = () => onCreate(name(), url());
  document.getElementById("btn-join")!.onclick = () => {
    const code = prompt("Code de la partie (4 chiffres) :");
    if (code && /^\d{4}$/.test(code.trim())) onJoin(name(), url(), code.trim());
    else if (code !== null) alert("Le code doit contenir 4 chiffres.");
  };
}
