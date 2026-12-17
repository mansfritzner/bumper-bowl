import { getSpawns } from '../config.js';

/** Owns the roster of players taking part in the current match. */
export class PlayerManager {
  constructor(playerDefs) {
    this.defs = playerDefs;
    this.minCount = 2;
    this.maxCount = playerDefs.length;
    this.count = 0;
    this.players = [];
    this.eliminationRound = 0;
    this.setCount(this.minCount);
  }

  /**
   * Choose how many players take part. Returns true when the roster changed.
   * Every active player gets a spawn point for the selected layout.
   */
  setCount(count) {
    const next = Math.min(this.maxCount, Math.max(this.minCount, Math.round(Number(count) || this.minCount)));
    if (next === this.count) return false;
    this.count = next;
    const spawns = getSpawns(next);
    this.players = this.defs.slice(0, next).map((def, i) => ({
      ...def,
      spawn: spawns[i],
      alive: true,
      eliminatedAt: null,
    }));
    this.eliminationRound = 0;
    return true;
  }

  reset() {
    this.eliminationRound = 0;
    for (const player of this.players) {
      player.alive = true;
      player.eliminatedAt = null;
    }
  }

  get(index) {
    return this.players[index];
  }

  alivePlayers() {
    return this.players.filter((player) => player.alive);
  }

  aliveCount() {
    let count = 0;
    for (const player of this.players) if (player.alive) count++;
    return count;
  }

  /**
   * Open a new elimination batch. Every player knocked out in the same physics
   * step shares a round number, so "who fell first" has an exact ordering.
   */
  nextEliminationRound() {
    this.eliminationRound += 1;
    return this.eliminationRound;
  }

  eliminate(index, round = this.eliminationRound) {
    const player = this.players[index];
    if (player && player.alive) {
      player.alive = false;
      player.eliminatedAt = round;
      return player;
    }
    return null;
  }
}

/**
 * Decide the match result once at most one player is still in the bowl.
 *
 *  - One car left in the bowl: that player wins.
 *  - Everyone fell out: the car that fell out LAST wins (so knocking a rival
 *    out just before tumbling out yourself still earns you the win).
 *  - If the final cars went out together in the same physics step, it is a
 *    draw because nobody fell first.
 *
 * @param {Array<{id:string, alive:boolean, eliminatedAt:number|null}>} players
 * @returns {{winnerId:string|null, isDraw:boolean}}
 */
export function computeResult(players) {
  const alive = players.filter((player) => player.alive);
  if (alive.length === 1) return { winnerId: alive[0].id, isDraw: false };
  if (alive.length > 1) return { winnerId: null, isDraw: true };

  let latest = -Infinity;
  let latestIds = [];
  for (const player of players) {
    const round = player.eliminatedAt;
    if (round === null || round === undefined) continue;
    if (round > latest) {
      latest = round;
      latestIds = [player.id];
    } else if (round === latest) {
      latestIds.push(player.id);
    }
  }
  if (latestIds.length === 1) return { winnerId: latestIds[0], isDraw: false };
  return { winnerId: null, isDraw: true };
}
