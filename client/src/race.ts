import Phaser from "phaser";
import type { NetRoom } from "./net.js";
import { WORLD_W, ENERGY_MAX, makeGrayLookup } from "../../shared/rules.js";

// =====================================================================
//  🎨 DESIGN — RÉGLAGES TAILLES, POSITIONS ET ANGLES
//  ------------------------------------------------------------------
//  * Tous les PNG se déposent dans client/public/ (mêmes noms qu'ici).
//  * Un fichier absent = le dessin vectoriel de secours est affiché.
//  * Unités : pixels à l'écran, angles en degrés.
//  * largeur/hauteur : taille d'affichage (indépendante du fichier source).
//  * pivotX/pivotY : centre de rotation de l'aiguille, en % de l'aiguille.
//  * decalage {x,y} : déplacement de l'élément (positif = droite/bas).
//  * angleMin/angleMax : angle d'aiguille aux bornes de la mesure.
//  * "arrivee" est en pixels MONDE (le parcours fait 800 de large).
//  * Touche D pendant la course : panneau de réglage EN DIRECT.
// =====================================================================
const DESIGN = {
  compteurVitesse: {
    fond: "compteur.png",          // le cadran de vitesse
    largeur: 92, hauteur: 92,
    decalage: { x: 0, y: 0 },
    aiguille: {
      image: "Aiguille.png",       // l'aiguille du compteur
      largeur: 92, hauteur: 92,
      pivotX: 50, pivotY: 50,
      angleMin: -120,              // angle affiché à vitesse nulle
      angleMax: 120,              // angle affiché à vitesse max (90 px/s)
      afficherChiffre: true,       // vitesse en chiffres sous l'aiguille
    },
  },
  volant: {
    fond: "Volant.png",            // le gouvernail
    largeur: 110, hauteur: 110,
    decalage: { x: 0, y: 0 },
    aiguille: {
      image: "direction.png",      // l'aiguille donnant l'angle du safran
      largeur: 110, hauteur: 110,
      pivotX: 50, pivotY: 50,
      angleMin: -50,               // angle affiché safran bâbord (-30°)
      angleMax: 50,                // angle affiché safran tribord (+30°)
    },
  },
  boost: {
    echelle: "echelle_energie.png",   // l'échelle de puissance du boost
    poignee: "poignee_energie.png",   // la poignée du niveau de boost
    largeur: 40, hauteur: 120,        // taille de l'échelle (glissière)
    poigneeLargeur: 44,               // taille de la poignée
    poigneeHauteur: 18,
    decalage: { x: 0, y: 0 },
  },
  bateau: {
    image: "boat.png",              // le bateau (PNG source 200×400)
    largeur: 100, hauteur: 200,      // = 50 % de la taille du fichier
  },
  arrivee: {
    image: "Damier_arrivee.png",    // la ligne d'arrivée
    largeur: 800,                    // pixels MONDE (le parcours = 800)
    hauteur: 100,
  },
  boutons: {
    babord: "babord.png",           // tourner à gauche
    tribord: "tribord.png",         // tourner à droite
    frein: "frein.png",             // frein
    largeur: 48, hauteur: 48,
    babordDecalage: { x: 0, y: 0 },
    tribordDecalage: { x: 0, y: 0 },
    freinDecalage: { x: 0, y: 0 },
  },
};
// ============== fin de la section DESIGN (le reste = moteur) =========

const playerColors = ["#78350f", "#3f6212", "#5b21b6", "#7c2d12", "#155e75", "#713f12", "#4a044e", "#365314"];

/** Charge une image ; renvoie null si le fichier n'existe pas. */
const tryImg = (file: string): Promise<HTMLImageElement | null> =>
  new Promise((res) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = file;
  });

