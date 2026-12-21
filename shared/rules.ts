// ============================================================
// ChampDeCourse — Règles du jeu partagées serveur/client
// Ce fichier est utilisé par le serveur ET le client :
// les deux doivent calculer exactement la même chose.
// ============================================================

export const WORLD_W = 800;        // largeur du monde en px (le client met à l'échelle)
export const UNIT = 50;            // 1 unité = 50 px ; longueur d'un bateau = 2 unités
export const BORDER_WORLD = 24;    // bordure en px MONDE = DESIGN.bordures.epaisseur (15) × 800/402 ≈ 29,9
export const BOAT_HALF_W = 25;     // demi-largeur du bateau en px MONDE (DESIGN.bateau.largeur 50 / 2)
export const BOAT_HALF_H = 50;     // demi-longueur du bateau en px MONDE (DESIGN.bateau.hauteur 100 / 2)
export const SPEED_SAMPLE_DY = 0; // échantillon de vitesse : 0 = centre du bateau (p.y), + = vers l'avant

// Collider du bateau = enveloppe convexe extraite de boat.png (px MONDE, centré sur le bateau, proue vers -y)
export const BOAT_COLLIDER: Array<[number, number]> = [
  [-11, -97], [-30, -90], [-46, -70], [-50, -35], [-47, 4], [-37, 55], [-28, 73], [-13, 95], [0, 99], [13, 95],
  [28, 73], [37, 55], [47, 4], [50, -35], [46, -70], [30, -90], [11, -97],
];

/*export const BOAT_COLLIDER: Array<[number, number]> = [
  [-48, 6], [-44, -20], [-32, -64], [-10, -96], [6, -98], [18, -88], [32, -62],
  [38, -46], [44, -18], [48, 10], [46, 60], [38, 78], [16, 96], [-10, 98], [-28, 90], [-46, 66], [-48, 58],
];*/

export const COLLIDER_MARGIN = 0; // marge du collider (px MONDE) : assez pour l'impact visuel,
// mais < 100 px (écart des cases) pour ne PAS collider au départ entre voisins de grille
// le contact visuel des bateaux précède légèrement l'impact (quelques px)

// Le PNG a la proue en HAUT de l'image ; à l'écran le haut = +y monde (la course avance vers le haut).
// Le collider extrait a la proue vers -y → on inverse le y pour l'aligner sur le sprite.
export const COLLIDER_SCALED: Array<[number, number]> = BOAT_COLLIDER.map(([x, y]) => {
  const yy = -y;
  const r = Math.hypot(x, yy) || 1;
  return [x * (r + COLLIDER_MARGIN) / r, yy * (r + COLLIDER_MARGIN) / r];
});

