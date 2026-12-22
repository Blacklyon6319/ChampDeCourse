import { Schema, MapSchema, ArraySchema, type } from "@colyseus/schema";

export class PlayerState extends Schema {
  @type("string") sessionId = "";
  @type("string") name = "";
  @type("string") letters = "";
  @type("number") colorIndex = 0;
  @type("number") slot = -1;     // place sur la grille de départ (-1 = pas placée)
  @type("boolean") validated = false; // place validée : le bateau + nom sont visibles de tous
  @type("boolean") isCaptain = false;
  // état de course (positions monde) :
  @type("number") x = 0;
  @type("number") y = 0;
  @type("number") rudder = 0;    // angle du safran (degrés)
  @type("number") angle = 0;     // cap du bateau (degrés, ±50)
  @type("number") energy = 0;
  @type("number") speed = 0;     // px/s
  @type("number") boost = 0;      // 0..1 (manche)
  @type("boolean") brake = false;
  @type("number") finished = -1; // temps de fin en secondes, -1 = en course
}

export class RaceState extends Schema {
  @type("string") phase = "lobby"; // lobby | settings | grid | countdown | race | results
  @type("string") code = "0000";
  @type("number") seed = 0;        // seed du terrain (bruit de Perlin)
  @type("number") distance = 5000;
  @type("number") avgSpeed = 25;   // px/s au niveau de gris 128
  @type("number") raceTime = 0;
  @type("number") countdown = 0;
  @type("boolean") contact = false; // true = deux bateaux se touchent (voyant rouge + pause)
  @type({ map: PlayerState }) players = new MapSchema<PlayerState>();
  @type(["string"]) ranking = new ArraySchema<string>(); // sessionId classés
}
