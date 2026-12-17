// ============================================================
// ChampDeCourse — Règles du jeu partagées serveur/client
// Ce fichier est utilisé par le serveur ET le client :
// les deux doivent calculer exactement la même chose.
// ============================================================

export const WORLD_W = 800;        // largeur du monde en px (le client met à l'échelle)
export const UNIT = 50;            // 1 unité = 50 px ; longueur d'un bateau = 2 unités
export const ENERGY_MAX = 4000;   // jauge d'énergie
export const GAIN_MAX = 1000;      // récupération max par aspiration (unités/s)
export const CONSUME_MAX = 1000;   // consommation max du boost (unités/s à manche 100 %)
export const BOOST_POWER_MAX = 2500; // contribution énergie dans v = sqrt(E + v_terrain²)
export const BRAKE_RATE = 0.2;     // frein : -20 % de vitesse par seconde
export const RUDDER_MAX = 30;      // angle max du safran (degrés)
export const RUDDER_SPEED = 120;   // vitesse de débattement du safran (degrés/s)
export const RUDDER_TURN_GAIN = 1.4; // cap += safran x 1,4 par seconde
export const BOAT_MAX_ANGLE = 50;  // cap du bateau limité à ±50°
export const ASPIRATION_DY_MAX = 4; // aspiration nulle au-delà de dY = 4
export const V_MAX_ASPI = 60;      // Vmax du facteur vitesse d'aspiration (px/s)
export const MAX_PLAYERS = 8;
export const SLOTS = 16;           // grille de départ : 2 lignes de 8 places
export const GRAY_MIN = 64;        // niveau de gris plancher
export const GRAY_MAX = 192;       // niveau de gris plafond (ratio de vitesse max 3)
export const NOISE_PERIOD = 140;  // échelle du bruit de Perlin (px)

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

export function makeNoise(seed: number) {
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
  function perlin(x: number, y: number): number {
    return 0.5 * noise2(x, y)
      + 0.25 * noise2(x * 2 + 37, y * 2 + 11)
      + 0.125 * noise2(x * 4 + 91, y * 4 + 53);
  }
  return perlin;
}

/** Niveau de gris plafonné (règle 64..192) au point (x, yMonde) du terrain. */
export function makeGrayLookup(seed: number) {
  const perlin = makeNoise(seed);
  return function grayAt(x: number, yWorld: number): number {
    const n = perlin(x / NOISE_PERIOD, yWorld / NOISE_PERIOD);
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
