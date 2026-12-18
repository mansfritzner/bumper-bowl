import { MATCH } from '../config.js';

/**
 * Tracks a "first to N round wins" series. Rounds are short and chaotic, so
 * first-to-3 (rather than best-of-3) gives every player room for a comeback
 * and guarantees a clear champion. A drawn round awards no point and the same
 * round number is replayed.
 */
export class Series {
  constructor(target = MATCH.ROUNDS_TO_WIN, players = []) {
    this.target = target;
    this.wins = new Map();
    this.roundNumber = 1;
    this.roundsPlayed = 0;
    this.championId = null;
    this.reset(players);
  }

  /** Clear all round wins and start again at round 1. */
  reset(players = []) {
    this.wins = new Map(players.map((player) => [player.id, 0]));
    this.roundNumber = 1;
    this.roundsPlayed = 0;
    this.championId = null;
  }

  winsFor(id) {
    return this.wins.get(id) ?? 0;
  }

  /** Plain `{ id: wins }` snapshot for the UI and debug state. */
  winsMap(players = []) {
    const out = {};
    for (const player of players) out[player.id] = this.winsFor(player.id);
    return out;
  }

  /**
   * Record a finished round.
   *
   * @param {{winnerId:string|null, isDraw:boolean}} result
   * @returns {{
   *   roundNumber:number,
   *   winnerId:string|null,
   *   isDraw:boolean,
   *   awarded:boolean,
   *   wins:number,
   *   championId:string|null,
   *   seriesOver:boolean,
   * }}
   */
  recordRound(result) {
    const roundNumber = this.roundNumber;
    const winnerId = result && !result.isDraw ? result.winnerId : null;

    if (!winnerId) {
      // Draw: nobody scores, the same round number is replayed.
      return {
        roundNumber,
        winnerId: null,
        isDraw: true,
        awarded: false,
        wins: 0,
        championId: null,
        seriesOver: false,
      };
    }

    const wins = this.winsFor(winnerId) + 1;
    this.wins.set(winnerId, wins);
    this.roundsPlayed += 1;
    const seriesOver = wins >= this.target;
    const championId = seriesOver ? winnerId : null;
    if (seriesOver) this.championId = championId;
    this.roundNumber += 1;

    return {
      roundNumber,
      winnerId,
      isDraw: false,
      awarded: true,
      wins,
      championId,
      seriesOver,
    };
  }
}
