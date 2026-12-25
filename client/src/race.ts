import Phaser from "phaser";
/** Position monde d'une place de la grille de départ (16 places, 2 rangées de 8). */
export const slotPosMonde = (slot: number) => ({
  x: ((slot % 8) + 0.5) * (WORLD_W / 8),
  y: Math.floor(slot / 8) * (UNIT * 4),
});
import type { NetRoom } from "./net.js";
import {
  WORLD_W, UNIT, ENERGY_MAX, makeGrayLookup, terrainSpeed,
  brakeSpeed, boostedSpeed, RUDDER_MAX, RUDDER_SPEED,
  RUDDER_TURN_GAIN, BOAT_MAX_ANGLE, CONSUME_MAX, BOOST_POWER_MAX, clampBoatX,
  GRAY_MIN, GRAY_MAX, SPEED_SAMPLE_DY, DEFAULT_NOISE, SLOTS, BORDER_WORLD, boatHalfExtentX, boatHalfExtentY, boatsOverlap, wakeGain, GAIN_MAX, borderLimit, COLLIDER_SCALED, type NoiseParams,
} from "../../shared/rules.js";

// =====================================================================
//  🎨 DESIGN — RÉGLAGES TAILLES, POSITIONS ET ANGLES
//  ------------------------------------------------------------------
//  * Tous les PNG se déposent dans client/public/ (mêmes noms qu'ici).
//  * Un fichier absent = le dessin vectoriel de secours est affiché.
//  * Unités : pixels à la largeur de référence (DESIGN.reference = 402), puis
//    mis à l'échelle à l'affichage : affiché = valeur × (largeur écran / reference).
//  * largeur/hauteur : taille d'affichage (indépendante du fichier source).
//  * position {x,y} : coin haut-gauche de l'élément dans la zone cockpit.
//  * pivotX/pivotY : point de l'aiguille posé sur l'orbite, en % de l'image.
//  * rayon (volant) : la poignée circule sur un cercle de ce rayon autour du centre.
//  * angleMin/angleMax : angle d'aiguille aux bornes de la mesure.
//  * "bateau" et "arrivee" sont en pixels MONDE (parcours = 800 de large) :
//    PAS d'échelle design dessus (c'est Phaser qui les met à l'échelle).
//  * Touche D pendant la course : panneau de réglage EN DIRECT.
// =====================================================================
const DESIGN = {
  reference: 402,   // largeur de référence (iPhone 16 Pro)
  cockpit: {
    image: "Cockpit.png",           // fond du cockpit, SOUS tous les autres éléments
    largeur: 402, hauteur: 250,     // taille affichée du fond
    position: { x: 0, y: 0 },       // coin haut-gauche du fond dans la zone cockpit
    margeBateau: 110,               // le bateau (toi) flotte à cette hauteur AU-DESSUS du cockpit
  },
  compteurVitesse: {
    fond: "compteur.png",          // le cadran de vitesse
    largeur: 80, hauteur: 80,
    position: { x: 130, y: 130 },
    aiguille: {
      image: "Aiguille.png",       // l'aiguille du compteur
      largeur: 100, hauteur: 80,
      pivotX: 50, pivotY: 50,
      angleMin: -135,              // angle affiché à vitesse nulle
      angleMax: 135,              // angle affiché à vitesseMax (voir ci-dessous)
      afficherChiffre: true,       // vitesse en chiffres sous l'aiguille
    },
    vitesseMax: 50,                // vitesse (px/s) à laquelle l'aiguille atteint angleMax
    chiffre: {                     // le texte de la vitesse
      taille: 16,                  // taille de police (px à la référence)
      couleur: "#fed7aa",          // couleur du texte
      bas: 16,                      // distance depuis le bas du cadran (%)
      x: 0,                         // décalage horizontal (px réf.) : 0 = centré sur le cadran
    },
  },
  volant: {
    fond: "Volant.png",            // le gouvernail
    largeur: 280, hauteur: 132,
    position: { x: 30, y: 70 },
    aiguille: {
      image: "poignée.png",      // la poignée qui circule sur le volant
      largeur: 24, hauteur: 50,
      pivotX: 50, pivotY: 190,     // point de l'image posé sur l'orbite (%)
      rayon: 42,                   // rayon de l'orbite autour du centre du volant
      angleMin: -50,               // angle affiché safran bâbord (-30°)
      angleMax: 50,                // angle affiché safran tribord (+30°)
    },
  },
  boost: {
    echelle: "echelle_energie.png",   // l'échelle de puissance du boost
    poignee: "poignee_energie.png",   // la poignée du niveau de boost
    largeur: 70, hauteur: 130,        // taille de l'échelle (glissière)
    poigneeLargeur: 80,               // taille de la poignée
    poigneeHauteur: 24,
    mancheMax: 0.76,                  // plafond de la manche (0..1) : limite la course de la poignée
    poigneeDecalageX: 9,           // décalage horizontal de la poignée (px réf.)
    poigneeDecalageY: 17,           // décalage vertical de la poignée (px réf.) : à boost 0
                                   // la poignée est centrée sur le bord bas ; mettre
                                   // +hauteur/2 la rentre complètement dans l'échelle
    position: { x: 298, y: 115 },
  },
  jauge: {
    largeur: 240, hauteur: 16,
    position: { x: 50, y: 220 },
    couleur: "#a5591b",              // remplissage uni (orange ajustable)
    couleurVide: "#0c0a09",          // intérieur quand la jauge est vide
    bordure: { couleur: "#9ca3af", epaisseur: 2 },  // cadre TOUJOURS visible (drawn en CSS)
    rayon: 8,                        // arrondi du cadre (px à la référence)
  },
  bateau: {
    image: "boat.png",              // le bateau (PNG source 200×400)
    largeur: 100, hauteur: 200,     // taille en PIXELS MONDE (affichée × scaleF à l'écran)
    nom: { x: 0, y: 17, taille: 14 },  // les 3 lettres : décalage depuis le centre du bateau
                                        // (px réf. 402) — le nom suit le bateau
  },
  arrivee: {
    image: "Damier_arrivee.png",    // la ligne d'arrivée
    largeur: 800,                    // pixels MONDE (le parcours = 800)
    hauteur: 180,
  },
  bordures: {
    epaisseur: 15,                   // trait épais des bords de piste (px réf.) — le bateau mord légèrement dedans (contact franc)
    couleur: "#78350f",              // marron
    repereLargeur: 20,               // taille des repères piste (px réf.)
    repereHauteur: 20,
    // repere piste_N = N × 10 % de la longueur du parcours
  },
  depart: {
    ligne: "ligne_depart.png",       // image de la ligne de départ (grille = rectangles vectoriels)
    ligneY: 313,                     // position monde (centre Y) de la ligne : devant la grille (rangée y=200 + demi-bateau + marge)
    ligneLarg: 800, ligneHaut: 14,    // taille monde affichée de la ligne
  },
  terrain: {
    cellule: 4,                     // taille des cellules de rendu (px réf.) : assez petit pour ne plus voir les pixels
    couleurMin: "#082f49",          // couleur au niveau de gris 64 (lent)
    couleurMax: "#bae6fd",          // couleur au niveau de gris 192 (rapide)
  },
  perlin: {                         // = NOISE_* de shared/rules.ts (valeurs arrêtées, synchronisées)
    octaves: 4, frequency: 1 / 200,
    lacunarity: 0.8, persistence: 0.8,
  },
  boutons: {
    babord: "babord.png",           // tourner à gauche
    tribord: "tribord.png",         // tourner à droite
    frein: "frein.png",             // frein
    largeur: 40, hauteur: 40,
    babordPosition: { x: 90, y: 160 },
    tribordPosition: { x: 210, y: 160 },
    freinPosition: { x: 265, y: 75 },
  },
};
// ============== fin de la section DESIGN (le reste = moteur) =========

/** Facteur d'échelle design : largeur réelle du cockpit / largeur de référence. */
function designScale(): number {
  const c = document.getElementById("cockpit");
  return (c?.clientWidth || DESIGN.reference) / DESIGN.reference;
}

const playerColors = ["#78350f", "#3f6212", "#5b21b6", "#7c2d12", "#155e75", "#713f12", "#4a044e", "#365314"];

/** Charge une image ; renvoie null si le fichier n'existe pas. */
const tryImg = (file: string): Promise<HTMLImageElement | null> =>
  new Promise((res) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = file;
  });

/** Monte l'écran de course (canvas Phaser + cockpit DOM).
 *  perlin : paramètres de bruit pour le rendu. En course réelle, laisser undefined :
 *  le client DOIT utiliser les mêmes constantes NOISE_* que le serveur (DEFAULT_NOISE).
 *  L'aperçu ?design passe DESIGN.perlin pour régler le bruit en direct. */
