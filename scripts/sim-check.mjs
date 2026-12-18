/**
 * Headless physics smoke test (Node):
 *   node scripts/sim-check.mjs
 *
 * Exercises the same PhysicsWorld + Vehicle controller the game uses, without
 * a browser. Requires Rapier's WASM build, which is why it runs async.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { PhysicsWorld } from '../src/physics/PhysicsWorld.js';
import { Vehicle } from '../src/physics/Vehicle.js';
import { BOOST, CAR, MATCH, PLAYER_DEFS, SIMULATION, getSpawns } from '../src/config.js';
import { ARENA } from '../src/arena/profile.js';
import { PlayerManager, computeResult } from '../src/game/PlayerManager.js';
import { Series } from '../src/game/Series.js';

await RAPIER.init();
const DT = SIMULATION.FIXED_DT;
const NO_INPUT = Object.freeze({ throttle: 0, steer: 0 });
const HOLD_INPUT = Object.freeze({ throttle: 0, steer: 0, hold: true });

/** Build a world with `count` active cars already on their spawn spots. */
function createWorld(count = 2) {
  const physics = new PhysicsWorld(RAPIER);
  const spawns = getSpawns(count);
  const cars = PLAYER_DEFS.slice(0, count).map((def, i) => {
    const car = new Vehicle(physics.createCar(def.id), def);
    car.reset(spawns[i].x, spawns[i].z, spawns[i].yaw);
    return car;
  });
  return { physics, cars, spawns };
}

function isOut(car) {
  const p = car.getPosition();
  return Math.hypot(p.x, p.z) > ARENA.R_EDGE + 0.22 || p.y < ARENA.FALL_LIMIT;
}

/** Advance one fixed step; resolves bumper impacts exactly like Game.js does. */
function step(physics, cars, inputs, onImpact = null) {
  for (let i = 0; i < cars.length; i++) {
    cars[i].step(DT, inputs[i] ?? NO_INPUT);
  }
  for (const car of cars) car.capturePrevVelocity();
  const contacts = physics.step();
  for (const contact of contacts) {
    const a = cars.find((c) => c.id === contact.a);
    const b = cars.find((c) => c.id === contact.b);
    if (!a || !b || a.eliminated || b.eliminated) continue;
    const hit = physics.resolveCarImpact(a, b, CAR.bumperRestitution);
    if (hit) onImpact?.(hit, a, b);
  }
}

const results = [];
function check(name, passed, detail) {
  results.push(passed);
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
}

// 1. Cars rest still on their spawn spots for every player count.
for (const count of [2, 3, 4]) {
  const { physics, cars, spawns } = createWorld(count);
  for (let i = 0; i < 120; i++) step(physics, cars, cars.map(() => HOLD_INPUT));
  const drift = Math.max(
    ...cars.map((c, i) => Math.hypot(c.getPosition().x - spawns[i].x, c.getPosition().z - spawns[i].z)),
  );
  const speed = Math.max(...cars.map((c) => c.speed));
  check(`${count}P rest stability`, drift < 0.25 && speed < 0.1, `drift=${drift.toFixed(3)} speed=${speed.toFixed(3)}`);
}

// 2. Full throttle straight across the bowl boosts through the middle, climbs
//    the far wall and drops over the rim.
{
  const { physics, cars } = createWorld(2);
  cars[0].reset(-3.8, 0, Math.PI / 2);
  cars[1].park();
  let outT = null;
  let maxSpeed = 0;
  let maxForward = 0;
  let boostT = null;
  let boostTicks = 0;
  for (let i = 0; i < 60 * 6; i++) {
    step(physics, cars, [{ throttle: 1, steer: 0 }, NO_INPUT]);
    if (cars[0].consumeBoost()) boostT = (i + 1) * DT;
    if (cars[0].boostTimer > 0) boostTicks++;
    maxForward = Math.max(maxForward, cars[0].forwardSpeed);
    const v = cars[0].getVelocity();
    maxSpeed = Math.max(maxSpeed, Math.hypot(v.x, v.y, v.z));
    if (isOut(cars[0])) {
      outT = (i + 1) * DT;
      break;
    }
  }
  check('straight launch exits bowl', outT !== null && outT < 4, `outT=${outT?.toFixed(2)}s maxSpeed=${maxSpeed.toFixed(1)} (limit ${CAR.maxSpeed})`);
  check('centre pad boosts from spawn', boostT !== null && boostT < 0.6 && boostTicks > 30, `boostT=${boostT?.toFixed(2)}s active=${(boostTicks * DT).toFixed(2)}s`);
  check('boost exceeds normal top speed', maxForward > CAR.maxSpeed + 1 && maxForward <= BOOST.speed + 1.5, `maxForward=${maxForward.toFixed(1)} boostCap=${BOOST.speed}`);
  check('boost expires', cars[0].boostTimer === 0 || outT !== null, `timer=${cars[0].boostTimer.toFixed(2)}`);
}