/** Extension horizontale exacte du collider tourné de angleDeg (demi-largeur monde). */
export function boatHalfExtentX(angleDeg: number): number {
  const a = (angleDeg * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  let m = 0;
  for (const [x, y] of COLLIDER_SCALED) {
    const rx = x * c - y * s;
    if (Math.abs(rx) > m) m = Math.abs(rx);
  }
  return m;
}

/** Extension verticale exacte du collider tourné (demi-longueur monde). */
export function boatHalfExtentY(angleDeg: number): number {
  const a = (angleDeg * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  let m = 0;
  for (const [x, y] of COLLIDER_SCALED) {
    const ry = x * s + y * c;
    if (Math.abs(ry) > m) m = Math.abs(ry);
  }
  return m;
}

/** Polygone du collider tourné de angDeg et translaté au centre (cx, cy), en coordonnées MONDE. */
function colliderWorld(cx: number, cy: number, angDeg: number): Array<[number, number]> {
  const a = (angDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return COLLIDER_SCALED.map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
}

/**
 * Test de chevauchement par SAT (théorème des axes séparateurs) entre deux bateaux
 * (colliders polygonaux convexes tournés). On projette les deux polygones sur la normale
 * de CHAQUE arête des deux polygones : si un seul axe sépare les projections, pas de collision.
 * Sinon renvoie le MTV (vecteur de pénétration minimale) : a reçoit -push, b reçoit +push.
 */
export function boatsOverlap(
  ax: number, ay: number, aAng: number,
  bx: number, by: number, bAng: number
): { pushX: number; pushY: number } | null {
  const A = colliderWorld(ax, ay, aAng);
  const B = colliderWorld(bx, by, bAng);
  let minOverlap = Infinity, mtvX = 0, mtvY = 0;
  for (const P of [A, B]) {
    for (let i = 0; i < P.length; i++) {
      const [x1, y1] = P[i], [x2, y2] = P[(i + 1) % P.length];
      // normale unitaire de l'arête = axe testé
      let nx = -(y2 - y1), ny = x2 - x1;
      const len = Math.hypot(nx, ny) || 1;
      nx /= len; ny /= len;
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (const [x, y] of A) { const d = x * nx + y * ny; if (d < minA) minA = d; if (d > maxA) maxA = d; }
      for (const [x, y] of B) { const d = x * nx + y * ny; if (d < minB) minB = d; if (d > maxB) maxB = d; }
      if (maxA < minB || maxB < minA) return null; // axe séparateur trouvé → pas de collision
      const overlap = Math.min(maxA - minB, maxB - minA);
      if (overlap < minOverlap) {
        minOverlap = overlap;
        // orienter le MTV de A vers B
        const dir = ((minA + maxA) / 2) <= ((minB + maxB) / 2) ? 1 : -1;
        mtvX = nx * overlap * dir;
        mtvY = ny * overlap * dir;
      }
    }
  }
  return { pushX: mtvX, pushY: mtvY };
}

export const BOAT_STERN = 100; // distance centre → poupe du bateau (px MONDE, bateau visuel 100×200 monde)

/** Gain d'aspiration du bateau p derrière le leader : sillage mesuré depuis la POUPE du leader. */
export function wakeGain(
  leadY: number, leadX: number, leadAngle: number, leadSpeed: number,
  pY: number, pX: number, pAngle: number
): number {
  const dY = (leadY - BOAT_STERN - pY) / UNIT; // dY = 0 à la poupe du leader
  const dX = (leadX - pX) / UNIT;
  return aspirationGain(dY, dX, leadAngle - pAngle, leadSpeed);
}

/**
 * Position X valide : le bateau (collider réel, tourné de angleDeg) reste bloqué
 * par les bordures — plus de chevauchement visuel avec la bordure.
 */
export function clampBoatX(x: number, angleDeg: number): number {
  const m = BORDER_WORLD + boatHalfExtentX(angleDeg);
  return Math.max(m, Math.min(WORLD_W - m, x));
}


export const ENERGY_MAX = 4000;   // jauge d'énergie
export const GAIN_MAX = 1000;      // récupération max par aspiration (unités/s)
export const CONSUME_MAX = 1000;   // consommation max du boost (unités/s à manche 100 %)
export const BOOST_POWER_MAX = 2500; // contribution énergie dans v = sqrt(E + v_terrain²)
export const BRAKE_RATE = 0.2;     // frein : -20 % de vitesse par seconde
export const RUDDER_MAX = 30;      // angle max du safran (degrés)
export const RUDDER_SPEED = 20;    // vitesse de débattement du safran (degrés/s) — lent = maniable
export const RUDDER_TURN_GAIN = 0.5; // cap += safran × gain par seconde
export const BOAT_MAX_ANGLE = 50;  // cap du bateau limité à ±50°
export const ASPIRATION_DY_MAX = 4; // aspiration nulle au-delà de dY = 4
export const V_MAX_ASPI = 60;      // Vmax du facteur vitesse d'aspiration (px/s)
export const MAX_PLAYERS = 8;
export const SLOTS = 16;           // grille de départ : 2 lignes de 8 places
export const GRAY_MIN = 64;        // niveau de gris plancher
export const GRAY_MAX = 192;       // niveau de gris plafond (ratio de vitesse max 3)
// --- paramètres du bruit de Perlin (fBm) — valeurs arrêtées (synchro DESIGN.perlin) ---
export const NOISE_OCTAVES = 4;         // nombre d'octaves
export const NOISE_FREQUENCY = 1 / 200; // fréquence de base (échelle : 200 px MONDE)
export const NOISE_LACUNARITY = 0.8;   // fréquence × 0.8 à chaque octave
export const NOISE_PERSISTENCE = 0.8;  // amplitude × 0.8 à chaque octave

// ------------------------------------------------------------
// Bruit de Perlin déterministe (value noise, 3 octaves).
// Le même "seed" donne exactement le même terrain partout.
// ------------------------------------------------------------
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type NoiseParams = {
  octaves: number; frequency: number; lacunarity: number; persistence: number;
};
export const DEFAULT_NOISE: NoiseParams = {
  octaves: NOISE_OCTAVES, frequency: NOISE_FREQUENCY,
  lacunarity: NOISE_LACUNARITY, persistence: NOISE_PERSISTENCE,
};

export function makeNoise(seed: number, p: NoiseParams = DEFAULT_NOISE) {
  const rand = mulberry32(seed);
  const perm = new Uint8Array(512);
  const base = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = base[i]; base[i] = base[j]; base[j] = tmp;
  }
  for (let i = 0; i < 512; i++) perm[i] = base[i & 255];

  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const grad = (ix: number, iy: number) =>
    perm[(ix & 255) + perm[iy & 255]] / 255;

  function noise2(x: number, y: number): number {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = fade(x - x0), fy = fade(y - y0);
    const v00 = grad(x0, y0), v10 = grad(x0 + 1, y0);
    const v01 = grad(x0, y0 + 1), v11 = grad(x0 + 1, y0 + 1);
    return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fy);
  }
  // fBm : octaves de value noise, fréquence × lacunarity, amplitude × persistence
  function perlin(x: number, y: number): number {
    let amp = 1, freq = 1, sum = 0, norm = 0;
    for (let o = 0; o < p.octaves; o++) {
      sum += amp * noise2(x * freq + o * 37, y * freq + o * 11);
      norm += amp;
      amp *= p.persistence;
      freq *= p.lacunarity;
    }
    return (sum / norm) * 0.875; // même plage [0, 0.875] qu'avant
  }
  return perlin;
}

/** Niveau de gris plafonné (règle 64..192) au point (x, yMonde) du terrain. */
export function makeGrayLookup(seed: number, p: NoiseParams = DEFAULT_NOISE) {
  const perlin = makeNoise(seed, p);
  return function grayAt(x: number, yWorld: number): number {
    const n = perlin(x * p.frequency, yWorld * p.frequency);
    const g = Math.round((n / 0.875) * 255);
    return Math.min(GRAY_MAX, Math.max(GRAY_MIN, g));
  };
}

/** Vitesse de base (px/s) : 25 px/s au niveau de gris 128. */
export function terrainSpeed(gray: number, avgSpeed: number): number {
  return (gray / 128) * avgSpeed;
}

/**
 * Gain d'énergie par aspiration (unités/s), formule officielle :
 *  E_base = (dY > 2) ? (4-dY)²/4 - dX²  :  dY/2 - dX²
 *  E = E_base x cos(angle entre bateaux) x (V0/Vmax)²   [modificateurs cumulés]
 *  Cumulable : l'appelant somme sur tous les bateaux devant, puis plafonne à GAIN_MAX.
 * dY, dX en unités (1 unité = 50 px). Retourne 0 si dY > 4 ou hors sillage.
 */
export function aspirationGain(
  dY: number, dX: number,
  angleDiffDeg: number, leaderSpeed: number
): number {
  if (dY <= 0 || dY > ASPIRATION_DY_MAX) return 0;
  const eBase = dY > 2
    ? ((4 - dY) * (4 - dY)) / 4 - dX * dX
    : dY / 2 - dX * dX;
  if (eBase <= 0) return 0;
  const a = Math.abs(angleDiffDeg) * Math.PI / 180;
  if (a >= Math.PI / 2) return 0;
  const vFactor = (leaderSpeed / V_MAX_ASPI) * (leaderSpeed / V_MAX_ASPI);
  return eBase * Math.cos(a) * vFactor;
}

/** Vitesse avec boost : v = sqrt(Energie + v_terrain²). */
export function boostedSpeed(boostEnergy: number, vTerrain: number): number {
  return Math.sqrt(boostEnergy + vTerrain * vTerrain);
}

/** Applique le frein : -20 % par seconde. */
export function brakeSpeed(v: number, dt: number): number {
  return v * Math.pow(1 - BRAKE_RATE, dt);
}