export function mountRace(app: HTMLElement, room: NetRoom, perlin?: NoiseParams) {
  const st = room.state as any;
  let grayAt = makeGrayLookup(st.seed, perlin ?? DEFAULT_NOISE); // reconstruit si DESIGN.perlin change (panneau D)

  app.innerHTML = `
    <div id="race">
      <div id="race-canvas"></div>
      <div class="hud-top">
        <span id="hud-time">0.0s</span>
        <div class="progress"><div id="hud-progress" style="width:0%"></div></div>
        <span id="hud-dist">0%</span>
      </div>
      <div class="countdown" id="countdown" style="display:none">3</div>
      <button id="btn-debug" title="debug collider (B)"
        style="position:absolute;right:8px;top:38px;z-index:60;width:30px;height:30px;border-radius:8px;border:1px solid #9a3412;background:rgba(15,10,5,0.7);color:#fdba74;font:bold 13px monospace;">B</button>
      <div class="cockpit" id="cockpit" style="display:none;opacity:0;transition:opacity .9s">
        <div class="ctl" id="wrap-speed">
          <div class="gauge-box" id="box-speed">
            <svg class="svg-gauge" id="g-speed" viewBox="0 0 100 100" width="74" height="74"></svg>
          </div>
        </div>
        <div class="ctl" id="wrap-wheel">
          <div class="gauge-box" id="box-wheel">
            <svg class="svg-gauge" id="g-wheel" viewBox="0 0 100 100" width="84" height="84"></svg>
          </div>
        </div>
        <div class="ctl" id="wrap-boost">
          <div class="boost-slider" id="boost">
            <div class="fill" id="boost-fill" style="height:0%"></div>
            <div class="knob" id="boost-knob" style="bottom:0px"></div>
          </div>
        </div>
        <div class="ctl" id="wrap-port"><button class="round-btn" id="btn-port">◀</button></div>
        <div class="ctl" id="wrap-star"><button class="round-btn" id="btn-star">▶</button></div>
        <div class="ctl" id="wrap-brake">
          <button class="round-btn brake" id="btn-brake">F</button>
        </div>
        <div class="ctl" id="wrap-energy">
          <div class="jauge" id="energy-gauge"><div class="jauge-fill" id="hud-energy" style="width:40%"></div></div>
        </div>
      </div>
      <div class="grid-overlay" id="grid-overlay" style="display:none">
        <div class="panel" style="margin:10px;padding:10px 14px;text-align:center;background:rgba(41,32,24,0.55);backdrop-filter:blur(4px)">
          <b style="color:var(--orange-light)">🚦 Grille de départ</b>
          <p class="hint" id="grid-hint">Touchez une place libre pour vous positionner</p>
          <p class="hint" id="grid-status"></p>
          <button class="btn" id="btn-validate" disabled>✓ Valider ma place</button>
          <button class="btn" id="btn-launch" style="display:none">▶ Lancer la course</button>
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
    const t = DESIGN.compteurVitesse.aiguille.angleMin +
      (i * (DESIGN.compteurVitesse.aiguille.angleMax - DESIGN.compteurVitesse.aiguille.angleMin)) / 12;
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
  { // repli SVG : le texte "vitesse" suit aussi DESIGN.compteurVitesse.chiffre
    const ch = DESIGN.compteurVitesse.chiffre;
    speedTxtEl.setAttribute("font-size", String(ch.taille * designScale()));
    speedTxtEl.setAttribute("fill", ch.couleur);
  }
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
      const ch = (cfg as typeof DESIGN.compteurVitesse).chiffre ??
        { taille: 13, couleur: "#fed7aa", bas: 4 };
      d.style.cssText =
        `position:absolute;left:${(ch as any).x * designScale()}px;bottom:${ch.bas}%;width:100%;text-align:center;` +
        `color:${ch.couleur};font-family:monospace;font-size:${ch.taille * designScale()}px;font-weight:700;pointer-events:none;`;
      box.appendChild(d);
      if (boxId === "box-speed") speedTxtEl = d;
    }
    applySizes();
  };

  const boostEl = document.getElementById("boost")!;

  /** Applique TOUTES les valeurs de DESIGN à l'écran (appelée en direct). */
  const applySizes = () => {
    const f = designScale(); // échelle réelle : largeur écran / DESIGN.reference
    const cockpitEl = document.getElementById("cockpit");
    // --- fond du cockpit (Cockpit.png sous tous les éléments) ---
    if (cockpitEl) cockpitEl.style.height = DESIGN.cockpit.hauteur * f + "px";
    const bg = document.getElementById("cockpit-bg") as HTMLElement | null;
    if (bg) {
      bg.style.width = DESIGN.cockpit.largeur * f + "px";
      bg.style.height = DESIGN.cockpit.hauteur * f + "px";
      bg.style.left = DESIGN.cockpit.position.x * f + "px";
      bg.style.top = DESIGN.cockpit.position.y * f + "px";
    }
    // --- position absolue de chaque élément dans la zone cockpit ---
    const place = (id: string, pos: { x: number; y: number }) => {
      const el = document.getElementById(id);
      if (el) { el.style.left = pos.x * f + "px"; el.style.top = pos.y * f + "px"; }
    };
    place("wrap-speed", DESIGN.compteurVitesse.position);
    place("wrap-wheel", DESIGN.volant.position);
    place("wrap-boost", DESIGN.boost.position);
    place("wrap-port", DESIGN.boutons.babordPosition);
    place("wrap-star", DESIGN.boutons.tribordPosition);
    place("wrap-brake", DESIGN.boutons.freinPosition);
    // --- compteur de vitesse ---
    const sc = DESIGN.compteurVitesse;
    const boxS = document.getElementById("box-speed");
    if (boxS) {
      // taille explicite de la boîte = taille du cadran : indispensable en mode
      // image (les <img> sont en absolute, la boîte serait sinon de taille nulle,
      // ce qui casse le centrage X du texte et le bottom:% du chiffre)
      boxS.style.width = sc.largeur * f + "px";
      boxS.style.height = sc.hauteur * f + "px";
      const svg = boxS.querySelector("svg");
      if (svg) { svg.setAttribute("width", String(sc.largeur * f)); svg.setAttribute("height", String(sc.hauteur * f)); }
      const imgs = boxS.querySelectorAll("img");
      if (imgs.length >= 1) { (imgs[0] as HTMLElement).style.width = sc.largeur * f + "px"; (imgs[0] as HTMLElement).style.height = sc.hauteur * f + "px"; }
      if (imgs.length >= 2) {
        (imgs[1] as HTMLElement).style.width = sc.aiguille.largeur * f + "px";
        (imgs[1] as HTMLElement).style.height = sc.aiguille.hauteur * f + "px";
        (imgs[1] as HTMLElement).style.transformOrigin = `${sc.aiguille.pivotX}% ${sc.aiguille.pivotY}%`;
      }
      // texte de la vitesse (div #speed-num en mode image)
      const sn = document.getElementById("speed-num");
      if (sn) {
        sn.style.fontSize = sc.chiffre.taille * f + "px";
        sn.style.color = sc.chiffre.couleur;
        sn.style.bottom = sc.chiffre.bas + "%";
        sn.style.left = sc.chiffre.x * f + "px"; // 0 = centré sur le cadran
      }
    }
    // --- volant ---
    const wl = DESIGN.volant;
    const boxW = document.getElementById("box-wheel");
    if (boxW) {
      boxW.style.width = wl.largeur * f + "px";
      boxW.style.height = wl.hauteur * f + "px";
      const svg = boxW.querySelector("svg");
      if (svg) { svg.setAttribute("width", String(wl.largeur * f)); svg.setAttribute("height", String(wl.hauteur * f)); }
      const imgs = boxW.querySelectorAll("img");
      if (imgs.length >= 1) { (imgs[0] as HTMLElement).style.width = wl.largeur * f + "px"; (imgs[0] as HTMLElement).style.height = wl.hauteur * f + "px"; }
      if (imgs.length >= 2) {
        (imgs[1] as HTMLElement).style.width = wl.aiguille.largeur * f + "px";
        (imgs[1] as HTMLElement).style.height = wl.aiguille.hauteur * f + "px";
        (imgs[1] as HTMLElement).style.transformOrigin = `${wl.aiguille.pivotX}% ${wl.aiguille.pivotY}%`;
      }
    }
    // --- boost ---
    const bo = DESIGN.boost;
    boostEl.style.width = bo.largeur * f + "px";
    boostEl.style.height = bo.hauteur * f + "px";
    const knob = document.getElementById("boost-knob");
    if (knob) {
      (knob as HTMLElement).style.width = bo.poigneeLargeur * f + "px";
      (knob as HTMLElement).style.height = bo.poigneeHauteur * f + "px";
      (knob as HTMLElement).style.left = `calc(50% - ${bo.poigneeLargeur * f / 2}px + ${bo.poigneeDecalageX * f}px)`;
    }
    // --- jauge d'énergie (stockage_energie.png) ---
    const ja = DESIGN.jauge;
    const gauge = document.getElementById("energy-gauge");
    if (gauge) {
      gauge.style.width = ja.largeur * f + "px";
      gauge.style.height = ja.hauteur * f + "px";
      gauge.style.border = `${ja.bordure.epaisseur * f}px solid ${ja.bordure.couleur}`;
      gauge.style.borderRadius = ja.rayon * f + "px";
      gauge.style.background = ja.couleurVide;
      const jfl = gauge.querySelector(".jauge-fill") as HTMLElement | null;
      if (jfl) jfl.style.background = ja.couleur;
    }
    place("wrap-energy", ja.position);
    // --- boutons ---
    const bt = DESIGN.boutons;
    const btnP = document.getElementById("btn-port") as HTMLElement | null;
    const btnS = document.getElementById("btn-star") as HTMLElement | null;
    const btnF = document.getElementById("btn-brake") as HTMLElement | null;
    if (btnP) { btnP.style.width = bt.largeur * f + "px"; btnP.style.height = bt.hauteur * f + "px"; }
    if (btnS) { btnS.style.width = bt.largeur * f + "px"; btnS.style.height = bt.hauteur * f + "px"; }
    if (btnF) { btnF.style.width = bt.largeur * f + "px"; btnF.style.height = bt.hauteur * f + "px"; }
    // bateau (taille appliquée aux bateaux déjà présents — pixels MONDE, pas d'échelle design)
    if (sceneRef) {
      const scene = sceneRef as any;
      scene.boats.forEach((c: any) => {
        const img = c.list[0];
        const sf = (sceneRef as any).scaleF ?? 1;
        if (img && img.setTexture) img.setDisplaySize(DESIGN.bateau.largeur * sf, DESIGN.bateau.hauteur * sf);
        const txt = c.list[1]; // les 3 lettres : position ajustable (DESIGN.bateau.nom)
        if (txt && txt.setPosition) {
          txt.setPosition(DESIGN.bateau.nom.x * f, DESIGN.bateau.nom.y * f);
          txt.setStyle({ fontSize: `${DESIGN.bateau.nom.taille * f}px` });
        }
      });
    }
    // arrivée : lue directement dans la boucle d'affichage
  };

  // fond du cockpit : Cockpit.png sous tous les éléments (repli = dégradé marron du CSS)
  (async () => {
    const img = await tryImg(DESIGN.cockpit.image);
    if (!img) return;
    const cockpitEl = document.getElementById("cockpit");
    if (!cockpitEl) return;
    const bg = document.createElement("img");
    bg.id = "cockpit-bg";
    bg.src = img.src;
    bg.alt = "";
    cockpitEl.prepend(bg);
    cockpitEl.style.background = "none";   // le PNG remplace le fond marron
    cockpitEl.style.borderTop = "none";
    applySizes();
  })();

  // re-applique les tailles si l'écran change de taille (rotation, etc.)
  const onResize = () => applySizes();
  window.addEventListener("resize", onResize);

  (async () => { await upgradeGauge("box-speed", DESIGN.compteurVitesse, (el) => { speedNeedleEl = el; }); })();
  (async () => { await upgradeGauge("box-wheel", DESIGN.volant, (el) => { wheelNeedleEl = el; }); })();
  (async () => {
    const cfg = DESIGN.boost;
    const [ech, pog] = await Promise.all([tryImg(cfg.echelle), tryImg(cfg.poignee)]);
    if (!ech || !pog) return;
    boostEl.style.background = `url(${cfg.echelle}) no-repeat center / 100% 100%`;
    boostEl.style.border = "none";
    // l'image de l'échelle ne doit PAS être rognée en pilule :
    boostEl.style.borderRadius = "0";
    boostEl.style.overflow = "hidden"; // la poignée reste DANS l'échelle (le fond
                                        // n'est plus rogné car borderRadius = 0)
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

  type Field = { label: string; get: () => number; set: (v: number) => void; step?: number };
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
      inp.step = String(f.step ?? 1);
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

  addSection("Fond du cockpit", [
    { label: "largeur", get: () => DESIGN.cockpit.largeur, set: v => DESIGN.cockpit.largeur = v },
    { label: "hauteur", get: () => DESIGN.cockpit.hauteur, set: v => DESIGN.cockpit.hauteur = v },
    { label: "position X", get: () => DESIGN.cockpit.position.x, set: v => DESIGN.cockpit.position.x = v },
    { label: "position Y", get: () => DESIGN.cockpit.position.y, set: v => DESIGN.cockpit.position.y = v },
    { label: "marge bateau (px)", get: () => DESIGN.cockpit.margeBateau, set: v => DESIGN.cockpit.margeBateau = v },
  ]);
  addSection("Compteur de vitesse", [
    { label: "largeur", get: () => DESIGN.compteurVitesse.largeur, set: v => DESIGN.compteurVitesse.largeur = v },
    { label: "hauteur", get: () => DESIGN.compteurVitesse.hauteur, set: v => DESIGN.compteurVitesse.hauteur = v },
    { label: "position X", get: () => DESIGN.compteurVitesse.position.x, set: v => DESIGN.compteurVitesse.position.x = v },
    { label: "position Y", get: () => DESIGN.compteurVitesse.position.y, set: v => DESIGN.compteurVitesse.position.y = v },
    { label: "aiguille largeur", get: () => DESIGN.compteurVitesse.aiguille.largeur, set: v => DESIGN.compteurVitesse.aiguille.largeur = v },
    { label: "aiguille hauteur", get: () => DESIGN.compteurVitesse.aiguille.hauteur, set: v => DESIGN.compteurVitesse.aiguille.hauteur = v },
    { label: "aiguille pivot X (%)", get: () => DESIGN.compteurVitesse.aiguille.pivotX, set: v => DESIGN.compteurVitesse.aiguille.pivotX = v },
    { label: "aiguille pivot Y (%)", get: () => DESIGN.compteurVitesse.aiguille.pivotY, set: v => DESIGN.compteurVitesse.aiguille.pivotY = v },
    { label: "angle min (°)", get: () => DESIGN.compteurVitesse.aiguille.angleMin, set: v => DESIGN.compteurVitesse.aiguille.angleMin = v },
    { label: "angle max (°)", get: () => DESIGN.compteurVitesse.aiguille.angleMax, set: v => DESIGN.compteurVitesse.aiguille.angleMax = v },
    { label: "vitesse max (px/s)", get: () => DESIGN.compteurVitesse.vitesseMax, set: v => DESIGN.compteurVitesse.vitesseMax = v },
    { label: "chiffre taille (px)", get: () => DESIGN.compteurVitesse.chiffre.taille, set: v => DESIGN.compteurVitesse.chiffre.taille = v },
    { label: "chiffre bas (%)", get: () => DESIGN.compteurVitesse.chiffre.bas, set: v => DESIGN.compteurVitesse.chiffre.bas = v },
    { label: "chiffre décalage X (px)", get: () => DESIGN.compteurVitesse.chiffre.x, set: v => DESIGN.compteurVitesse.chiffre.x = v },
  ]);
  addSection("Volant (gouvernail)", [
    { label: "largeur", get: () => DESIGN.volant.largeur, set: v => DESIGN.volant.largeur = v },
    { label: "hauteur", get: () => DESIGN.volant.hauteur, set: v => DESIGN.volant.hauteur = v },
    { label: "position X", get: () => DESIGN.volant.position.x, set: v => DESIGN.volant.position.x = v },
    { label: "position Y", get: () => DESIGN.volant.position.y, set: v => DESIGN.volant.position.y = v },
    { label: "aiguille largeur", get: () => DESIGN.volant.aiguille.largeur, set: v => DESIGN.volant.aiguille.largeur = v },
    { label: "aiguille hauteur", get: () => DESIGN.volant.aiguille.hauteur, set: v => DESIGN.volant.aiguille.hauteur = v },
    { label: "aiguille pivot X (%)", get: () => DESIGN.volant.aiguille.pivotX, set: v => DESIGN.volant.aiguille.pivotX = v },
    { label: "aiguille pivot Y (%)", get: () => DESIGN.volant.aiguille.pivotY, set: v => DESIGN.volant.aiguille.pivotY = v },
    { label: "orbite rayon (px)", get: () => DESIGN.volant.aiguille.rayon, set: v => DESIGN.volant.aiguille.rayon = v },
    { label: "angle min (°)", get: () => DESIGN.volant.aiguille.angleMin, set: v => DESIGN.volant.aiguille.angleMin = v },
    { label: "angle max (°)", get: () => DESIGN.volant.aiguille.angleMax, set: v => DESIGN.volant.aiguille.angleMax = v },
  ]);
  addSection("Boost (manche)", [
    { label: "échelle largeur", get: () => DESIGN.boost.largeur, set: v => DESIGN.boost.largeur = v },
    { label: "échelle hauteur", get: () => DESIGN.boost.hauteur, set: v => DESIGN.boost.hauteur = v },
    { label: "position X", get: () => DESIGN.boost.position.x, set: v => DESIGN.boost.position.x = v },
    { label: "position Y", get: () => DESIGN.boost.position.y, set: v => DESIGN.boost.position.y = v },
    { label: "poignée largeur", get: () => DESIGN.boost.poigneeLargeur, set: v => DESIGN.boost.poigneeLargeur = v },
    { label: "poignée hauteur", get: () => DESIGN.boost.poigneeHauteur, set: v => DESIGN.boost.poigneeHauteur = v },
    { label: "manche max (0..1)", get: () => DESIGN.boost.mancheMax, set: v => DESIGN.boost.mancheMax = v },
    { label: "poignée décalage X", get: () => DESIGN.boost.poigneeDecalageX, set: v => DESIGN.boost.poigneeDecalageX = v },
    { label: "poignée décalage Y (boost 0)", get: () => DESIGN.boost.poigneeDecalageY, set: v => DESIGN.boost.poigneeDecalageY = v },
  ]);
  addSection("Jauge d'énergie", [
    { label: "largeur", get: () => DESIGN.jauge.largeur, set: v => DESIGN.jauge.largeur = v },
    { label: "hauteur", get: () => DESIGN.jauge.hauteur, set: v => DESIGN.jauge.hauteur = v },
    { label: "position X", get: () => DESIGN.jauge.position.x, set: v => DESIGN.jauge.position.x = v },
    { label: "position Y", get: () => DESIGN.jauge.position.y, set: v => DESIGN.jauge.position.y = v },
    { label: "bordure épaisseur (px)", get: () => DESIGN.jauge.bordure.epaisseur, set: v => DESIGN.jauge.bordure.epaisseur = v },
    { label: "arrondi (px)", get: () => DESIGN.jauge.rayon, set: v => DESIGN.jauge.rayon = v },
  ]);
  addSection("Bordures de piste", [
    { label: "épaisseur (px)", get: () => DESIGN.bordures.epaisseur, set: v => DESIGN.bordures.epaisseur = v },
    { label: "repère largeur (px)", get: () => DESIGN.bordures.repereLargeur, set: v => DESIGN.bordures.repereLargeur = v },
    { label: "repère hauteur (px)", get: () => DESIGN.bordures.repereHauteur, set: v => DESIGN.bordures.repereHauteur = v },
  ]);
  addSection("Terrain", [
    { label: "cellule (px)", get: () => DESIGN.terrain.cellule, set: v => DESIGN.terrain.cellule = v },
  ]);
  const rebuildNoise = () => { grayAt = makeGrayLookup(st.seed, perlin ?? DEFAULT_NOISE); };
  addSection("Perlin (bruit du terrain)", [
    { label: "octaves", get: () => DESIGN.perlin.octaves, set: v => { DESIGN.perlin.octaves = Math.max(1, Math.round(v)); rebuildNoise(); } },
    { label: "fréquence", get: () => DESIGN.perlin.frequency, set: v => { DESIGN.perlin.frequency = v; rebuildNoise(); }, step: 0.05 },
    { label: "lacunarité", get: () => DESIGN.perlin.lacunarity, set: v => { DESIGN.perlin.lacunarity = v; rebuildNoise(); }, step: 0.1 },
    { label: "persistance", get: () => DESIGN.perlin.persistence, set: v => { DESIGN.perlin.persistence = v; rebuildNoise(); }, step: 0.1 },
  ]);
  addSection("Bateau", [
    { label: "largeur", get: () => DESIGN.bateau.largeur, set: v => DESIGN.bateau.largeur = v },
    { label: "hauteur", get: () => DESIGN.bateau.hauteur, set: v => DESIGN.bateau.hauteur = v },
    { label: "nom X (px)", get: () => DESIGN.bateau.nom.x, set: v => DESIGN.bateau.nom.x = v },
    { label: "nom Y (px)", get: () => DESIGN.bateau.nom.y, set: v => DESIGN.bateau.nom.y = v },
    { label: "nom taille (px)", get: () => DESIGN.bateau.nom.taille, set: v => DESIGN.bateau.nom.taille = v },
  ]);
  addSection("Ligne d'arrivée", [
    { label: "largeur (monde)", get: () => DESIGN.arrivee.largeur, set: v => DESIGN.arrivee.largeur = v },
    { label: "hauteur (monde)", get: () => DESIGN.arrivee.hauteur, set: v => DESIGN.arrivee.hauteur = v },
  ]);
  addSection("Boutons", [
    { label: "largeur", get: () => DESIGN.boutons.largeur, set: v => DESIGN.boutons.largeur = v },
    { label: "hauteur", get: () => DESIGN.boutons.hauteur, set: v => DESIGN.boutons.hauteur = v },
    { label: "bâbord position X", get: () => DESIGN.boutons.babordPosition.x, set: v => DESIGN.boutons.babordPosition.x = v },
    { label: "bâbord position Y", get: () => DESIGN.boutons.babordPosition.y, set: v => DESIGN.boutons.babordPosition.y = v },
    { label: "tribord position X", get: () => DESIGN.boutons.tribordPosition.x, set: v => DESIGN.boutons.tribordPosition.x = v },
    { label: "tribord position Y", get: () => DESIGN.boutons.tribordPosition.y, set: v => DESIGN.boutons.tribordPosition.y = v },
    { label: "frein position X", get: () => DESIGN.boutons.freinPosition.x, set: v => DESIGN.boutons.freinPosition.x = v },
    { label: "frein position Y", get: () => DESIGN.boutons.freinPosition.y, set: v => DESIGN.boutons.freinPosition.y = v },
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
  // touche B / bouton B : affiche les valeurs du collider à côté des bateaux.
  // Actif par défaut dans l'aperçu ?design.
  let debugBoats = new URLSearchParams(window.location.search).has("design");
  document.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
    if (e.key === "d" || e.key === "D") toggleEditor();
    if (e.key === "b" || e.key === "B") debugBoats = !debugBoats;
  });
  // bouton tactile (iPhone n'a pas de clavier) : même bascule
  document.getElementById("btn-debug")!.addEventListener("click", () => {
    debugBoats = !debugBoats;
    (document.getElementById("btn-debug") as HTMLElement).style.color =
      debugBoats ? "#4ade80" : "#fdba74";
  });

  // manche de boost (glissement vertical)
  let boostDrag = false;
  const setBoost = (clientY: number) => {
    const r = boostEl.getBoundingClientRect();
    // la manche est plafonnée à DESIGN.boost.mancheMax (la poignée ne va pas plus haut)
    input.boost = Math.max(0, Math.min(DESIGN.boost.mancheMax, 1 - (clientY - r.top) / r.height));
  };
  boostEl.addEventListener("pointerdown", (e) => { boostDrag = true; setBoost(e.clientY); });
  boostEl.addEventListener("pointermove", (e) => { if (boostDrag) setBoost(e.clientY); });
  window.addEventListener("pointerup", () => (boostDrag = false));

  // ---------- scène Phaser ----------
  class RaceScene extends Phaser.Scene {
    private terrain!: Phaser.GameObjects.Graphics;
    private borders!: Phaser.GameObjects.Graphics; // bords PAR-DESSUS les bateaux
    private boats = new Map<string, Phaser.GameObjects.Container>();
    private debugTexts = new Map<string, Phaser.GameObjects.Text>();
    private debugGfx!: Phaser.GameObjects.Graphics;
    private debugPairs!: Phaser.GameObjects.Text;
    private finishImg: Phaser.GameObjects.Image | null = null;
    private startLineImg: Phaser.GameObjects.Image | null = null;
    private gridGfx!: Phaser.GameObjects.Graphics; // empreintes des 16 places en course
    private reperes: Phaser.GameObjects.Image[] = [];
    private w = 0; private h = 0; private scaleF = 1;
    private hasBoatTexture = false;
    public viewShift = 0; // décalage caméra : 0 en grille (y=0 en bas), h-meScreenY en course
    public phase = "grid";
    private ghostLayer!: Phaser.GameObjects.Container;
    private slotZones: Phaser.GameObjects.Zone[] = [];
    private terrC1 = { r: 8, g: 47, b: 73 };
    private terrC2 = { r: 186, g: 230, b: 253 };

    /** Position Y écran du bateau "moi" : ancré à margeBateau px au-dessus du cockpit. */
    private meScreenY(): number {
      const cockpitEl = document.getElementById("cockpit");
      const cockpitH = cockpitEl ? cockpitEl.clientHeight : DESIGN.cockpit.hauteur * designScale();
      return this.h - cockpitH - DESIGN.cockpit.margeBateau * designScale();
    }

    preload() {
      this.load.image("boat", DESIGN.bateau.image);
      this.load.image("arrivee", DESIGN.arrivee.image);
      this.load.image("ligneDepart", DESIGN.depart.ligne);
      for (let i = 1; i <= 9; i++) {
        this.load.image("repere" + i, encodeURI(`repere piste_${i}.png`));
      }
    }

    create() {
      sceneRef = this;
      this.hasBoatTexture = this.textures.exists("boat");
      if (this.textures.exists("arrivee")) {
        this.finishImg = this.add.image(0, 0, "arrivee")
          .setOrigin(0.5, 0.5).setDepth(1).setVisible(false);
      }
      if (this.textures.exists("ligneDepart")) {
        this.startLineImg = this.add.image(0, 0, "ligneDepart")
          .setOrigin(0.5, 0.5).setDepth(1.5).setVisible(false);
      }
      this.gridGfx = this.add.graphics().setDepth(1.4);
      this.ghostLayer = this.add.container(0, 0).setDepth(0.9);
      for (let slot = 0; slot < SLOTS; slot++) {
        const z = this.add.zone(0, 0, 10, 10).setInteractive({ useHandCursor: true });
        z.on("pointerdown", () => {
          const players: any[] = Array.from((room.state as any).players.values());
          if (!players.some((p) => p.slot === slot)) room.send("takeSlot", slot);
        });
        this.slotZones.push(z);
      // clic direct sur le canvas en phase grille : prendre la place la plus proche
      this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
        if ((this as any).phase !== "grid") return;
        const st2 = room.state as any;
        const me2 = st2.players.get(room.sessionId);
        const wy = (this.h - this.viewShift - pointer.y) / this.scaleF + (me2 ? me2.y : 0);
        let best = -1, bd = 1e9;
        for (let slot = 0; slot < SLOTS; slot++) {
          const sp = slotPosMonde(slot);
          const d = Math.hypot(sp.x - pointer.x / this.scaleF, sp.y - wy);
          if (d < bd) { bd = d; best = slot; }
        }
        if (best >= 0 && bd < 130) {
          const players: any[] = Array.from(st2.players.values());
          if (!players.some((p) => p.slot === best)) room.send("takeSlot", best);
        }
      });
      }
      for (let i = 1; i <= 9; i++) {
        if (this.textures.exists("repere" + i)) {
          // un repère de CHAQUE côté de la piste
          this.reperes.push(this.add.image(0, 0, "repere" + i)
            .setOrigin(0.5, 0.5).setDepth(5).setVisible(false)); // bord gauche, au-dessus des bordures
          this.reperes.push(this.add.image(0, 0, "repere" + i)
            .setOrigin(0.5, 0.5).setDepth(5).setVisible(false)); // bord droit
        }
      }
      this.terrain = this.add.graphics();
      this.borders = this.add.graphics().setDepth(4); // au-dessus des bateaux (depth 2)
      this.debugGfx = this.add.graphics().setDepth(7); // debug collider (touche B)
      this.debugPairs = this.add.text(8, 40, "", {
        fontFamily: "monospace", fontSize: "11px", color: "#67e8f9",
        backgroundColor: "rgba(0,0,0,0.6)", padding: { x: 4, y: 2 },
      }).setDepth(7).setVisible(false); // distances entre bateaux (touche B)
      this.w = this.scale.width; this.h = this.scale.height;
      this.scaleF = this.w / WORLD_W;
      this.cameras.main.setBackgroundColor(DESIGN.terrain.couleurMin);
      const c1 = Phaser.Display.Color.HexStringToColor(DESIGN.terrain.couleurMin);
      const c2 = Phaser.Display.Color.HexStringToColor(DESIGN.terrain.couleurMax);
      this.terrC1 = { r: c1.red, g: c1.green, b: c1.blue };
      this.terrC2 = { r: c2.red, g: c2.green, b: c2.blue };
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
              .setDisplaySize(DESIGN.bateau.largeur * this.scaleF, DESIGN.bateau.hauteur * this.scaleF)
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
          const nom = DESIGN.bateau.nom, nf = designScale();
          const t = this.add.text(nom.x * nf, nom.y * nf, p.letters, {
            fontFamily: "monospace", fontSize: `${nom.taille * nf}px`, color: "#ffffff", fontStyle: "bold",
          }).setOrigin(0.5).setDepth(3);
          const c = this.add.container(0, 0, [visual, t]).setDepth(2);
          // position initiale exacte (évite un lerp depuis 0,0 à la création)
          const me = (room.state as any).players.get(room.sessionId);
          if (me) c.setPosition(p.x * this.scaleF, this.h - this.viewShift - (p.y - me.y) * this.scaleF);
          this.boats.set(p.sessionId, c);
        }
      }
    }

    update() {
      const st = room.state as any;
      const me = st.players.get(room.sessionId);
      if (!me) return;

      // ----- terrain (petites cellules, dégradé couleur selon le niveau de gris) -----
      const cell = Math.max(2, Math.round(DESIGN.terrain.cellule * designScale()));
      // le bateau "moi" est ancré à margeBateau px au-dessus du cockpit
      const meScreenY = this.h - this.viewShift; // ancre: bas d cran en grille (viewShift=0), meScreenY en course
      const cols = Math.ceil(this.w / cell);
      const rows = Math.ceil(this.h / cell) + 1;
      const g = this.terrain;
      g.clear();
      const offY = ((me.y * this.scaleF % cell) + cell) % cell;
      for (let r = -1; r < rows; r++) {
        const yTop = r * cell + offY;
        const nY = (meScreenY - (yTop + cell / 2)) / this.scaleF + me.y;
        for (let c = 0; c <= cols; c++) {
          const nX = (c * cell + cell / 2) / this.scaleF;
          const v = grayAt(nX, nY);
          // le niveau de gris (64..192) pilote la vitesse ; ici on le traduit en couleur
          const t = (v - GRAY_MIN) / (GRAY_MAX - GRAY_MIN);
          const r = this.terrC1.r + (this.terrC2.r - this.terrC1.r) * t;
          const gg = this.terrC1.g + (this.terrC2.g - this.terrC1.g) * t;
          const b = this.terrC1.b + (this.terrC2.b - this.terrC1.b) * t;
          g.fillStyle(Phaser.Display.Color.GetColor(r | 0, gg | 0, b | 0), 1);
          g.fillRect(c * cell, yTop, cell, cell);
        }
      }

      // ----- bords latéraux : trait marron en UNITÉS MONDE (BORDER_WORLD × scaleF), comme le bateau
      // et le collider — un seul système d'échelle pour tout le monde -----
      const bw = BORDER_WORLD * this.scaleF;
      const gb = this.borders;
      gb.clear();
      gb.fillStyle(Phaser.Display.Color.HexStringToColor(DESIGN.bordures.couleur).color, 1);
      gb.fillRect(0, 0, bw, this.h);
      gb.fillRect(this.w - bw, 0, bw, this.h);

      // ----- repères de piste sur les bordures (repere piste_N = N×10 % du parcours) -----
      const rl = DESIGN.bordures.repereLargeur * designScale();
      const rh = DESIGN.bordures.repereHauteur * designScale();
      this.reperes.forEach((im, idx) => {
        const i = (idx >> 1) + 1;          // repère N (10%..90%)
        const coteGauche = idx % 2 === 0;  // pair = bord gauche, impair = bord droit
        const sy = meScreenY - (st.distance * i / 10 - me.y) * this.scaleF;
        const visible = sy > -rh && sy < this.h + rh;
        im.setVisible(visible);
        if (visible) {
          im.setPosition(coteGauche ? bw / 2 : this.w - bw / 2, sy);
          im.setDisplaySize(rl, rh);
        }
      });

      // ----- ligne de départ + grille (restent visibles en course, défilent avec le monde) -----
      const sy0 = meScreenY - (DESIGN.depart.ligneY - me.y) * this.scaleF;
      if (this.startLineImg) {
        const visL = sy0 > -40 && sy0 < this.h + 40;
        this.startLineImg.setVisible(visL);
        if (visL) {
          this.startLineImg.setPosition(this.w / 2, sy0);
          this.startLineImg.setDisplaySize(DESIGN.depart.ligneLarg * this.scaleF, DESIGN.depart.ligneHaut * this.scaleF);
        }
      }
      // ----- empreintes de la grille de départ (fantômes bateau, comme en phase grille) -----
      const gg2 = this.gridGfx;
      gg2.clear();
      this.ghostLayer.removeAll(true);
      for (let slot = 0; slot < SLOTS; slot++) {
        const sp = slotPosMonde(slot);
        const px = sp.x * this.scaleF, py = meScreenY - (sp.y - me.y) * this.scaleF;
        const z = this.slotZones[slot];
        if (z) {
          const on = this.phase === "grid" && py > -120 && py < this.h + 120;
          z.setPosition(px, py);
          z.setSize((DESIGN.bateau.largeur + 12) * this.scaleF, (DESIGN.bateau.hauteur + 12) * this.scaleF);
          z.setActive(on);
        }
        if (py < -120 || py > this.h + 120) continue;
        if (this.hasBoatTexture) {
          this.ghostLayer.add(this.add.image(px, py, "boat")
            .setDisplaySize(DESIGN.bateau.largeur * this.scaleF, DESIGN.bateau.hauteur * this.scaleF)
            .setAlpha(0.18).setTint(0x9ca3af));
        } else {
          gg2.fillStyle(0x9ca3af, 0.18);
          gg2.fillEllipse(px, py, DESIGN.bateau.largeur * this.scaleF, DESIGN.bateau.hauteur * this.scaleF);
        }
      }

      // ----- ligne d'arrivée (DESIGN.arrivee, relu à chaque image) -----
      if (this.finishImg) {
        const syF = meScreenY - (st.distance - me.y) * this.scaleF;
        const visible = syF > -80 && syF < this.h + 80;
        this.finishImg.setVisible(visible);
        if (visible) {
          this.finishImg.setPosition(this.w / 2, syF);
          this.finishImg.setDisplaySize(
            DESIGN.arrivee.largeur * this.scaleF,
            DESIGN.arrivee.hauteur * this.scaleF);
        }
      }

      // ----- bateaux (interpolation douce vers la position serveur à 20 Hz) -----
      for (const [sid, c] of this.boats) {
        const p = st.players.get(sid);
        if (!p) continue;
        const tx = p.x * this.scaleF;
        const ty = meScreenY - (p.y - me.y) * this.scaleF;
        const margin = 120;
        const visible = ty > -margin && ty < this.h + margin;
        c.setVisible(visible && !(this.phase === "grid" && !p.validated)); // en grille, seuls les validés apparaissent
        if (visible) {
          if (sid === room.sessionId) {
            // mon bateau : position serveur exacte (contact bordure franc, comme en ?design)
            c.x = tx;
            c.y = ty;
          } else {
            // autres bateaux : lissage vers la position serveur (réduit le retard visuel)
            c.x += (tx - c.x) * 0.5;
            c.y += (ty - c.y) * 0.5;
          }
          c.setRotation(Phaser.Math.DegToRad(p.angle));
          // debug (touche B) : collider + test de bordure, comme RaceRoom.ts:173-179
          let dbg = this.debugTexts.get(sid);
          if (debugBoats) {
            if (!dbg) {
              dbg = this.add.text(0, 0, "", {
                fontFamily: "monospace", fontSize: "11px", color: "#fbbf24",
                backgroundColor: "rgba(0,0,0,0.6)", padding: { x: 4, y: 2 },
              }).setDepth(6);
              this.debugTexts.set(sid, dbg);
            }
            // taux de recharge = somme des wakeGain des autres leaders (idem serveur)
            let gain = 0;
            for (const [oid, o] of st.players) {
              if (oid === sid || o.finished >= 0) continue;
              gain += wakeGain(o.y, o.x, o.angle, o.speed, p.y, p.x, p.angle);
            }
            gain = Math.min(1, Math.max(0, gain));
            // distances vers le bateau le plus proche (debug aspiration)
            let bd = Infinity, bx = 0, by = 0;
            for (const [oid, o] of st.players) {
              if (oid === sid || o.finished >= 0) continue;
              const dd = Math.hypot(o.x - p.x, o.y - p.y);
              if (dd < bd) { bd = dd; bx = o.x - p.x; by = o.y - p.y; }
            }
            const dXu = bd === Infinity ? 0 : bx / 50;          // UNIT = 50
            const dYu = bd === Infinity ? 0 : (by - 100) / 50;   // BOAT_STERN = 100
            dbg.setText(
              `x=${p.x.toFixed(1)} y=${p.y.toFixed(1)} COLFIX2\n` +
              `dist=${bd.toFixed(0)} dX=${dXu.toFixed(2)} dY=${dYu.toFixed(2)}\n` +
              `recharge=${(gain * GAIN_MAX).toFixed(0)} u/s (${(gain * 100).toFixed(0)}%)`);
            dbg.setPosition(tx + 60, ty - 50);
            dbg.setVisible(true);
          } else if (dbg) dbg.setVisible(false);
        }
      }

      // ----- debug (B) : dessine le collider de chaque bateau + les limites de bordure -----
      const dbgG = this.debugGfx;
      dbgG.clear();
      if (debugBoats) {
        for (const [sid] of this.boats) {
          const p = st.players.get(sid);
          if (!p) continue;
          const tx = p.x * this.scaleF, ty = meScreenY - (p.y - me.y) * this.scaleF;
          const a = (p.angle * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
          dbgG.lineStyle(1, 0xfbbf24, 0.9);
          dbgG.beginPath();
          COLLIDER_SCALED.forEach(([px, py], i) => {
            const rx = (px * ca + py * sa) * this.scaleF + tx;
            const ry = (px * sa - py * ca) * this.scaleF + ty;
            if (i === 0) dbgG.moveTo(rx, ry); else dbgG.lineTo(rx, ry);
          });
          dbgG.closePath();
          dbgG.strokePath();
          // limites de bordure pour cet angle (lignes vertes)
          const lim = borderLimit(p.angle) * this.scaleF;
          dbgG.lineStyle(1, 0x4ade80, 0.9);
          dbgG.lineBetween(lim, 0, lim, this.h);
          dbgG.lineBetween(this.w - lim, 0, this.w - lim, this.h);
        }
      }

      // ----- debug (B) : distances entre bateaux (gap < 0 = chevauchement) -----
      if (debugBoats) {
        const all = [...st.players.values()];
        const lines: string[] = [];
        for (let i = 0; i < all.length; i++) {
          for (let j = i + 1; j < all.length; j++) {
            const a = all[i], b = all[j];
            const dx = b.x - a.x, dy = b.y - a.y;
            const hit = boatsOverlap(a.x, a.y, a.angle, b.x, b.y, b.angle);
            lines.push(`${a.letters}-${b.letters}: d=${Math.hypot(dx, dy).toFixed(0)}` +
              (hit ? ` MTV=(${hit.pushX.toFixed(1)},${hit.pushY.toFixed(1)}) CONTACT` : " libre"));
          }
        }
        this.debugPairs.setText(lines.length ? lines.join("\n") : "un seul bateau");
        this.debugPairs.setVisible(true);
      } else this.debugPairs.setVisible(false);

      // ----- HUD -----
      const progress = Math.min(1, me.y / st.distance);
      document.getElementById("hud-progress")!.style.width = `${progress * 100}%`;
      document.getElementById("hud-dist")!.textContent = `${Math.round(progress * 100)}%`;
      document.getElementById("hud-time")!.textContent = `${st.raceTime.toFixed(1)}s`;
      const eEl = document.getElementById("hud-energy");
      if (eEl) eEl.style.width = `${(me.energy / ENERGY_MAX) * 100}%`; // remplissage gauche → droite

      const speedPct = Math.min(1, me.speed / DESIGN.compteurVitesse.vitesseMax);
      const sc = DESIGN.compteurVitesse.aiguille;
      const speedAngle = sc.angleMin + speedPct * (sc.angleMax - sc.angleMin);
      if (speedNeedleEl instanceof HTMLImageElement) {
        speedNeedleEl.style.transform = `translate(-50%,-50%) rotate(${speedAngle}deg)`;
      } else {
        speedNeedleEl.setAttribute("transform",
          `rotate(${sc.angleMin + speedPct * (sc.angleMax - sc.angleMin)} 50 50)`);
      }
      speedTxtEl.textContent = String(Math.round(me.speed));

      const wc = DESIGN.volant.aiguille;
      const wheelAngle = wc.angleMin + ((me.rudder + 30) / 60) * (wc.angleMax - wc.angleMin);
      if (wheelNeedleEl instanceof HTMLImageElement) {
        // position ORBITALE : la poignée circule sur un cercle de rayon `rayon`
        // autour du centre du volant, et pointe vers l'extérieur du cercle
        const box = document.getElementById("box-wheel");
        if (box) {
          const r = wc.rayon * designScale();
          const rad = (wheelAngle * Math.PI) / 180;
          const px = box.clientWidth / 2 + r * Math.sin(rad);
          const py = box.clientHeight / 2 - r * Math.cos(rad);
          wheelNeedleEl.style.left = px + "px";
          wheelNeedleEl.style.top = py + "px";
        }
        wheelNeedleEl.style.transform = `translate(-50%,-50%) rotate(${wheelAngle}deg)`;
      } else {
        wheelNeedleEl.setAttribute("transform", `rotate(${me.rudder} 50 50)`);
      }
      const lblR = document.getElementById("lbl-rudder");
      if (lblR) lblR.textContent = `SAFRAN ${Math.round(me.rudder)}° · CAP ${Math.round(me.angle)}°`;
      const lblB = document.getElementById("lbl-brake");
      if (lblB) lblB.style.color = input.brake ? "#ef4444" : "#57534e";
      document.getElementById("boost-fill")!.style.height = `${input.boost * 100}%`;
      {
        const f = designScale();
        document.getElementById("boost-knob")!.style.bottom =
          `calc(${input.boost * 100}% - ${DESIGN.boost.poigneeHauteur * f / 2}px + ${DESIGN.boost.poigneeDecalageY * f}px)`;
      }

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
    window.removeEventListener("resize", onResize);
    game.destroy(true);
    panel.remove();
  };
}

// =====================================================================
//  🚦 GRILLE DE DÉPART — scène dédiée, SANS cockpit :
//  terrain + ligne de départ + 16 places cliquables + bateaux/noms
//  des places validées (visibles de tous). Boutons : valider sa place,
//  et pour le Capitaine lancer la course quand tout est validé.
// =====================================================================
export function mountGrid(app: HTMLElement, room: NetRoom) {
  const st = room.state as any;
  const grayAt = makeGrayLookup(st.seed); // mêmes constantes que le serveur
  const slotPos = slotPosMonde;


  app.innerHTML = `
    <div id="race">
      <div id="race-canvas"></div>
      <div class="grid-overlay">
        <div class="panel" style="margin:10px;padding:10px 14px;text-align:center;background:rgba(41,32,24,0.55);backdrop-filter:blur(4px)">
          <b style="color:var(--orange-light)">🚦 Grille de départ</b>
          <p class="hint" id="grid-hint">Touchez une place libre pour vous positionner</p>
          <p class="hint" id="grid-status"></p>
          <button class="btn" id="btn-validate" disabled>✓ Valider ma place</button>
          <button class="btn" id="btn-launch" style="display:none">▶ Lancer la course</button>
        </div>
        <div id="grid-countdown" style="display:none;font:bold 64px monospace;color:#fdba74;text-align:center;text-shadow:0 2px 8px #000"></div>
      </div>
      <div class="cockpit" id="cockpit" style="opacity:0;transition:opacity .9s;position:absolute;left:0;right:0;bottom:0;height:${DESIGN.cockpit.hauteur * designScale()}px;background:rgba(41,32,24,0.92)"></div>
    </div>`;
  const canvasHost = document.getElementById("race-canvas")!;
  document.getElementById("btn-validate")!.addEventListener("click", () => room.send("validateSlot"));
  document.getElementById("btn-launch")!.addEventListener("click", () => room.send("startRace"));

  class GridScene extends Phaser.Scene {
    private gfx!: Phaser.GameObjects.Graphics;
    private slotGfx!: Phaser.GameObjects.Graphics;
    private ghostLayer!: Phaser.GameObjects.Container; // empreintes de bateaux
    private boatsLayer!: Phaser.GameObjects.Container;
    private slotZones: Phaser.GameObjects.Zone[] = [];
    private transitionStarted = false;
    private cdTimer: any = null;
    private w = 0; private h = 0; private scaleF = 1;
    private terrC1 = { r: 8, g: 47, b: 73 };
    private terrC2 = { r: 186, g: 230, b: 253 };

    preload() {
      this.load.image("boat", DESIGN.bateau.image);
      this.load.image("ligneDepart", DESIGN.depart.ligne);
    }

    create() {
      this.w = this.scale.width; this.h = this.scale.height;
      this.scaleF = this.w / WORLD_W;
      this.cameras.main.setBackgroundColor(DESIGN.terrain.couleurMin);
      const c1 = Phaser.Display.Color.HexStringToColor(DESIGN.terrain.couleurMin);
      const c2 = Phaser.Display.Color.HexStringToColor(DESIGN.terrain.couleurMax);
      this.terrC1 = { r: c1.red, g: c1.green, b: c1.blue };
      this.terrC2 = { r: c2.red, g: c2.green, b: c2.blue };
      this.gfx = this.add.graphics();
      this.slotGfx = this.add.graphics().setDepth(1.5);  // repli ellipses + ligne de départ AU-DESSUS des empreintes
      this.ghostLayer = this.add.container(0, 0).setDepth(0.9); // empreintes
      this.boatsLayer = this.add.container(0, 0).setDepth(2);
      this.drawTerrain();
      // ligne de départ (image) + grille (image juste en-dessous), repli = damier vectoriel
      if (this.textures.exists("ligneDepart")) {
        this.add.image(this.w / 2, this.gridLayout().lineY, "ligneDepart")
          .setOrigin(0.5, 0.5).setDepth(1.6)
          .setDisplaySize(DESIGN.depart.ligneLarg * this.scaleF, DESIGN.depart.ligneHaut * this.scaleF);
      } else this.drawStartLine();
      this.drawSlots();
      room.onStateChange(() => {
        this.drawSlots(); this.syncBoats(); this.updateOverlay();
        // transition fluide grille -> course : la camera remonte (scrollY), le cockpit apparait en fondu
        const phase = (room.state as any).phase;
        if (phase === "countdown" && !this.transitionStarted) {
          this.transitionStarted = true;
          const cd = document.getElementById("grid-countdown")!;
          cd.style.display = "block";
          (document.getElementById("cockpit") as HTMLElement).style.opacity = "1";
          const camShift = (DESIGN.cockpit.hauteur + DESIGN.cockpit.margeBateau) * designScale();
          this.tweens.add({
            targets: { v: 0 }, v: camShift, duration: 900, ease: "Cubic.easeInOut",
            onUpdate: (tw) => this.cameras.main.setScroll(0, (tw.targets[0] as any).v),
          });
          const tickCd = () => { cd.textContent = `${Math.max(1, Math.ceil((room.state as any).countdown))}`; };
          tickCd();
          this.cdTimer = setInterval(tickCd, 100);
          this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => clearInterval(this.cdTimer));
        }
      });
      this.syncBoats();
      this.updateOverlay();
    }

    private sx(wx: number) { return wx * this.scaleF; }
    // Ancrage grille : monde y=0 en bas de l�cran ; la course le remonte à meScreenY (décalage caméra)
    private anchorY() { return this.h; } // en grille, monde y=0 est tout en bas ; à la course il passe à meScreenY (décalage caméra)
    private sy(wy: number) { return this.anchorY() - wy * this.scaleF; }

    // ----- éléments de grille fixés EN BAS de l'écran (px écran), le terrain garde l'ancrage course -----
    private gridLayout() {
      const bw = DESIGN.bateau.largeur * this.scaleF;
      const bh = DESIGN.bateau.hauteur * this.scaleF;
      const lh = DESIGN.depart.ligneHaut * this.scaleF;
      const NB_ROWS = 2; // SLOTS / 8
      // places en bas de l'écran, ligne de départ DEVANT la grille (au-dessus de la rangée avant)
      const rowY = (row: number) => this.h - 8 - bh / 2 - row * (bh + 8);
      const lineY = rowY(NB_ROWS - 1) - bh / 2 - lh / 2 - 6;
      return { bw, bh, lineY, rowY };
    }
    private slotScreenPos(slot: number) {
      const { bw, bh, rowY } = this.gridLayout();
      return { x: (slot % 8 + 0.5) * (this.w / 8), y: rowY(Math.floor(slot / 8)), bw, bh };
    }
    private drawTerrain() {
      const cell = Math.max(2, Math.round(DESIGN.terrain.cellule * designScale()));
      const g = this.gfx;
      const aY = this.anchorY();
      const cols = Math.ceil(this.w / cell);
      for (let yPx = 0; yPx < this.h + cell; yPx += cell) {
        const wy = (aY - (yPx + cell / 2)) / this.scaleF;
        for (let c = 0; c <= cols; c++) {
          const wx = (c * cell + cell / 2) / this.scaleF;
          const v = grayAt(wx, wy);
          const t = (v - GRAY_MIN) / (GRAY_MAX - GRAY_MIN);
          const rr = this.terrC1.r + (this.terrC2.r - this.terrC1.r) * t;
          const gg = this.terrC1.g + (this.terrC2.g - this.terrC1.g) * t;
          const bb = this.terrC1.b + (this.terrC2.b - this.terrC1.b) * t;
          g.fillStyle(Phaser.Display.Color.GetColor(rr | 0, gg | 0, bb | 0), 1);
          g.fillRect(c * cell, yPx, cell, cell);
        }
      }
    }

    /** Ligne de départ en damier, derrière la première ligne de places. */
    private drawStartLine() {
      const g = this.slotGfx;
      const yPx = this.gridLayout().lineY - DESIGN.depart.ligneHaut * this.scaleF / 2, hh = DESIGN.depart.ligneHaut * this.scaleF, step = 40 * this.scaleF;
      for (let x = 0, i = 0; x < this.w; x += step, i++) {
        g.fillStyle(i % 2 === 0 ? 0xffffff : 0x1c1917, 1);
        g.fillRect(x, yPx, step, hh);
      }
    }

    private drawSlots() {
      const g = this.slotGfx;
      g.clear();
      this.ghostLayer.removeAll(true);
      this.slotZones.forEach((z) => z.destroy());
      this.slotZones = [];
      const players: any[] = Array.from((room.state as any).players.values());
      for (let slot = 0; slot < SLOTS; slot++) {
        const { x: px, y: py } = this.slotScreenPos(slot);
        // zone cliquable (taille du bateau en monde + marge, × scaleF)
        const w = (DESIGN.bateau.largeur + 12) * this.scaleF, h = (DESIGN.bateau.hauteur + 12) * this.scaleF;
        const owner = players.find((p) => p.slot === slot);
        const mine = owner?.sessionId === room.sessionId;
        // empreinte de bateau gris clair : le vrai bateau viendra se superposer (validé)
        if (this.textures.exists("boat")) {
          this.ghostLayer.add(this.add.image(px, py, "boat")
            .setDisplaySize(DESIGN.bateau.largeur * this.scaleF, DESIGN.bateau.hauteur * this.scaleF)
            .setAlpha(mine ? 0.35 : owner ? 0.15 : 0.18)
            .setTint(mine ? 0x4ade80 : owner ? 0xfbbf24 : 0x9ca3af)); // gris clair par défaut
        } else {
          g.fillStyle(0x9ca3af, 0.2); // repli vectoriel
          g.fillEllipse(px, py, DESIGN.bateau.largeur * this.scaleF, DESIGN.bateau.hauteur * this.scaleF);
        }
        const z = this.add.zone(px, py, w, h).setInteractive({ useHandCursor: true });
        z.on("pointerdown", () => { if (!owner) room.send("takeSlot", slot); });
        this.slotZones.push(z);
      }
    }

    /** Bateaux + noms (3 lettres) sur les places VALIDÉES, visibles de tous. */
    private syncBoats() {
      this.boatsLayer.removeAll(true);
      const players: any[] = Array.from((room.state as any).players.values());
      for (const p of players) {
        if (p.slot < 0 || !p.validated) continue;
        const { x, y } = this.slotScreenPos(p.slot);
        const c = this.add.container(x, y);
        if (this.textures.exists("boat")) {
          // même taille que la course : monde × scaleF
          c.add(this.add.image(0, 0, "boat")
            .setDisplaySize(DESIGN.bateau.largeur * this.scaleF, DESIGN.bateau.hauteur * this.scaleF)
            .setTint(Phaser.Display.Color.HexStringToColor(playerColors[p.colorIndex % 8]).color));
        }
        // nom DANS le bateau (décalage réglable via DESIGN.bateau.nom, px réf. 402)
        const nf = designScale();
        c.add(this.add.text(
          DESIGN.bateau.nom.x * nf, DESIGN.bateau.nom.y * nf, p.letters, {
            fontFamily: "monospace", fontSize: `${DESIGN.bateau.nom.taille * designScale()}px`,
            color: "#ffffff", fontStyle: "bold",
          }).setOrigin(0.5));
        this.boatsLayer.add(c);
      }
    }

    private updateOverlay() {
      const players: any[] = Array.from((room.state as any).players.values());
      const me = (room.state as any).players.get(room.sessionId);
      const v = document.getElementById("btn-validate") as HTMLButtonElement;
      const l = document.getElementById("btn-launch") as HTMLButtonElement;
      const status = document.getElementById("grid-status")!;
      const hint = document.getElementById("grid-hint")!;
      if (me) {
        v.disabled = me.slot < 0 || me.validated;
        v.textContent = me.validated ? "✓ Place validée" : "✓ Valider ma place";
        hint.textContent = me.slot < 0 ? "Touchez une place libre pour vous positionner"
          : me.validated ? "Place validée, en attente des autres…" : "Place choisie — validez-la !";
      }
      const nVal = players.filter((p) => p.validated).length;
      status.textContent = `${nVal}/${players.length} places validées`;
      const all = players.length > 0 && players.every((p) => p.slot >= 0 && p.validated);
      if (me?.isCaptain) {
        l.style.display = "";
        l.disabled = !all;
        l.textContent = all ? "▶ Lancer la course" : "En attente de toutes les validations…";
      } else {
        l.style.display = "none";
      }
    }
  }

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: canvasHost,
    width: document.getElementById("race")!.clientWidth,
    height: document.getElementById("race")!.clientHeight,
    backgroundColor: DESIGN.terrain.couleurMin,
    scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.NO_CENTER },
    scene: GridScene,
  });

  return () => game.destroy(true);
}

// =====================================================================
//  🎨 MODE APERÇU DESIGN — ouvert avec ?design dans l'URL
//  ------------------------------------------------------------------
//  Monte le cockpit de course SANS serveur : une fausse salle simule
//  un bateau en local (les boutons/volant/boost répondent vraiment).
//  Chaque sauvegarde de race.ts recharge la page (HMR Vite) :
//  le résultat visuel est immédiat, sur PC comme sur téléphone.
//  Ex. : http://localhost:5173/?design   ou   http://192.168.1.16:5173/?design
// =====================================================================
export function mountDesignPreview(app: HTMLElement) {
  // fausse salle compatible avec l'interface Colyseus utilisée par mountRace
  const me = {
    sessionId: "preview", name: "Aperçu", letters: "DES", colorIndex: 0,
    slot: 0, x: WORLD_W / 2, y: 0, angle: 0, rudder: 0, speed: 0,
    energy: ENERGY_MAX * 0.4, finished: -1, brake: false, boost: 0, isCaptain: true,
  };
  const state = {
    seed: 20240607, code: "0000", phase: "race", countdown: 0,
    distance: 5000, avgSpeed: 25, raceTime: 0,
    players: new Map<string, any>([["preview", me]]),
    ranking: [] as string[],
  };
  const input = { port: false, star: false, brake: false, boost: 0 };
  const room = {
    sessionId: "preview",
    state,
    send: (type: string, msg: any) => { if (type === "input") Object.assign(input, msg); },
    onStateChange: (_cb: () => void) => {},
    onLeave: (_cb: () => void) => {},
  };

  const cleanup = mountRace(app, room as unknown as NetRoom, DESIGN.perlin); // aperçu : bruit réglable avec D

  // petite simulation locale (mêmes constantes que le serveur)
  const grayAt = makeGrayLookup(state.seed);
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    state.raceTime += dt;
    if (input.port && !input.star) me.rudder = Math.max(-RUDDER_MAX, me.rudder - RUDDER_SPEED * dt);
    else if (input.star && !input.port) me.rudder = Math.min(RUDDER_MAX, me.rudder + RUDDER_SPEED * dt);
    me.angle = Math.max(-BOAT_MAX_ANGLE, Math.min(BOAT_MAX_ANGLE, me.angle + me.rudder * RUDDER_TURN_GAIN * dt));
    const gray = grayAt(me.x, me.y + SPEED_SAMPLE_DY); // échantillon au centre du bateau
    const vT = terrainSpeed(gray, state.avgSpeed);
    // vitesse persistante avec inertie (identique au serveur)
    let v = input.brake ? me.speed
      : me.speed > 0 ? me.speed + (vT - me.speed) * Math.min(1, 3 * dt) : vT;
    const used = Math.min(me.energy, input.boost * CONSUME_MAX * dt);
    me.energy -= used;
    const boostPower = dt > 0 ? (used / dt) / CONSUME_MAX * BOOST_POWER_MAX : 0;
    if (boostPower > 0) v = boostedSpeed(boostPower, v);
    if (input.brake) v = brakeSpeed(v, dt); // frein cumulatif, identique au serveur
    me.speed = v;
    me.y += v * dt;
    // déplacement X clampé entre les limites de bordure (idem serveur)
    const lim = borderLimit(me.angle);
    const s = Math.sin((me.angle * Math.PI) / 180);
    const nx = me.x + v * dt * s;
    if (s > 0) me.x = Math.min(nx, WORLD_W - lim);
    else if (s < 0) me.x = Math.max(nx, lim);
    me.x = clampBoatX(me.x, me.angle);
    // jauge d'énergie visible en aperçu : oscillation lente quand on ne booste pas
    if (input.boost > 0) me.energy = Math.min(ENERGY_MAX, me.energy + 250 * dt);
    else me.energy = Math.max(0, Math.min(ENERGY_MAX,
      ENERGY_MAX * (0.55 + 0.45 * Math.sin(state.raceTime * 0.7))));
    if (me.y >= state.distance) { me.y = 0; state.raceTime = 0; } // boucle infinie
  }, 50);

  const badge = document.createElement("div");
  badge.textContent = "🎨 MODE DESIGN — éditez DESIGN dans race.ts : chaque sauvegarde recharge la page";
  badge.style.cssText =
    "position:fixed;right:8px;top:8px;z-index:60;background:rgba(15,10,5,.85);color:#fdba74;" +
    "border:1px solid #9a3412;border-radius:8px;padding:4px 8px;font:11px monospace;" +
    "pointer-events:none;max-width:52vw;text-align:right";
  document.body.appendChild(badge);

  return () => { clearInterval(timer); badge.remove(); cleanup(); };
}