// 3. Normal top speed (no centre crossing) still respects CAR.maxSpeed:
//    start from the rim-side facing outward? Instead drive around the outside
//    of the boost ring and confirm the pad never fires.
{
  const { physics, cars } = createWorld(2);
  const spawn = { x: -9, z: 6, yaw: 0 };
  cars[0].reset(spawn.x, spawn.z, spawn.yaw);
  cars[1].park();
  let boosted = false;
  let maxForward = 0;
  for (let i = 0; i < 60 * 2; i++) {
    step(physics, cars, [{ throttle: 1, steer: 1 }, NO_INPUT]);
    if (cars[0].consumeBoost()) boosted = true;
    maxForward = Math.max(maxForward, cars[0].forwardSpeed);
  }
  check('no boost when avoiding the centre ring', !boosted && maxForward < CAR.maxSpeed + 0.6, `boosted=${boosted} maxForward=${maxForward.toFixed(1)}`);
}

// 4. Full-lock full-throttle orbits stay controllable, including a boosted car
//    that clips the centre pad during the loop.
for (const steer of [1, -1]) {
  const { physics, cars } = createWorld(2);
  cars[1].park();
  let outT = null;
  let maxR = 0;
  for (let i = 0; i < 60 * 12; i++) {
    step(physics, cars, [{ throttle: 1, steer }, NO_INPUT]);
    const p = cars[0].getPosition();
    maxR = Math.max(maxR, Math.hypot(p.x, p.z));
    if (isOut(cars[0])) {
      outT = (i + 1) * DT;
      break;
    }
  }
  check(`full-lock orbit (steer ${steer > 0 ? 'right' : 'left'})`, outT === null && maxR < ARENA.R_CREST, `survived 12s=${outT === null} maxR=${maxR.toFixed(1)} crest=${ARENA.R_CREST}`);
}

// 5. Head-on collision: bouncy (restitution 0.9 + bonus), cars separate.
{
  const { physics, cars } = createWorld(2);
  cars[0].reset(-10, 0, Math.PI / 2);
  cars[1].reset(10, 0, -Math.PI / 2);
  let impact = null;
  let separating = false;
  for (let i = 0; i < 60 * 3; i++) {
    step(physics, cars, [{ throttle: impact ? 0 : 1, steer: 0 }, { throttle: impact ? 0 : 1, steer: 0 }], (hit) => {
      if (!impact) impact = { t: (i + 1) * DT, hit };
    });
    if (impact && !separating) {
      const a = cars[0].getVelocity();
      const b = cars[1].getVelocity();
      // After the bounce the cars should be flying away from each other.
      separating = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > 12;
    }
  }
  check('head-on collision bounces', Boolean(impact) && separating, `t=${impact?.t.toFixed(2)}s approach=${impact?.hit.approach.toFixed(1)} separating=${separating}`);
}

// 6. A solid charge near the outer slope knocks the victim out of the bowl.
{
  const { physics, cars } = createWorld(2);
  cars[0].reset(1.5, 0, Math.PI / 2);
  cars[1].reset(15.2, 0, -Math.PI / 2);
  let hitT = null;
  let outT = null;
  let attackerOut = false;
  for (let i = 0; i < 60 * 6; i++) {
    step(
      physics,
      cars,
      [{ throttle: hitT === null ? 1 : 0, steer: 0 }, NO_INPUT],
      () => {
        if (hitT === null) hitT = (i + 1) * DT;
      },
    );
    if (outT === null && isOut(cars[1])) outT = (i + 1) * DT;
    if (isOut(cars[0])) attackerOut = true;
    if (outT !== null && hitT !== null) break;
  }
  check(
    'rim-side charge knocks rival out',
    hitT !== null && outT !== null && !attackerOut,
    `hit=${hitT?.toFixed(2)}s out=${outT?.toFixed(2)}s delay=${hitT && outT ? (outT - hitT).toFixed(2) : '-'}s attackerOut=${attackerOut}`,
  );
}

