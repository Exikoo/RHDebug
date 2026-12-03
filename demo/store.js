/**
 * One game per player, kept in memory. Nothing is persisted: restart the bot
 * and everyone is back at `x: 8, y: 7`.
 */
import { createGame } from "./world.js";

/** Games idle for longer than this are dropped. */
export const IDLE_MS = 60 * 60 * 1000;

/** @type {Map<string, object>} */
const games = new Map();

/**
 * @param {{userId: string, name: string}} player
 * @returns {object} The existing game, or a fresh one.
 */
export function gameFor({ userId, name }) {
  const existing = games.get(userId);
  if (existing) {
    existing.lastSeen = Date.now();
    if (name && name !== existing.name) existing.name = name;
    return existing;
  }

  const game = createGame({ userId, name });
  game.lastSeen = Date.now();
  games.set(userId, game);
  return game;
}

/**
 * Throws a game away and deals a fresh one (same name, new seed).
 * @param {{userId: string, name: string, seed?: number}} player
 */
export function resetGame({ userId, name, seed }) {
  // A pending "fade a dialogue line" refresh belongs to the old panel.
  const old = games.get(userId);
  if (old?.refreshTimer) clearTimeout(old.refreshTimer);

  games.delete(userId);
  const game = gameFor({ userId, name });
  if (seed !== undefined) {
    game.seed = seed;
    const fresh = createGame({ userId, name, seed });
    Object.assign(game, fresh, { lastSeen: Date.now() });
  }
  game.history = [];
  return game;
}

/** Forgets every game that has been idle for too long. */
export function pruneGames(now = Date.now()) {
  let removed = 0;
  for (const [userId, game] of games) {
    if (now - (game.lastSeen ?? now) > IDLE_MS) {
      if (game.refreshTimer) clearTimeout(game.refreshTimer);
      games.delete(userId);
      removed += 1;
    }
  }
  return removed;
}

/** Test hook. */
export function resetGames() {
  games.clear();
}

export function gameCount() {
  return games.size;
}
