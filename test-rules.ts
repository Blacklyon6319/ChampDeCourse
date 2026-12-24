import {
  makeGrayLookup, terrainSpeed, aspirationGain, boostedSpeed, brakeSpeed,
  makeNoise, GRAY_MIN, GRAY_MAX, WORLD_W, clampBoatX, BORDER_WORLD, BORDER_OVERLAP, boatHalfExtentX, boatsOverlap, wakeGain, BOAT_STERN, UNIT, V_MAX_ASPI,
} from "./shared/rules.ts";

let failures = 0;
function check(label: string, cond: boolean, detail = "") {
  if (cond) console.log(`  ✓ ${label}`);
  else { console.error(`  ✗ ${label} ${detail}`); failures++; }
}

console.log("— Bruit de Perlin —");
const n1 = makeNoise(42);
const a = n1(3.7, 5.2);
const b = n1(3.7, 5.2);
const c = n1(5.2, 3.7);
check("déterministe (même seed, mêmes valeurs)", a === b);
check("varie selon la position", Math.abs(a - c) > 1e-6);
check("valeurs dans [0, 0.875]", a >= 0 && a <= 0.875);

console.log("— Terrain : niveau de gris plafonné 64..192 —");
const grayAt = makeGrayLookup(1234);
let min = 255, max = 0;
for (let y = 0; y < 20000; y += 25) {
  for (let x = 0; x < WORLD_W; x += 20) {
    const g = grayAt(x, y);
    min = Math.min(min, g); max = Math.max(max, g);
  }
}
check(`min observé >= ${GRAY_MIN}`, min >= GRAY_MIN, `(${min})`);
check(`max observé <= ${GRAY_MAX}`, max <= GRAY_MAX, `(${max})`);
check("amplitude atteinte (ratio 3 possible)", max - min >= 100, `(${min}..${max})`);

console.log("— Vitesse —");
check("gris 128 → vitesse moyenne", terrainSpeed(128, 25) === 25);
check("gris 64 → 12.5 px/s (moitié)", terrainSpeed(64, 25) === 12.5);
check("gris 192 → 37.5 px/s (×3)", terrainSpeed(192, 25) === 37.5);
check("boost : v = sqrt(E + v²)", boostedSpeed(2500, 25) === Math.sqrt(2500 + 625));
const vBraked = brakeSpeed(100, 1);
check("frein : -20 % en 1 s", Math.abs(vBraked - 80) < 1e-9, `(${vBraked})`);

console.log("— Aspiration —");
check("dY > 4 → gain nul", aspirationGain(4.5, 0, 0, 50) === 0);
check("chevauchement en profondeur (dY <= 0) → gain nul", aspirationGain(-1, 0, 0, V_MAX_ASPI) === 0);
check("dY = 2, dX = 0 → E_base = 1", Math.abs(aspirationGain(2, 0, 0, 60) - 1) < 1e-9);
check("dX grandit → gain chute", aspirationGain(2, 1.5, 0, 60) < aspirationGain(2, 0.5, 0, 60));
check("angle 90° → gain nul", aspirationGain(2, 0, 90, 60) === 0);
check("leader lent → gain réduit", aspirationGain(2, 0, 0, 10) < aspirationGain(2, 0, 0, 60));
const eBase31 = aspirationGain(3, 0, 0, 60);
const expected31 = ((4 - 3) ** 2) / 4; // 0.25
check("dY = 3, dX = 0 → (4-3)²/4 = 0.25", Math.abs(eBase31 - expected31) < 1e-9, `(${eBase31})`);

console.log("— Frein cumulatif (même boucle que le serveur) —");
{
  let sp = 25;
  for (let i = 0; i < 40; i++) { const dt = 0.05; sp = Math.min(25, brakeSpeed(sp, dt)); } // 2 s à 20 Hz
  check("frein maintenu 2 s : 25 → 16 px/s (−20 %/s cumulé)", Math.abs(sp - 16) < 1e-9, `(${sp})`);
}

console.log("— Bateau bloqué par les bordures (rectangle tourné) —");
check("angle 0 → marge = bordure - overlap + extension réelle du collider", clampBoatX(0, 0) === BORDER_WORLD - BORDER_OVERLAP + boatHalfExtentX(0));
const half50 = boatHalfExtentX(50);
check("angle 50° → le coin du collider touche la bordure",
  Math.abs(clampBoatX(0, 50) - (BORDER_WORLD - BORDER_OVERLAP + half50)) < 1e-9);
check("le bateau ne pénètre jamais la bordure, même à 50°",
  clampBoatX(0, 50) - half50 >= BORDER_WORLD - BORDER_OVERLAP - 1e-9);

console.log("— Collision : collider = forme réelle du bateau (par axe) —");
check("bateaux côte à côte qui se touchent → hit", boatsOverlap(0, 0, 0, 50, 0, 0) !== null);
check("bateaux éloignés → pas de collision", boatsOverlap(0, 0, 0, 500, 0, 0) === null);
check("chevauchement en profondeur → hit (jamais de superposition en Y)", boatsOverlap(0, 0, 0, 0, 150, 0) !== null);
check("poussée latérale positive quand b est à droite",
  (() => { const h = boatsOverlap(0, 0, 0, 50, 0, 0); return !!h && h.pushX > 0; })());

console.log("— Aspiration : sillage depuis la poupe du leader —");
check("au contact (centres à 196 px) → recharge > 0",
  wakeGain(196, 0, 0, 25, 0, 0, 0) > 0); // dY poupe = (196-100)/50 = 1,92 → eBase ≈ 0,96
check("à plus d'une longueur (210 px > 200) → 0", wakeGain(210, 0, 0, 25, 0, 0, 0) === 0);
check("trop loin (centres à 600 px) → 0", wakeGain(600, 0, 0, 25, 0, 0, 0) === 0);
check("côte à côte (même y, dx=100) → 0", wakeGain(0, 100, 0, 60, 0, 0, 0) === 0);
check("devant le leader (y négatif) → 0", wakeGain(-50, 0, 0, 60, 0, 0, 0) === 0);
check("trop rapprochés (< 0.75 longueur = 150 px) → 0", wakeGain(100, 0, 0, 60, 0, 0, 0) === 0);
check("à plus de 2 longueurs (410 px) → 0", wakeGain(410, 0, 0, 60, 0, 0, 0) === 0);

console.log("");
if (failures === 0) console.log("✅ Toutes les règles du jeu sont vérifiées.");
else { console.error(`❌ ${failures} test(s) en échec`); process.exit(1); }