/** Monte l'écran de course (canvas Phaser + cockpit DOM). */
export function mountRace(app: HTMLElement, room: NetRoom) {
  const st = room.state as any;
  const grayAt = makeGrayLookup(st.seed);

  app.innerHTML = `
    <div id="race">
      <div id="race-canvas"></div>
      <div class="hud-top">
        <span id="hud-time">0.0s</span>
        <div class="progress"><div id="hud-progress" style="width:0%"></div></div>
        <span id="hud-dist">0%</span>
      </div>
      <div class="countdown" id="countdown" style="display:none">3</div>
      <div class="cockpit">
        <div class="col">
          <div class="gauge-box" id="box-speed">
            <svg class="svg-gauge" id="g-speed" viewBox="0 0 100 100" width="74" height="74"></svg>
          </div>
          <span class="label">VITESSE</span>
        </div>
        <div class="col">
          <div style="display:flex;gap:8px">
            <button class="round-btn" id="btn-port">◀</button>
            <button class="round-btn" id="btn-star">▶</button>
          </div>
          <div class="gauge-box" id="box-wheel">
            <svg class="svg-gauge" id="g-wheel" viewBox="0 0 100 100" width="84" height="84"></svg>
          </div>
          <span class="label" id="lbl-rudder">SAFRAN 0° · CAP 0°</span>
        </div>
        <div class="col">
          <div class="boost-slider" id="boost">
            <div class="fill" id="boost-fill" style="height:0%"></div>
            <div class="knob" id="boost-knob" style="bottom:0px"></div>
          </div>
          <span class="label">BOOST</span>
          <button class="round-btn brake" id="btn-brake">F</button>
          <span class="label" id="lbl-brake" style="color:#57534e">FREIN</span>
          <div class="energy-bar"><div id="hud-energy" style="width:40%"></div></div>
        </div>
      </div>
    </div>`;

  const raceDiv = document.getElementById("race")!;
  const canvasHost = document.getElementById("race-canvas")!;

  // ---------- entrées (envoyées au serveur, qui est autoritaire) ----------
  const input = { port: false, star: false, brake: false, boost: 0 };
  let lastSent = "";

  const send = () => {
    const s = JSON.stringify(input);
    if (s !== lastSent) { lastSent = s; room.send("input", input); }
  };
  setInterval(send, 150);
  send();

  const refreshBrakeLabel = () => {
    const l = document.getElementById("lbl-brake");
    if (l) l.style.color = input.brake ? "#ef4444" : "#57534e";
  };

  const bind = (id: string, key: "port" | "star" | "brake") => {
    const b = document.getElementById(id)!;
    const on = (e: Event) => {
      e.preventDefault();
      input[key] = true;
      b.classList.add("pressed");
      refreshBrakeLabel();
      send();
    };
    const off = () => {
      input[key] = false;
      b.classList.remove("pressed");
      refreshBrakeLabel();
      send();
    };
    b.addEventListener("pointerdown", on);
    b.addEventListener("pointerup", off);
    b.addEventListener("pointerleave", off);
    b.addEventListener("pointercancel", off);
    b.addEventListener("mousedown", on);
    b.addEventListener("mouseup", off);
    b.addEventListener("mouseleave", off);
    b.addEventListener("touchstart", on, { passive: false });
    b.addEventListener("touchend", off);
    b.addEventListener("touchcancel", off);
    b.addEventListener("contextmenu", (e) => e.preventDefault());
  };
  bind("btn-port", "port");
  bind("btn-star", "star");
  bind("btn-brake", "brake");

  // ---------- SVG de secours : cadran de vitesse + volant ----------
  const dialTicks = Array.from({ length: 13 }, (_, i) => {
    const t = -120 + (i * 240) / 12;
    const rad = (t * Math.PI) / 180;
    const r1 = 40, r2 = 46;
    return `<line x1="${50 + r1 * Math.sin(rad)}" y1="${50 - r1 * Math.cos(rad)}"
      x2="${50 + r2 * Math.sin(rad)}" y2="${50 - r2 * Math.cos(rad)}"
      stroke="#1c1917" stroke-width="${i % 3 === 0 ? 3 : 1.5}"/>`;
  }).join("");
  document.getElementById("g-speed")!.innerHTML = `
    <circle cx="50" cy="50" r="46" fill="#c2410c" stroke="#9ca3af" stroke-width="4"/>
    <circle cx="50" cy="50" r="38" fill="#7c2d12" opacity="0.6"/>
    ${dialTicks}
    <g id="g-speed-needle">
      <polygon points="50,12 46,52 54,52" fill="#7c2d12" stroke="#ea580c" stroke-width="2"/>
      <circle cx="50" cy="50" r="6" fill="#9ca3af" stroke="#4b5563" stroke-width="1.5"/>
      <text x="50" y="82" text-anchor="middle" font-size="13" fill="#fed7aa" font-family="monospace" id="g-speed-txt">0</text>
    </g>`;
  const wheelRivets = Array.from({ length: 8 }, (_, i) => {
    const a = ((i * 45 + 22.5) * Math.PI) / 180;
    return `<circle cx="${50 + 44 * Math.cos(a)}" cy="${50 + 44 * Math.sin(a)}" r="3.2" fill="#ea580c" stroke="#7c2d12"/>`;
  }).join("");
  document.getElementById("g-wheel")!.innerHTML = `
    <circle cx="50" cy="50" r="44" fill="none" stroke="#78350f" stroke-width="8"/>
    <circle cx="50" cy="50" r="44" fill="none" stroke="#a16207" stroke-width="4"/>
    ${wheelRivets}
    <circle cx="50" cy="50" r="14" fill="#78350f" stroke="#9ca3af" stroke-width="2"/>
    <line x1="50" y1="6" x2="50" y2="94" stroke="#f5f5f4" stroke-width="1" opacity="0.5"/>
    <g id="g-wheel-needle">
      <polygon points="50,22 46,52 54,52" fill="#7c2d12" stroke="#ea580c" stroke-width="2"/>
      <circle cx="50" cy="24" r="3" fill="#d6d3d1"/>
    </g>`;

  let speedNeedleEl: HTMLElement = document.getElementById("g-speed-needle")!;
  let speedTxtEl: HTMLElement = document.getElementById("g-speed-txt")!;
  let wheelNeedleEl: HTMLElement = document.getElementById("g-wheel-needle")!;
  let sceneRef: Phaser.Scene | null = null;

  // ---------- remplacement par vos images (DESIGN) ----------
  const upgradeGauge = async (
    boxId: string, cfg: typeof DESIGN.compteurVitesse | typeof DESIGN.volant,
    onNeedle: (el: HTMLElement) => void,
  ) => {
    const [fond, aig] = await Promise.all([tryImg(cfg.fond), tryImg(cfg.aiguille.image)]);
    if (!fond || !aig) return; // fichiers absents : on garde le SVG
    const box = document.getElementById(boxId)!;
    box.innerHTML = "";
    const mk = (src: string, w: number, h: number, pivotX?: number, pivotY?: number) => {
      const el = document.createElement("img");
      el.src = src;
      el.style.cssText =
        `position:absolute;left:50%;top:50%;width:${w}px;height:${h}px;` +
        `transform:translate(-50%,-50%);pointer-events:none;`;
      if (pivotX !== undefined && pivotY !== undefined) {
        el.style.transformOrigin = `${pivotX}% ${pivotY}%`;
      }
      box.appendChild(el);
      return el;
    };
    mk(fond.src, cfg.largeur, cfg.hauteur);
    const needle = mk(aig.src, cfg.aiguille.largeur, cfg.aiguille.hauteur,
      cfg.aiguille.pivotX, cfg.aiguille.pivotY);
    onNeedle(needle);
    if ((cfg as typeof DESIGN.compteurVitesse).aiguille.afficherChiffre) {
      const d = document.createElement("div");
      d.id = boxId === "box-speed" ? "speed-num" : "";
      d.style.cssText =
        "position:absolute;left:0;bottom:4%;width:100%;text-align:center;" +
        "color:#fed7aa;font-family:monospace;font-size:13px;font-weight:700;pointer-events:none;";
      box.appendChild(d);
      if (boxId === "box-speed") speedTxtEl = d;
    }
    applySizes();
  };

  const boostEl = document.getElementById("boost")!;

  /** Applique TOUTES les valeurs de DESIGN à l'écran (appelée en direct). */
  const applySizes = () => {
    // compteur de vitesse
    const sc = DESIGN.compteurVitesse;
    const boxS = document.getElementById("box-speed");
    if (boxS) {
      boxS.style.marginLeft = sc.decalage.x + "px";
      boxS.style.marginTop = sc.decalage.y + "px";
      const svg = boxS.querySelector("svg");
      if (svg) { svg.setAttribute("width", String(sc.largeur)); svg.setAttribute("height", String(sc.hauteur)); }
      const imgs = boxS.querySelectorAll("img");
      if (imgs.length >= 1) { (imgs[0] as HTMLElement).style.width = sc.largeur + "px"; (imgs[0] as HTMLElement).style.height = sc.hauteur + "px"; }
      if (imgs.length >= 2) {
        (imgs[1] as HTMLElement).style.width = sc.aiguille.largeur + "px";
        (imgs[1] as HTMLElement).style.height = sc.aiguille.hauteur + "px";
        (imgs[1] as HTMLElement).style.transformOrigin = `${sc.aiguille.pivotX}% ${sc.aiguille.pivotY}%`;
      }
    }
    // volant
    const wl = DESIGN.volant;
    const boxW = document.getElementById("box-wheel");
    if (boxW) {
      boxW.style.marginLeft = wl.decalage.x + "px";
      boxW.style.marginTop = wl.decalage.y + "px";
      const svg = boxW.querySelector("svg");
      if (svg) { svg.setAttribute("width", String(wl.largeur)); svg.setAttribute("height", String(wl.hauteur)); }
      const imgs = boxW.querySelectorAll("img");
      if (imgs.length >= 1) { (imgs[0] as HTMLElement).style.width = wl.largeur + "px"; (imgs[0] as HTMLElement).style.height = wl.hauteur + "px"; }
      if (imgs.length >= 2) {
        (imgs[1] as HTMLElement).style.width = wl.aiguille.largeur + "px";
        (imgs[1] as HTMLElement).style.height = wl.aiguille.hauteur + "px";
        (imgs[1] as HTMLElement).style.transformOrigin = `${wl.aiguille.pivotX}% ${wl.aiguille.pivotY}%`;
      }
    }
    // boost
    const bo = DESIGN.boost;
    boostEl.style.width = bo.largeur + "px";
    boostEl.style.height = bo.hauteur + "px";
    boostEl.style.marginLeft = bo.decalage.x + "px";
    boostEl.style.marginTop = bo.decalage.y + "px";
    const knob = document.getElementById("boost-knob");
    if (knob) {
      (knob as HTMLElement).style.width = bo.poigneeLargeur + "px";
      (knob as HTMLElement).style.height = bo.poigneeHauteur + "px";
      (knob as HTMLElement).style.left = `calc(50% - ${bo.poigneeLargeur / 2}px)`;
    }
    // boutons
    const bt = DESIGN.boutons;
    const btnP = document.getElementById("btn-port") as HTMLElement | null;
    const btnS = document.getElementById("btn-star") as HTMLElement | null;
    const btnF = document.getElementById("btn-brake") as HTMLElement | null;
    if (btnP) { btnP.style.width = bt.largeur + "px"; btnP.style.height = bt.hauteur + "px";
      btnP.style.marginLeft = bt.babordDecalage.x + "px"; btnP.style.marginTop = bt.babordDecalage.y + "px"; }
    if (btnS) { btnS.style.width = bt.largeur + "px"; btnS.style.height = bt.hauteur + "px";
      btnS.style.marginLeft = bt.tribordDecalage.x + "px"; btnS.style.marginTop = bt.tribordDecalage.y + "px"; }
    if (btnF) { btnF.style.width = bt.largeur + "px"; btnF.style.height = bt.hauteur + "px";
      btnF.style.marginLeft = bt.freinDecalage.x + "px"; btnF.style.marginTop = bt.freinDecalage.y + "px"; }
    // bateau (taille appliquée aux bateaux déjà présents)
    if (sceneRef) {
      const scene = sceneRef as any;
      scene.boats.forEach((c: any) => {
        const img = c.list[0];
        if (img && img.setTexture) img.setDisplaySize(DESIGN.bateau.largeur, DESIGN.bateau.hauteur);
      });
    }
    // arrivée : lue directement dans la boucle d'affichage
  };

  (async () => { await upgradeGauge("box-speed", DESIGN.compteurVitesse, (el) => { speedNeedleEl = el; }); })();
  (async () => { await upgradeGauge("box-wheel", DESIGN.volant, (el) => { wheelNeedleEl = el; }); })();
  (async () => {
    const cfg = DESIGN.boost;
    const [ech, pog] = await Promise.all([tryImg(cfg.echelle), tryImg(cfg.poignee)]);
    if (!ech || !pog) return;
    boostEl.style.background = `url(${cfg.echelle}) no-repeat center / 100% 100%`;
    boostEl.style.border = "none";
    const fill = document.getElementById("boost-fill")!;
    fill.style.display = "none"; // l'échelle image remplace le remplissage
    const knob = document.getElementById("boost-knob")!;
    (knob as HTMLElement).style.border = "none";
    (knob as HTMLElement).style.borderRadius = "4px";
    (knob as HTMLElement).style.background = `url(${cfg.poignee}) no-repeat center / 100% 100%`;
    applySizes();
  })();
  // boutons : fond image si le fichier existe
  const useImg = (id: string, file: string) => {
    const img = new Image();
    img.onload = () => {
      const b = document.getElementById(id);
      if (!b) return;
      b.style.backgroundImage = `url(${file})`;
      b.style.backgroundSize = "100% 100%";
      b.style.backgroundColor = "transparent";
      b.style.border = "none";
      b.textContent = ""; // l'image contient déjà le pictogramme
      applySizes();
    };
    img.src = file;
  };
  useImg("btn-port", DESIGN.boutons.babord);
  useImg("btn-star", DESIGN.boutons.tribord);
  useImg("btn-brake", DESIGN.boutons.frein);
  applySizes();

  // ---------- panneau de réglage EN DIRECT (touche D) ----------
  const panel = document.createElement("div");
  panel.id = "design-editor";
  panel.style.cssText =
    "position:fixed;left:8px;top:8px;z-index:60;max-height:80vh;overflow:auto;" +
    "background:rgba(15,10,5,0.92);color:#fed7aa;border:1px solid #9a3412;" +
    "border-radius:10px;padding:10px 12px;font:12px/1.5 monospace;display:none;width:300px;";
  panel.innerHTML =
    '<div style="display:flex;justify-content:space-between;align-items:center">' +
    '<b style="color:#ea580c">🎨 Réglages design</b>' +
    '<button id="de-close" style="background:none;border:none;color:#fed7aa;cursor:pointer;font-size:14px">✕</button></div>' +
    '<div style="opacity:.7">Touche D pour ouvrir/fermer</div>' +
    '<button id="de-copy" style="margin:6px 0;background:#7c2d12;color:#fed7aa;border:none;' +
    'border-radius:6px;padding:4px 8px;cursor:pointer;width:100%">📄 Copier les réglages (JSON)</button>';
  document.body.appendChild(panel);
  const deBody = document.createElement("div");
  panel.appendChild(deBody);

  type Field = { label: string; get: () => number; set: (v: number) => void };
  const addSection = (title: string, fields: Field[]) => {
    const h = document.createElement("div");
    h.textContent = title;
    h.style.cssText = "margin-top:8px;color:#ea580c;font-weight:700";
    deBody.appendChild(h);
    for (const f of fields) {
      const row = document.createElement("div");
      row.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:6px";
      const lab = document.createElement("span");
      lab.textContent = f.label;
      lab.style.cssText = "flex:1;opacity:.9";
      const inp = document.createElement("input");
      inp.type = "number";
      inp.step = "1";
      inp.value = String(f.get());
      inp.style.cssText =
        "width:64px;background:#1c1917;color:#fed7aa;border:1px solid #57534e;" +
        "border-radius:4px;padding:2px 4px;font:12px monospace";
      inp.addEventListener("input", () => {
        const v = parseFloat(inp.value);
        if (isNaN(v)) return;
        f.set(v);
        applySizes();
      });
      row.appendChild(lab);
      row.appendChild(inp);
      deBody.appendChild(row);
    }
  };

  addSection("Compteur de vitesse", [
    { label: "largeur", get: () => DESIGN.compteurVitesse.largeur, set: v => DESIGN.compteurVitesse.largeur = v },
    { label: "hauteur", get: () => DESIGN.compteurVitesse.hauteur, set: v => DESIGN.compteurVitesse.hauteur = v },
    { label: "décalage X", get: () => DESIGN.compteurVitesse.decalage.x, set: v => DESIGN.compteurVitesse.decalage.x = v },
    { label: "décalage Y", get: () => DESIGN.compteurVitesse.decalage.y, set: v => DESIGN.compteurVitesse.decalage.y = v },
    { label: "aiguille largeur", get: () => DESIGN.compteurVitesse.aiguille.largeur, set: v => DESIGN.compteurVitesse.aiguille.largeur = v },
    { label: "aiguille hauteur", get: () => DESIGN.compteurVitesse.aiguille.hauteur, set: v => DESIGN.compteurVitesse.aiguille.hauteur = v },
    { label: "aiguille pivot X (%)", get: () => DESIGN.compteurVitesse.aiguille.pivotX, set: v => DESIGN.compteurVitesse.aiguille.pivotX = v },
    { label: "aiguille pivot Y (%)", get: () => DESIGN.compteurVitesse.aiguille.pivotY, set: v => DESIGN.compteurVitesse.aiguille.pivotY = v },
    { label: "angle min (°)", get: () => DESIGN.compteurVitesse.aiguille.angleMin, set: v => DESIGN.compteurVitesse.aiguille.angleMin = v },
    { label: "angle max (°)", get: () => DESIGN.compteurVitesse.aiguille.angleMax, set: v => DESIGN.compteurVitesse.aiguille.angleMax = v },
  ]);
  addSection("Volant (gouvernail)", [
    { label: "largeur", get: () => DESIGN.volant.largeur, set: v => DESIGN.volant.largeur = v },
    { label: "hauteur", get: () => DESIGN.volant.hauteur, set: v => DESIGN.volant.hauteur = v },
    { label: "décalage X", get: () => DESIGN.volant.decalage.x, set: v => DESIGN.volant.decalage.x = v },
    { label: "décalage Y", get: () => DESIGN.volant.decalage.y, set: v => DESIGN.volant.decalage.y = v },
    { label: "aiguille largeur", get: () => DESIGN.volant.aiguille.largeur, set: v => DESIGN.volant.aiguille.largeur = v },
    { label: "aiguille hauteur", get: () => DESIGN.volant.aiguille.hauteur, set: v => DESIGN.volant.aiguille.hauteur = v },
    { label: "aiguille pivot X (%)", get: () => DESIGN.volant.aiguille.pivotX, set: v => DESIGN.volant.aiguille.pivotX = v },
    { label: "aiguille pivot Y (%)", get: () => DESIGN.volant.aiguille.pivotY, set: v => DESIGN.volant.aiguille.pivotY = v },
    { label: "angle min (°)", get: () => DESIGN.volant.aiguille.angleMin, set: v => DESIGN.volant.aiguille.angleMin = v },
    { label: "angle max (°)", get: () => DESIGN.volant.aiguille.angleMax, set: v => DESIGN.volant.aiguille.angleMax = v },
  ]);
  addSection("Boost (manche)", [
    { label: "échelle largeur", get: () => DESIGN.boost.largeur, set: v => DESIGN.boost.largeur = v },
    { label: "échelle hauteur", get: () => DESIGN.boost.hauteur, set: v => DESIGN.boost.hauteur = v },
    { label: "décalage X", get: () => DESIGN.boost.decalage.x, set: v => DESIGN.boost.decalage.x = v },
    { label: "décalage Y", get: () => DESIGN.boost.decalage.y, set: v => DESIGN.boost.decalage.y = v },
    { label: "poignée largeur", get: () => DESIGN.boost.poigneeLargeur, set: v => DESIGN.boost.poigneeLargeur = v },
    { label: "poignée hauteur", get: () => DESIGN.boost.poigneeHauteur, set: v => DESIGN.boost.poigneeHauteur = v },
  ]);
  addSection("Bateau", [
    { label: "largeur", get: () => DESIGN.bateau.largeur, set: v => DESIGN.bateau.largeur = v },
    { label: "hauteur", get: () => DESIGN.bateau.hauteur, set: v => DESIGN.bateau.hauteur = v },
  ]);
  addSection("Ligne d'arrivée", [
    { label: "largeur (monde)", get: () => DESIGN.arrivee.largeur, set: v => DESIGN.arrivee.largeur = v },
    { label: "hauteur (monde)", get: () => DESIGN.arrivee.hauteur, set: v => DESIGN.arrivee.hauteur = v },
  ]);
  addSection("Boutons", [
    { label: "largeur", get: () => DESIGN.boutons.largeur, set: v => DESIGN.boutons.largeur = v },
    { label: "hauteur", get: () => DESIGN.boutons.hauteur, set: v => DESIGN.boutons.hauteur = v },
    { label: "bâbord décalage X", get: () => DESIGN.boutons.babordDecalage.x, set: v => DESIGN.boutons.babordDecalage.x = v },
    { label: "bâbord décalage Y", get: () => DESIGN.boutons.babordDecalage.y, set: v => DESIGN.boutons.babordDecalage.y = v },
    { label: "tribord décalage X", get: () => DESIGN.boutons.tribordDecalage.x, set: v => DESIGN.boutons.tribordDecalage.x = v },
    { label: "tribord décalage Y", get: () => DESIGN.boutons.tribordDecalage.y, set: v => DESIGN.boutons.tribordDecalage.y = v },
    { label: "frein décalage X", get: () => DESIGN.boutons.freinDecalage.x, set: v => DESIGN.boutons.freinDecalage.x = v },
    { label: "frein décalage Y", get: () => DESIGN.boutons.freinDecalage.y, set: v => DESIGN.boutons.freinDecalage.y = v },
  ]);

  const toggleEditor = () => {
    panel.style.display = panel.style.display === "none" ? "block" : "none";
  };
  document.getElementById("de-close")!.addEventListener("click", toggleEditor);
  document.getElementById("de-copy")!.addEventListener("click", async () => {
    const json = JSON.stringify(DESIGN, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      (document.getElementById("de-copy") as HTMLElement).textContent = "✅ Copié ! Collez-le dans race.ts";
    } catch {
      console.log("Réglages à coller dans race.ts :\n" + json);
      (document.getElementById("de-copy") as HTMLElement).textContent = "📋 Copié dans la console (F12)";
    }
  });
  document.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
    if (e.key === "d" || e.key === "D") toggleEditor();
  });

  // manche de boost (glissement vertical)
  let boostDrag = false;
  const setBoost = (clientY: number) => {
    const r = boostEl.getBoundingClientRect();
    input.boost = Math.max(0, Math.min(1, 1 - (clientY - r.top) / r.height));
  };
  boostEl.addEventListener("pointerdown", (e) => { boostDrag = true; setBoost(e.clientY); });
  boostEl.addEventListener("pointermove", (e) => { if (boostDrag) setBoost(e.clientY); });
  window.addEventListener("pointerup", () => (boostDrag = false));

  // ---------- scène Phaser ----------
  class RaceScene extends Phaser.Scene {
    private terrain!: Phaser.GameObjects.Graphics;
    private boats = new Map<string, Phaser.GameObjects.Container>();
    private finishImg: Phaser.GameObjects.Image | null = null;
    private w = 0; private h = 0; private scaleF = 1;
    private hasBoatTexture = false;

    preload() {
      this.load.image("boat", DESIGN.bateau.image);
      this.load.image("arrivee", DESIGN.arrivee.image);
    }

    create() {
      sceneRef = this;
      this.hasBoatTexture = this.textures.exists("boat");
      if (this.textures.exists("arrivee")) {
        this.finishImg = this.add.image(0, 0, "arrivee")
          .setOrigin(0.5, 0.5).setDepth(1).setVisible(false);
      }
      this.terrain = this.add.graphics();
      this.w = this.scale.width; this.h = this.scale.height;
      this.scaleF = this.w / WORLD_W;
      this.cameras.main.setBackgroundColor("#0b1020");
      room.onStateChange(() => this.syncBoats());
      this.syncBoats();
    }

    private syncBoats() {
      const players: any[] = Array.from((room.state as any).players.values());
      for (const p of players) {
        if (!this.boats.has(p.sessionId)) {
          let visual: Phaser.GameObjects.Rectangle | Phaser.GameObjects.Image;
          if (this.hasBoatTexture) {
            visual = this.add.image(0, 0, "boat").setOrigin(0.5).setDepth(2);
            (visual as Phaser.GameObjects.Image)
              .setDisplaySize(DESIGN.bateau.largeur, DESIGN.bateau.hauteur)
              .setTint(Phaser.Display.Color.HexStringToColor(
                playerColors[p.colorIndex % 8]).color);
          } else {
            const g = this.add.graphics().setDepth(2);
            const color = Phaser.Display.Color.HexStringToColor(playerColors[p.colorIndex % 8]).color;
            g.fillStyle(0x1c1917, 1);
            g.fillEllipse(0, 0, 90, 96);
            g.fillStyle(color, 1);
            g.fillEllipse(0, 0, 82, 88);
            g.fillStyle(0xea580c, 1);
            g.fillTriangle(0, -34, 11, -8, -11, -8);
            g.fillStyle(0xfef3c7, 1);
            g.fillCircle(0, 2, 7);
            g.fillStyle(0x1c1917, 1);
            g.fillCircle(0, 2, 3);
            visual = g as unknown as Phaser.GameObjects.Rectangle;
          }
          const t = this.add.text(0, 28, p.letters, {
            fontFamily: "monospace", fontSize: "13px", color: "#ffffff", fontStyle: "bold",
          }).setOrigin(0.5).setDepth(3);
          const c = this.add.container(0, 0, [visual, t]).setDepth(2);
          this.boats.set(p.sessionId, c);
        }
      }
    }

    update() {
      const st = room.state as any;
      const me = st.players.get(room.sessionId);
      if (!me) return;

      // ----- terrain (cellules de 12px, défilement vertical) -----
      const cell = 12;
      const meScreenY = this.h * 0.7;
      const cols = Math.ceil(this.w / cell);
      const rows = Math.ceil(this.h / cell) + 1;
      const g = this.terrain;
      g.clear();
      const offY = ((me.y % cell) + cell) % cell;
      for (let r = -1; r < rows; r++) {
        const yTop = r * cell + offY;
        const nY = meScreenY - (yTop + cell / 2) + me.y;
        for (let c = 0; c <= cols; c++) {
          const nX = (c * cell + cell / 2) / this.scaleF;
          const v = grayAt(nX, nY);
          g.fillStyle(Phaser.Display.Color.GetColor(v, v, v), 1);
          g.fillRect(c * cell, yTop, cell, cell);
        }
      }

      // ----- bords latéraux pointillés -----
      g.fillStyle(0xffffff, 0.85);
      for (let y = 0; y < this.h; y += 20) {
        g.fillRect(6, y, 2, 10);
        g.fillRect(this.w - 8, y, 2, 10);
      }

      // ----- ligne d'arrivée (DESIGN.arrivee, relu à chaque image) -----
      if (this.finishImg) {
        const syF = meScreenY - (st.distance - me.y);
        const visible = syF > -80 && syF < this.h + 80;
        this.finishImg.setVisible(visible);
        if (visible) {
          this.finishImg.setPosition(this.w / 2, syF);
          this.finishImg.setDisplaySize(
            DESIGN.arrivee.largeur * this.scaleF,
            DESIGN.arrivee.hauteur * this.scaleF);
        }
      }

      // ----- bateaux (moi fixe, les autres à position relative) -----
      for (const [sid, c] of this.boats) {
        const p = st.players.get(sid);
        if (!p) continue;
        const sx = p.x * this.scaleF;
        const sy = meScreenY - (p.y - me.y);
        const margin = 120;
        const visible = sy > -margin && sy < this.h + margin;
        c.setVisible(visible);
        if (visible) {
          c.setPosition(sx, sy);
          c.setRotation(Phaser.Math.DegToRad(p.angle));
        }
      }

      // ----- HUD -----
      const progress = Math.min(1, me.y / st.distance);
      document.getElementById("hud-progress")!.style.width = `${progress * 100}%`;
      document.getElementById("hud-dist")!.textContent = `${Math.round(progress * 100)}%`;
      document.getElementById("hud-time")!.textContent = `${st.raceTime.toFixed(1)}s`;
      document.getElementById("hud-energy")!.style.width = `${(me.energy / ENERGY_MAX) * 100}%`;

      const speedPct = Math.min(1, me.speed / 90);
      const sc = DESIGN.compteurVitesse.aiguille;
      const speedAngle = sc.angleMin + speedPct * (sc.angleMax - sc.angleMin);
      if (speedNeedleEl instanceof HTMLImageElement) {
        speedNeedleEl.style.transform = `translate(-50%,-50%) rotate(${speedAngle}deg)`;
      } else {
        speedNeedleEl.setAttribute("transform", `rotate(${-120 + speedPct * 240} 50 50)`);
      }
      speedTxtEl.textContent = String(Math.round(me.speed));

      const wc = DESIGN.volant.aiguille;
      const wheelAngle = wc.angleMin + ((me.rudder + 30) / 60) * (wc.angleMax - wc.angleMin);
      if (wheelNeedleEl instanceof HTMLImageElement) {
        wheelNeedleEl.style.transform = `translate(-50%,-50%) rotate(${wheelAngle}deg)`;
      } else {
        wheelNeedleEl.setAttribute("transform", `rotate(${me.rudder} 50 50)`);
      }
      document.getElementById("lbl-rudder")!.textContent =
        `SAFRAN ${Math.round(me.rudder)}° · CAP ${Math.round(me.angle)}°`;
      document.getElementById("lbl-brake")!.style.color = input.brake ? "#ef4444" : "#57534e";
      document.getElementById("boost-fill")!.style.height = `${input.boost * 100}%`;
      document.getElementById("boost-knob")!.style.bottom =
        `calc(${input.boost * 100}% - ${DESIGN.boost.poigneeHauteur / 2}px)`;

      // ----- compte à rebours -----
      const cd = document.getElementById("countdown")!;
      if (st.phase === "countdown") {
        cd.style.display = "flex";
        cd.textContent = String(st.countdown);
      } else {
        cd.style.display = "none";
      }
    }
  }

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: canvasHost,
    width: raceDiv.clientWidth,
    height: raceDiv.clientHeight,
    backgroundColor: "#0b1020",
    scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.NO_CENTER },
    scene: RaceScene,
  });

  return () => {
    game.destroy(true);
    panel.remove();
  };
}
