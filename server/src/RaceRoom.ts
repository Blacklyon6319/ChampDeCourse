import { Room, Client } from "@colyseus/core";
import {
  WORLD_W, UNIT, ENERGY_MAX, GAIN_MAX, CONSUME_MAX, BOOST_POWER_MAX,
  RUDDER_MAX, RUDDER_SPEED, RUDDER_TURN_GAIN, BOAT_MAX_ANGLE,
  MAX_PLAYERS, SLOTS,
  makeGrayLookup, terrainSpeed, aspirationGain, boostedSpeed, brakeSpeed,
} from "../../shared/rules.js";
import { RaceState, PlayerState } from "./state.js";

const TICK_MS = 50;         // 20 Hz : le serveur fait tourner le jeu
const COUNTDOWN_S = 3;
const RESULTS_TIMEOUT_S = 600; // fin forcée après 10 min

export class RaceRoom extends Room<RaceState> {
  maxClients = MAX_PLAYERS;
  private grayAt!: (x: number, y: number) => number;
  private input = new Map<string, { port: boolean; star: boolean; brake: boolean; boost: number }>();

  onCreate(options: { code?: string; intent?: string; seed?: number }) {
    // code fourni par le Capitaine (filtre de matchmaking) ou généré
    const code = /^\d{4}$/.test(String(options.code))
      ? String(options.code)
      : String(Math.floor(1000 + Math.random() * 9000));
    // tentative de "rejoindre" un code inexistant : on refuse la création
    if (options.intent === "join") {
      throw new Error(`Aucune partie avec le code ${code}`);
    }
    this.setState(new RaceState());
    this.state.seed = options.seed ?? Math.floor(Math.random() * 1e9);
    this.state.code = code;
    this.grayAt = makeGrayLookup(this.state.seed);

    this.onMessage("setName", (client, name: string) => {
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      const n = (name || "Joueur").trim().slice(0, 12);
      p.name = n;
      p.letters = n.slice(0, 3).toUpperCase();
    });

    this.onMessage("takeSlot", (client, slot: number) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || this.state.phase !== "grid") return;
      if (slot < 0 || slot >= SLOTS) return;
      // places exclusives :
      for (const other of this.state.players.values()) {
        if (other !== p && other.slot === slot) {
          this.send(client, "slotTaken", { slot });
          return;
        }
      }
      p.slot = slot;
      // position de départ : 8 colonnes, 2 lignes
      const col = slot % 8, row = Math.floor(slot / 8);
      p.x = (col + 0.5) * (WORLD_W / 8);
      p.y = row * (UNIT * 4); // ligne 2 derrière la ligne 1
    });

    this.onMessage("setSettings", (client, s: { distance?: number; avgSpeed?: number }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p?.isCaptain || this.state.phase !== "settings") return;
      if (s.distance) this.state.distance = Math.max(2500, Math.min(10000, Math.round(s.distance / 500) * 500));
      if (s.avgSpeed) this.state.avgSpeed = Math.max(15, Math.min(50, Math.round(s.avgSpeed)));
    });

    this.onMessage("goToSettings", (client) => {
      const p = this.state.players.get(client.sessionId);
      if (!p?.isCaptain || this.state.phase !== "lobby") return;
      this.state.phase = "settings";
    });

    this.onMessage("goToGrid", (client) => {
      const p = this.state.players.get(client.sessionId);
      if (!p?.isCaptain || this.state.phase !== "settings") return;
      this.state.phase = "grid";
    });

    this.onMessage("startRace", (client) => {
      const p = this.state.players.get(client.sessionId);
      if (!p?.isCaptain || this.state.phase !== "grid") return;
      for (const pl of this.state.players.values()) {
        if (pl.slot < 0) return; // tout le monde doit être placé
      }
      this.state.phase = "countdown";
      this.state.countdown = COUNTDOWN_S;
    });

    this.onMessage("input", (client, i: { port: boolean; star: boolean; brake: boolean; boost: number }) => {
      // trace de diagnostic : le frein doit être MAINTENU pour agir
      const prev = this.input.get(client.sessionId);
      if (prev && prev.brake !== !!i.brake) {
        const p = this.state.players.get(client.sessionId);
        console.log(`  [FREIN] ${p?.name ?? client.sessionId} : ${i.brake ? "ON" : "OFF"}`);
      }
      this.input.set(client.sessionId, {
        port: !!i.port, star: !!i.star, brake: !!i.brake,
        boost: Math.max(0, Math.min(1, +i.boost || 0)),
      });
    });

    this.onMessage("restart", (client) => {
      const p = this.state.players.get(client.sessionId);
      if (!p?.isCaptain) return;
      // retour aux paramètres pour rejouer avec la même équipe
      for (const pl of this.state.players.values()) {
        pl.slot = -1; pl.finished = -1; pl.y = 0; pl.rudder = 0; pl.angle = 0;
        pl.energy = ENERGY_MAX * 0.4; pl.speed = 0; pl.brake = false; pl.boost = 0;
      }
      this.state.raceTime = 0;
      this.state.ranking.clear();
      this.state.phase = "settings";
    });

    // ---- boucle de simulation (autoritaire) ----
    let countdownAcc = 0;
    this.setSimulationInterval((dtMs) => {
      const dt = dtMs / 1000;

      if (this.state.phase === "countdown") {
        countdownAcc += dt;
        const remain = Math.max(0, COUNTDOWN_S - countdownAcc);
        this.state.countdown = Math.ceil(remain);
        if (remain <= 0) {
          this.state.phase = "race";
          this.state.raceTime = 0;
          for (const p of this.state.players.values()) p.energy = ENERGY_MAX * 0.4;
        }
        return;
      }

      if (this.state.phase !== "race") return;

      this.state.raceTime += dt;
      const players = [...this.state.players.values()];

      for (const p of players) {
        if (p.finished >= 0) continue;
        const inp = this.input.get(p.sessionId) ?? { port: false, star: false, brake: false, boost: 0 };

        // --- gouvernail : le safran reste en position (pas de retour auto)
        if (inp.port && !inp.star) p.rudder = Math.max(-RUDDER_MAX, p.rudder - RUDDER_SPEED * dt);
        else if (inp.star && !inp.port) p.rudder = Math.min(RUDDER_MAX, p.rudder + RUDDER_SPEED * dt);
        // --- cap : tant que le safran est incliné, le bateau continue de tourner
        p.angle = Math.max(-BOAT_MAX_ANGLE, Math.min(BOAT_MAX_ANGLE,
          p.angle + p.rudder * RUDDER_TURN_GAIN * dt));

        // --- vitesse
        const gray = this.grayAt(p.x, p.y);
        let v = terrainSpeed(gray, this.state.avgSpeed);

        // --- boost (consomme l'énergie)
        const wanted = inp.boost * CONSUME_MAX * dt;
        const used = Math.min(p.energy, wanted);
        p.energy -= used;
        const boostPower = dt > 0 ? (used / dt) / CONSUME_MAX * BOOST_POWER_MAX : 0;
        if (boostPower > 0) v = boostedSpeed(boostPower, v);

        // --- frein
        if (inp.brake) v = brakeSpeed(v, dt);

        p.speed = v;
        p.y += v * dt;
        p.x += v * dt * Math.sin((p.angle * Math.PI) / 180);
        p.x = Math.max(UNIT, Math.min(WORLD_W - UNIT, p.x));

        // --- aspiration : somme des gains de tous les bateaux devant
        let gain = 0;
        for (const lead of players) {
          if (lead === p || lead.finished >= 0) continue;
          const dY = (lead.y - p.y) / UNIT;
          if (dY <= 0 || dY > 4) continue;
          const dX = (lead.x - p.x) / UNIT;
          gain += aspirationGain(dY, dX, lead.angle - p.angle, lead.speed);
        }
        // gain ∈ [0,1] : 1 = récupération maximale (GAIN_MAX unités/s)
        gain = Math.min(1, Math.max(0, gain));
        p.energy = Math.min(ENERGY_MAX, p.energy + gain * GAIN_MAX * dt);

        // --- arrivée
        if (p.y >= this.state.distance) {
          p.finished = this.state.raceTime;
          this.state.ranking.push(p.sessionId);
        }
      }

      // --- collisions : les bateaux qui se touchent se bloquent
      for (let i = 0; i < players.length; i++) {
        for (let j = i + 1; j < players.length; j++) {
          const a = players[i], b = players[j];
          if (a.finished >= 0 || b.finished >= 0) continue;
          // rayons de collision alignés sur la taille réelle du bateau
          // (largeur ≈ 1,8 unité, longueur = 2 unités)
          const MIN_DX = 1.8 * UNIT, MIN_DY = 2 * UNIT;
          const dx = b.x - a.x, dy = b.y - a.y;
          if (Math.abs(dx) < MIN_DX && Math.abs(dy) < MIN_DY) {
            // repoussement latéral de moitié chacun
            const dir = dx === 0 ? 1 : Math.sign(dx);
            const push = (MIN_DX - Math.abs(dx)) / 2;
            a.x -= dir * push; b.x += dir * push;
            // blocage vertical : le suiveur ne peut pas traverser
            const front = a.y > b.y ? a : b;
            const back = front === a ? b : a;
            if (front.y - back.y < MIN_DY && front.y > back.y) {
              back.y = front.y - MIN_DY;
            }
            const clamp = (v: number) => Math.max(UNIT, Math.min(WORLD_W - UNIT, v));
            a.x = clamp(a.x); b.x = clamp(b.x);
          }
        }
      }

      // --- fin de course : tout le monde a fini (ou timeout)
      const all = [...this.state.players.values()];
      const done = all.every((p) => p.finished >= 0);
      if (done || this.state.raceTime > RESULTS_TIMEOUT_S) {
        // classement au temps : ceux qui n'ont pas fini sont classés par avancement
        const notFinished = all.filter((p) => p.finished < 0).sort((a, b) => b.y - a.y);
        for (const p of notFinished) this.state.ranking.push(p.sessionId);
        this.state.phase = "results";
      }
    }, TICK_MS);
  }

  onJoin(client: Client) {
    const player = new PlayerState();
    player.sessionId = client.sessionId;
    const idx = this.state.players.size;
    player.colorIndex = idx;
    player.energy = ENERGY_MAX * 0.4;
    // le premier arrivé est le Capitaine
    if (idx === 0) {
      player.isCaptain = true;
      this.state.phase = "lobby";
    }
    this.state.players.set(client.sessionId, player);
  }

  onLeave(client: Client) {
    this.input.delete(client.sessionId);
    const p = this.state.players.get(client.sessionId);
    if (p) {
      if (p.isCaptain && this.state.players.size > 1) {
        // le Capitaine part : le joueur suivant devient Capitaine
        for (const other of this.state.players.values()) {
          if (other !== p) { other.isCaptain = true; break; }
        }
      }
      this.state.players.delete(client.sessionId);
    }
  }
}
