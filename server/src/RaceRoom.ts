import { Room, Client } from "@colyseus/core";
import {
  WORLD_W, UNIT, ENERGY_MAX, GAIN_MAX, CONSUME_MAX, BOOST_POWER_MAX,
  RUDDER_MAX, RUDDER_SPEED, RUDDER_TURN_GAIN, BOAT_MAX_ANGLE,
  MAX_PLAYERS, SLOTS,
  makeGrayLookup, terrainSpeed, boostedSpeed, brakeSpeed, clampBoatX, BORDER_WORLD, boatHalfExtentX, boatHalfExtentY,
  SPEED_SAMPLE_DY, boatsOverlap, wakeGain,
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
      p.validated = false; // changer de place annule la validation
      // position de départ : 8 colonnes, 2 lignes
      const col = slot % 8, row = Math.floor(slot / 8);
      p.x = (col + 0.5) * (WORLD_W / 8);
      p.y = row * (UNIT * 4); // ligne 2 derrière la ligne 1
    });

    this.onMessage("validateSlot", (client) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || this.state.phase !== "grid" || p.slot < 0) return;
      p.validated = true; // le bateau + nom deviennent visibles de tous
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
        if (pl.slot < 0 || !pl.validated) return; // tout le monde doit être placé ET validé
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
        pl.slot = -1; pl.validated = false; pl.finished = -1; pl.y = 0; pl.rudder = 0; pl.angle = 0;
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
      const yPrev = new Map<string, number>(); // pour la pause au contact
      for (const p of players) yPrev.set(p.sessionId, p.y);

      for (const p of players) {
        if (p.finished >= 0) continue;
        const inp = this.input.get(p.sessionId) ?? { port: false, star: false, brake: false, boost: 0 };

        // --- gouvernail : le safran reste en position (pas de retour auto)
        if (inp.port && !inp.star) p.rudder = Math.max(-RUDDER_MAX, p.rudder - RUDDER_SPEED * dt);
        else if (inp.star && !inp.port) p.rudder = Math.min(RUDDER_MAX, p.rudder + RUDDER_SPEED * dt);
        // --- cap : tant que le safran est incliné, le bateau continue de tourner
        p.angle = Math.max(-BOAT_MAX_ANGLE, Math.min(BOAT_MAX_ANGLE,
          p.angle + p.rudder * RUDDER_TURN_GAIN * dt));

        // --- vitesse : état PERSISTANT avec inertie vers la vitesse du terrain ---
        // (comme un rigidbody : p.speed évolue, le terrain la tire doucement)
        const gray = this.grayAt(p.x, p.y + SPEED_SAMPLE_DY); // échantillon au CENTRE du bateau
        const vT = terrainSpeed(gray, this.state.avgSpeed);
        // frein actif : on ignore l'inertie du terrain, la vitesse décroît vraiment (-20 %/s)
        let v = inp.brake ? p.speed
          : p.speed > 0 ? p.speed + (vT - p.speed) * Math.min(1, 3 * dt) : vT;

        // --- boost (consomme l'énergie)
        const wanted = inp.boost * CONSUME_MAX * dt;
        const used = Math.min(p.energy, wanted);
        p.energy -= used;
        const boostPower = dt > 0 ? (used / dt) / CONSUME_MAX * BOOST_POWER_MAX : 0;
        if (boostPower > 0) v = boostedSpeed(boostPower, v);

        // --- frein : -20 %/s cumulatif sur la vitesse persistante ---
        if (inp.brake) v = brakeSpeed(v, dt);

        p.speed = v;
        p.y += v * dt;
        // --- déplacement en X : INTERDIT si le collider pénétrerait dans la zone de bordure ---
        // (test à chaque tick avec l'extension réelle du collider tourné)
        const lim = BORDER_WORLD + boatHalfExtentX(p.angle);
        // console.log(`tick x=${p.x.toFixed(1)} lim=${lim.toFixed(1)} nx=${(p.x + v * dt * Math.sin(p.angle * Math.PI / 180)).toFixed(1)}`); // décommenter pour tracer (log serveur)
        const s = Math.sin((p.angle * Math.PI) / 180);
        const nx = p.x + v * dt * s;
        // déplacement X clampé entre les limites : jamais de blocage brutal, contact franc
        // avec la bordure (pas de téléportation : nx ne peut dépasser la limite que d'un pas)
        if (s > 0) p.x = Math.min(nx, WORLD_W - lim);
        else if (s < 0) p.x = Math.max(nx, lim);
        p.x = clampBoatX(p.x, p.angle); // sécurité anti-pénétration (collisions, etc.)

        // --- aspiration : somme des gains de tous les bateaux devant
        // (sillage mesuré depuis la POUPE du leader : la recharge marche au contact)
        let gain = 0;
        for (const lead of players) {
          if (lead === p || lead.finished >= 0) continue;
          gain += wakeGain(lead.y, lead.x, lead.angle, lead.speed, p.y, p.x, p.angle);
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

      // --- 1) DÉTECTION contact (SAT) + PAUSE : tant que deux bateaux se touchent, on annule
      // le déplacement Y du tick (fige la course) — AVANT les corrections, sinon la pause
      // annulerait la séparation et le contact ne se résoudrait jamais
      let anyContact = false;
      for (let i = 0; i < players.length && !anyContact; i++) {
        for (let j = i + 1; j < players.length; j++) {
          const a = players[i], b = players[j];
          if (a.finished >= 0 || b.finished >= 0) continue;
          if (boatsOverlap(a.x, a.y, a.angle, b.x, b.y, b.angle)) { anyContact = true; break; }
        }
      }
      this.state.contact = anyContact;
      if (anyContact) for (const p of players) p.y = yPrev.get(p.sessionId) ?? p.y;

      // --- 2) RÉPONSE collision (après la pause, donc non annulée) : séparation douce ---
      for (let i = 0; i < players.length; i++) {
        for (let j = i + 1; j < players.length; j++) {
          const a = players[i], b = players[j];
          if (a.finished >= 0 || b.finished >= 0) continue;
          const hit = boatsOverlap(a.x, a.y, a.angle, b.x, b.y, b.angle);
          if (!hit) continue;
          // 1) VITESSE : le suiveur est plafonné sous celle du devant → il glisse derrière
          const front = a.y > b.y ? a : b;
          const back = front === a ? b : a;
          if (back.speed > front.speed) back.speed = Math.max(front.speed + 5, back.speed - 80 * dt);
          // 2) POSITION : correction selon la DIRECTION centre-à-centre, plafonnée (pas de sauts)
          const dx = b.x - a.x, dy = b.y - a.y;
          const K = 0.5;
          if (Math.abs(dy) >= Math.abs(dx)) {
            const penY = (boatHalfExtentY(a.angle) + boatHalfExtentY(b.angle)) - Math.abs(dy);
            back.y -= Math.max(0, Math.min(penY, 6)) * K; // frontale : seul le suiveur recule
          } else {
            const penX = (boatHalfExtentX(a.angle) + boatHalfExtentX(b.angle)) - Math.abs(dx);
            const px = Math.max(-4, Math.min(4, Math.sign(dx || 1) * Math.max(0, penX)));
            a.x -= px * K; b.x += px * K; // latérale, plafonnée à 4 px
          }
          a.x = clampBoatX(a.x, a.angle); b.x = clampBoatX(b.x, b.angle);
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