// 7. A boosted charge from the centre ring blasts a rim-side rival out.
{
  const { physics, cars } = createWorld(2);
  // Start on the far side of the boost ring, aimed straight through it at the
  // rival parked near the opposite slope.
  cars[0].reset(-6.5, 0, Math.PI / 2);
  cars[1].reset(15.2, 0, -Math.PI / 2);
  let boostT = null;
  let hitT = null;
  let outT = null;
  let attackerOut = false;
  let peakSpeed = 0;
  for (let i = 0; i < 60 * 6; i++) {
    step(
      physics,
      cars,
      [{ throttle: hitT === null ? 1 : 0, steer: 0 }, NO_INPUT],
      () => {
        if (hitT === null) hitT = (i + 1) * DT;
      },
    );
    if (cars[0].consumeBoost()) boostT = (i + 1) * DT;
    peakSpeed = Math.max(peakSpeed, cars[0].speed);
    if (outT === null && isOut(cars[1])) outT = (i + 1) * DT;
    if (isOut(cars[0])) attackerOut = true;
    if (outT !== null && hitT !== null) break;
  }
  check(
    'boosted charge knocks rival out',
    boostT !== null && hitT !== null && outT !== null && !attackerOut,
    `boost=${boostT?.toFixed(2)}s hit=${hitT?.toFixed(2)}s out=${outT?.toFixed(2)}s peak=${peakSpeed.toFixed(1)} attackerOut=${attackerOut}`,
  );
}

// 8. 3P / 4P spawns are spread out, face the centre and start armed (but not
//    boosting) so the first pass through the middle is rewarded.
for (const count of [3, 4]) {
  const { cars, spawns } = createWorld(count);
  let minGap = Infinity;
  let maxYawErr = 0;
  let touching = false;
  for (let i = 0; i < count; i++) {
    const p = cars[i].getPosition();
    const r = Math.hypot(p.x, p.z);
    const toCentre = Math.atan2(-p.x, -p.z);
    let err = Math.atan2(Math.sin(cars[i].yaw - toCentre), Math.cos(cars[i].yaw - toCentre));
    err = Math.abs(err);
    maxYawErr = Math.max(maxYawErr, err);
    if (!cars[i].boostArmed || cars[i].boostTimer > 0 || r <= ARENA.R_BOOST) touching = true;
    for (let j = i + 1; j < count; j++) {
      const q = cars[j].getPosition();
      minGap = Math.min(minGap, Math.hypot(p.x - q.x, p.z - q.z));
    }
  }
  check(
    `${count}P spawn layout`,
    minGap > CAR.radius * 2.2 && maxYawErr < 0.01 && !touching,
    `minGap=${minGap.toFixed(2)} yawErr=${maxYawErr.toFixed(3)} startedBad=${touching}`,
  );
}

// 9. Result rules when cars fall out: the car that falls LAST wins, a car
//    that falls before the last survivor still loses, and only a same-step
//    knockout is a draw.
{
  // 2P: P1 falls first (P2 is still in), then P2 tumbles out during the
  // finishing beat -> P2 fell later, so P2 wins.
  const roster = new PlayerManager(PLAYER_DEFS);
  roster.setCount(2);
  roster.eliminate(0, roster.nextEliminationRound());
  const provisional = computeResult(roster.players);
  roster.eliminate(1, roster.nextEliminationRound());
  const final = computeResult(roster.players);
  check(
    'later fall wins after rival went out first',
    provisional.winnerId === 'p2' && !provisional.isDraw && final.winnerId === 'p2' && !final.isDraw,
    `provisional=${provisional.winnerId} final=${final.winnerId} draw=${final.isDraw}`,
  );
}
{
  // 2P: both cars go out in the same physics step -> no "first" -> draw.
  const roster = new PlayerManager(PLAYER_DEFS);
  roster.setCount(2);
  const round = roster.nextEliminationRound();
  roster.eliminate(0, round);
  roster.eliminate(1, round);
  const result = computeResult(roster.players);
  check('same-step double knockout is a draw', result.isDraw && result.winnerId === null, `draw=${result.isDraw} winner=${result.winnerId}`);
}
{
  // 4P: P1 out, then P2 and P3 out together, then P4 last -> P4 wins.
  // If P2 is instead the final car to fall after P1/P3/P4, P2 wins.
  const roster = new PlayerManager(PLAYER_DEFS);
  roster.setCount(4);
  roster.eliminate(0, roster.nextEliminationRound());
  roster.eliminate(2, roster.nextEliminationRound());
  roster.eliminate(3, roster.nextEliminationRound());
  const beforeLast = computeResult(roster.players);
  roster.eliminate(1, roster.nextEliminationRound());
  const afterLast = computeResult(roster.players);
  check(
    '4P last car to fall wins',
    beforeLast.winnerId === 'p2' && afterLast.winnerId === 'p2' && !afterLast.isDraw,
    `before=${beforeLast.winnerId} after=${afterLast.winnerId}`,
  );
}
{
  // 4P: the last two survivors fall in the same step -> draw.
  const roster = new PlayerManager(PLAYER_DEFS);
  roster.setCount(4);
  roster.eliminate(0, roster.nextEliminationRound());
  roster.eliminate(3, roster.nextEliminationRound());
  const round = roster.nextEliminationRound();
  roster.eliminate(1, round);
  roster.eliminate(2, round);
  const result = computeResult(roster.players);
  check('4P same-step final fall is a draw', result.isDraw && result.winnerId === null, `draw=${result.isDraw} winner=${result.winnerId}`);
}
{
  // Reset clears elimination ordering between matches.
  const roster = new PlayerManager(PLAYER_DEFS);
  roster.setCount(2);
  roster.eliminate(0, roster.nextEliminationRound());
  roster.eliminate(1, roster.nextEliminationRound());
  roster.reset();
  const clean = roster.players.every((p) => p.alive && p.eliminatedAt === null);
  const result = computeResult(roster.players);
  check('reset clears elimination order', clean && roster.eliminationRound === 0 && result.isDraw && result.winnerId === null, `clean=${clean} round=${roster.eliminationRound}`);
}

