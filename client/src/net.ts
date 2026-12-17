import { Client, Room } from "colyseus.js";

export type NetRoom = Room<any>;

let client: Client | null = null;

/** ws://192.168.x.x:2567 — l'adresse du serveur Colyseus. */
export function getClient(url: string): Client {
  if (!client || (client as any).endpoint !== url) {
    client = new Client(url);
  }
  return client;
}

/** Génère un code de partie à 4 chiffres (côté Capitaine). */
export function generateCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

/**
 * Créer une partie (Capitaine). Le code sert de filtre de matchmaking :
 * les autres joueurs seront dirigés vers cette partie grâce à lui.
 */
export async function createGame(url: string, code: string): Promise<NetRoom> {
  const c = getClient(url);
  return await c.create("race", { code });
}

/**
 * Rejoindre via le code à 4 chiffres.
 * joinOrCreate + intent "join" : si aucune partie ne correspond à ce code,
 * le serveur refuse la création et renvoie une erreur claire.
 */
export async function joinByCode(url: string, code: string): Promise<NetRoom> {
  const c = getClient(url);
  return await c.joinOrCreate("race", { code, intent: "join" });
}
