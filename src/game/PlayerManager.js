import { DEFAULT_MODE, PLAYER_MODES, getSpawns } from '../config.js';

/** Owns the roster of players taking part in the current match. */
export class PlayerManager {
  constructor(playerDefs) {
    this.defs = playerDefs;
    this.minMode = PLAYER_MODES[0];
    this.maxMode = playerDefs.length;
    this.minCount = 2;
    this.maxCount = playerDefs.length;
    this.mode = 0;
    this.count = 0;
    this.players = [];
    this.eliminationRound = 0;
    this.setMode(DEFAULT_MODE);
  }

  /** Number of cars in the bowl for a mode (1P is human vs CPU = 2 cars). */
  rosterSizeForMode(mode) {
    return Math.max(2, mode);
  }

  _buildRoster(mode, count) {
    const spawns = getSpawns(count);
    this.players = this.defs.slice(0, count).map((def, i) => ({
      ...def,
      // 1P mode: P1 is the human, P2 is driven by the AI.
      bot: mode === 1 && i === 1,
      spawn: spawns[i],
      alive: true,
      eliminatedAt: null,
    }));
    this.eliminationRound = 0;
  }

  /**
   * Select a mode: 1 = solo human vs CPU, 2-4 = that many humans.
   * Returns true when the mode or roster changed.
   */
  setMode(mode) {
    const parsed = Math.round(Number(mode));
    const next =
      Number.isFinite(parsed) && parsed >= 1
        ? Math.min(this.maxMode, parsed)
        : DEFAULT_MODE;
    const count = this.rosterSizeForMode(next);
    if (next === this.mode && count === this.count && this.players.length === count) {
      return false;
    }
    this.mode = next;
    this.count = count;
    this._buildRoster(next, count);
    return true;
  }

  /**
   * Legacy count-based roster selector (2/3/4 human players). Kept as a
   * convenience for tests and direct callers; equivalent to Modes 2/3/4.
   */
  setCount(count) {
    const parsed = Math.round(Number(count));
    const next = Number.isFinite(parsed)
      ? Math.min(this.maxCount, Math.max(this.minCount, parsed))
      : this.minCount;
    return this.setMode(next);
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