// 10. Series format: first to 3 round wins takes the match, a draw awards
//     nothing and replays the same round number, and reset clears everything.
{
  const roster = new PlayerManager(PLAYER_DEFS);
  roster.setCount(2);
  const series = new Series(MATCH.ROUNDS_TO_WIN, roster.players);
  const win = (id) => ({ winnerId: id, isDraw: false });
  const draw = { winnerId: null, isDraw: true };

  const r1 = series.recordRound(win('p1'));
  const r2 = series.recordRound(win('p2'));
  const r3 = series.recordRound(win('p1'));
  const r4 = series.recordRound(draw);
  const r5 = series.recordRound(win('p1'));

  check(
    'first to 3 wins the series',
    r1.awarded && r1.roundNumber === 1 && r1.wins === 1 && !r1.seriesOver &&
      r2.roundNumber === 2 && r2.wins === 1 &&
      r3.roundNumber === 3 && r3.wins === 2 && !r3.seriesOver &&
      !r4.awarded && r4.roundNumber === 4 && r4.winnerId === null &&
      r5.wins === 3 && r5.seriesOver && r5.championId === 'p1' &&
      series.championId === 'p1' && series.roundsPlayed === 4 &&
      series.winsFor('p1') === 3 && series.winsFor('p2') === 1,
    `wins=${JSON.stringify(series.winsMap(roster.players))} champion=${series.championId}`,
  );
}
{
  const roster = new PlayerManager(PLAYER_DEFS);
  roster.setCount(4);
  const series = new Series(MATCH.ROUNDS_TO_WIN, roster.players);
  const order = ['p1', 'p2', 'p1', 'p4', 'p1'];
  const outcomes = order.map((id) => series.recordRound({ winnerId: id, isDraw: false }));
  check(
    '4P series tracks every player and stops at 3',
    outcomes[3].wins === 1 &&
      outcomes[4].seriesOver &&
      outcomes[4].championId === 'p1' &&
      series.winsFor('p2') === 1 &&
      series.winsFor('p3') === 0 &&
      series.winsFor('p4') === 1,
    `wins=${JSON.stringify(series.winsMap(roster.players))}`,
  );
}
{
  const roster = new PlayerManager(PLAYER_DEFS);
  roster.setCount(2);
  const series = new Series(MATCH.ROUNDS_TO_WIN, roster.players);
  const draw = series.recordRound({ winnerId: null, isDraw: true });
  const win = series.recordRound({ winnerId: 'p2', isDraw: false });
  series.reset(roster.players);
  check(
    'drawn round replays and reset clears the series',
    !draw.awarded &&
      draw.roundNumber === 1 &&
      win.roundNumber === 1 &&
      win.wins === 1 &&
      series.winsMap(roster.players).p1 === 0 &&
      series.winsMap(roster.players).p2 === 0 &&
      series.roundNumber === 1 &&
      series.championId === null &&
      series.roundsPlayed === 0,
    `drawRound=${draw.roundNumber} winRound=${win.roundNumber} round=${series.roundNumber}`,
  );
}

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exitCode = failed === 0 ? 0 : 1;
