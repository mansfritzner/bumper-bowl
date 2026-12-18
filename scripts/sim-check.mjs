/**
 * Headless physics smoke test (Node):
 *   node scripts/sim-check.mjs
 *
 * Exercises the same PhysicsWorld + Vehicle controller the game uses, without
 * a browser. Requires Rapier's WASM build, which is why it runs async.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { PhysicsWorld } from '../src/physics/PhysicsWorld.js';
import { Vehicle } from '../src/physics/Vehicle.js';
import { BOOST, CAR, GAME_FEEL, MATCH, PLAYER_DEFS, SIMULATION, getSpawns } from '../src/config.js';
import { ARENA } from '../src/arena/profile.js';
import { PlayerManager, computeResult } from '../src/game/PlayerManager.js';
import { Series } from '../src/game/Series.js';
import { Settings, SETTINGS_KEY } from '../src/game/Settings.js';
import { InputManager } from '../src/game/InputManager.js';
import { AIDriver } from '../src/game/AIDriver.js';
import { TimeFeel } from '../src/game/TimeFeel.js';
import {
  MusicPlayer,
  MUSIC_STAGE,
  MUSIC_STEPS,
  musicEventsForStep,
  musicStageForAlive,
} from '../src/game/MusicPlayer.js';
import { IMPACT_FX, impactFeedback } from '../src/game/ImpactFeedback.js';
import { CameraRig } from '../src/rendering/CameraRig.js';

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

// ---- Settings persistence ----------------------------------------------

function makeStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      data[key] = String(value);
    },
  };
}

{
  const storage = makeStorage();
  const settings = new Settings(storage);
  const defaults = settings.muted === false && settings.mode === 2;
  settings.setMuted(true);
  settings.setMode(1);
  const saved = JSON.parse(storage.data[SETTINGS_KEY]);
  const reloaded = new Settings(storage);
  settings.setMode(4);
  const reloaded2 = new Settings(storage);
  check(
    'settings persist mute and selected mode',
    defaults &&
      saved.muted === true &&
      saved.mode === 1 &&
      reloaded.muted === true &&
      reloaded.mode === 1 &&
      reloaded2.muted === true &&
      reloaded2.mode === 4,
    `saved=${JSON.stringify(saved)} reloaded=${reloaded2.muted}/${reloaded2.mode}`,
  );
}
{
  const storage = makeStorage({ [SETTINGS_KEY]: JSON.stringify({ muted: 'yes', mode: 99 }) });
  const invalid = new Settings(storage);
  const invalidOk = invalid.muted === false && invalid.mode === 2;
  storage.setItem(SETTINGS_KEY, '{definitely not json');
  const corrupt = new Settings(storage);
  const corruptOk = corrupt.muted === false && corrupt.mode === 2;
  const throwing = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
  };
  const blocked = new Settings(throwing);
  blocked.setMode(3);
  blocked.setMuted(true);
  const blockedOk = blocked.mode === 3 && blocked.muted === true;
  const none = new Settings(null);
  check(
    'settings reject corrupt values and survive blocked storage',
    invalidOk && corruptOk && blockedOk && none.mode === 2 && none.muted === false,
    `invalid=${invalidOk} corrupt=${corruptOk} blocked=${blockedOk}`,
  );
}

// ---- Solo / mode rosters ------------------------------------------------

{
  const roster = new PlayerManager(PLAYER_DEFS);
  roster.setMode(1);
  const spawns = getSpawns(2);
  const players = roster.players;
  const solo =
    roster.mode === 1 &&
    roster.count === 2 &&
    players.length === 2 &&
    players[0].bot === false &&
    players[1].bot === true &&
    players[0].spawn.x === spawns[0].x &&
    players[1].spawn.x === spawns[1].x;
  const changedTo2 = roster.setMode(2);
  const duo =
    changedTo2 &&
    roster.mode === 2 &&
    roster.count === 2 &&
    roster.players.length === 2 &&
    roster.players.every((player) => player.bot === false);
  const changedTo4 = roster.setMode(4);
  const four =
    changedTo4 &&
    roster.mode === 4 &&
    roster.count === 4 &&
    roster.players.every((player) => player.bot === false);
  const noChange = roster.setMode(4) === false;
  const three = roster.setMode(3) && roster.count === 3 && roster.players.length === 3;
  const series = new Series(MATCH.ROUNDS_TO_WIN, players);
  const soloWin = series.recordRound({ winnerId: 'p2', isDraw: false });
  check(
    'modes 1P vs CPU and 2P-4P rosters',
    solo && duo && four && noChange && three && soloWin.wins === 1 && soloWin.championId === null,
    `solo=${solo} duo=${duo} four=${four} noChange=${noChange}`,
  );
}

// ---- Input bindings + gamepad support -----------------------------------

{
  const input = new InputManager({ getGamepads: () => null });
  for (const def of PLAYER_DEFS) input.addPlayer(def.index, def.controls);

  const press = (...codes) => {
    input.down.clear();
    for (const code of codes) input.down.add(code);
  };
  press('KeyT');
  const tfghUp = input.getPlayerInput(3);
  press('KeyG');
  const tfghDown = input.getPlayerInput(3);
  press('KeyF');
  const tfghLeft = input.getPlayerInput(3);
  press('KeyH');
  const tfghRight = input.getPlayerInput(3);
  press('Digit8');
  const rowUp = input.getPlayerInput(3);
  press('Digit5');
  const rowDown = input.getPlayerInput(3);
  press('Digit4');
  const rowLeft = input.getPlayerInput(3);
  press('Digit6');
  const rowRight = input.getPlayerInput(3);
  press('Numpad8');
  const padUp = input.getPlayerInput(3);
  press('Numpad5');
  const padDown = input.getPlayerInput(3);
  press('Numpad4');
  const padLeft = input.getPlayerInput(3);
  press('Numpad6');
  const padRight = input.getPlayerInput(3);
  press('KeyW', 'KeyD', 'ArrowUp', 'KeyI');
  const allTogether =
    input.getPlayerInput(0).throttle === 1 &&
    input.getPlayerInput(0).steer === 1 &&
    input.getPlayerInput(1).throttle === 1 &&
    input.getPlayerInput(2).throttle === 1;
  check(
    'P4 alternate keys (TFGH, row digits, numpad) read simultaneously',
    tfghUp.throttle === 1 &&
      tfghDown.throttle === -1 &&
      tfghLeft.steer === -1 &&
      tfghRight.steer === 1 &&
      rowUp.throttle === 1 &&
      rowDown.throttle === -1 &&
      rowLeft.steer === -1 &&
      rowRight.steer === 1 &&
      padUp.throttle === 1 &&
      padDown.throttle === -1 &&
      padLeft.steer === -1 &&
      padRight.steer === 1 &&
      allTogether,
    `tfgh=${tfghUp.throttle}/${tfghDown.throttle}/${tfghLeft.steer}/${tfghRight.steer} row=${rowUp.throttle}/${rowRight.steer} numpad=${padUp.throttle}/${padLeft.steer} all=${allTogether}`,
  );
}

function makePad(index, id = `pad-${index}`) {
  return {
    index,
    id,
    connected: true,
    mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  };
}

function setBtn(pad, button, value) {
  pad.buttons[button] = { pressed: value > 0.5, value };
}

{
  let pads = [];
  const input = new InputManager({ getGamepads: () => pads });
  for (const def of PLAYER_DEFS) input.addPlayer(def.index, def.controls);
  const noPads = input.pollGamepads() === false;

  const padB = makePad(3, 'pad-B');
  const padA = makePad(1, 'pad-A');
  pads = [null, padA, null, padB];
  const firstPoll = input.pollGamepads();
  const assignments = input.getPadAssignments();
  const assignedInOrder =
    assignments[0] === 1 && assignments[1] === 3 && assignments[2] === null && assignments[3] === null;

  // padA drives P1; padB is isolated to P2.
  padA.axes[0] = 0.8;
  padA.axes[1] = -0.6;
  input.pollGamepads();
  const stick = input.getPlayerInput(0);
  setBtn(padA, 0, 1);
  padA.axes[0] = 0;
  padA.axes[1] = 0;
  input.pollGamepads();
  const btnA = input.getPlayerInput(0);
  setBtn(padA, 0, 0);
  setBtn(padA, 1, 1);
  input.pollGamepads();
  const btnB = input.getPlayerInput(0);
  setBtn(padA, 1, 0);
  setBtn(padA, 7, 0.7);
  input.pollGamepads();
  const triggerRT = input.getPlayerInput(0);
  setBtn(padA, 7, 0);
  setBtn(padA, 6, 0.9);
  input.pollGamepads();
  const triggerLT = input.getPlayerInput(0);
  setBtn(padA, 6, 0);
  setBtn(padA, 15, 1);
  input.pollGamepads();
  const dpadRight = input.getPlayerInput(0);
  setBtn(padA, 15, 0);
  setBtn(padA, 14, 1);
  input.pollGamepads();
  const dpadLeft = input.getPlayerInput(0);
  setBtn(padA, 14, 0);
  padA.axes[0] = 0.12;
  padA.axes[1] = -0.15;
  input.pollGamepads();
  const deadzone = input.getPlayerInput(0);

  setBtn(padB, 0, 1);
  input.pollGamepads();
  const p2 = input.getPlayerInput(1);
  const p1Idle = input.getPlayerInput(0);

  padA.axes[0] = 0.6;
  input.down.add('KeyS');
  input.pollGamepads();
  const merged = input.getPlayerInput(0);
  input.down.clear();

  check(
    'gamepads auto-assign in order, map standard controls and merge with keys',
    noPads &&
      firstPoll &&
      assignedInOrder &&
      Math.abs(stick.steer - (0.8 - 0.22) / 0.78) < 0.01 &&
      Math.abs(stick.throttle - (0.6 - 0.22) / 0.78) < 0.01 &&
      btnA.throttle === 1 &&
      btnB.throttle === -1 &&
      Math.abs(triggerRT.throttle - 0.7) < 0.001 &&
      Math.abs(triggerLT.throttle + 0.9) < 0.001 &&
      dpadRight.steer === 1 &&
      dpadLeft.steer === -1 &&
      deadzone.throttle === 0 &&
      deadzone.steer === 0 &&
      p2.throttle === 1 &&
      p1Idle.throttle === 0 &&
      p1Idle.steer === 0 &&
      merged.throttle === -1 &&
      merged.steer > 0.4 &&
      merged.steer < 0.55,
    `assign=${JSON.stringify(assignments)} stick=${stick.throttle.toFixed(2)}/${stick.steer.toFixed(2)} merged=${merged.throttle.toFixed(2)}/${merged.steer.toFixed(2)}`,
  );
}
{
  let pads = [];
  const input = new InputManager({ getGamepads: () => pads });
  for (const def of PLAYER_DEFS) input.addPlayer(def.index, def.controls);

  const p0 = makePad(0, 'pad-0');
  setBtn(p0, 0, 1); // Held on connection: must not fire a confirm edge.
  pads = [p0];
  input.pollGamepads();
  const noInitialEdge = !input.wasPressed('GamepadA') && !input.wasPressed('GamepadStart');
  setBtn(p0, 0, 0);
  input.pollGamepads();
  input.endFrame();
  setBtn(p0, 0, 1);
  input.pollGamepads();
  const edgeA = input.wasPressed('GamepadA') && !input.wasPressed('GamepadStart');
  input.endFrame();
  input.pollGamepads();
  const noRepeatEdge = !input.wasPressed('GamepadA');
  setBtn(p0, 0, 0);
  input.pollGamepads();
  setBtn(p0, 9, 1);
  input.pollGamepads();
  const edgeStart = input.wasPressed('GamepadStart');
  input.endFrame();

  pads = [null];
  const changedOnDisconnect = input.pollGamepads();
  const freed = input.getPadAssignments().every((slot) => slot === null);

  const p2 = makePad(2, 'pad-2');
  pads = [p0, null, p2];
  input.pollGamepads();
  const reconnected = input.getPadAssignments();
  const restored = reconnected[0] === 0 && reconnected[1] === 2;

  // Extra pads beyond four players are ignored safely.
  pads = [p0, p2, makePad(3, 'pad-3'), makePad(4, 'pad-4'), makePad(5, 'pad-5')];
  const extraPoll = input.pollGamepads();
  const fiveOk = extraPoll && input.getPadAssignments().every((slot) => slot !== null);

  check(
    'gamepad confirm edges, disconnect/reconnect and 4-pad cap',
    noInitialEdge && edgeA && noRepeatEdge && edgeStart && changedOnDisconnect && freed && restored && fiveOk,
    `edgeA=${edgeA} edgeStart=${edgeStart} freed=${freed} restored=${JSON.stringify(reconnected)} cap=${fiveOk}`,
  );
}

// ---- AI driver ----------------------------------------------------------

function runAIScenario({
  count = 2,
  seconds = 10,
  aiIndices = [1],
  seed = 1,
  human = null,
  spawns = null,
  onStep = null,
}) {
  const { physics, cars } = createWorld(count);
  if (spawns) {
    for (let i = 0; i < spawns.length; i++) {
      if (spawns[i]) cars[i].reset(spawns[i].x, spawns[i].z, spawns[i].yaw);
    }
  }
  const ais = new Map(aiIndices.map((i) => [i, new AIDriver(undefined, seed + i * 101)]));
  const outAt = cars.map(() => null);
  const boosts = cars.map(() => 0);
  const modes = new Set();
  let impacts = 0;
  const steps = Math.round(seconds / DT);

  for (let stepIndex = 0; stepIndex < steps; stepIndex++) {
    const alive = cars.map((c, i) => !c.eliminated && !isOut(c));
    const inputs = cars.map((car, i) => {
      if (car.eliminated) return null;
      if (ais.has(i) && alive[i]) {
        const rivals = cars.filter((c, j) => j !== i && alive[j]);
        const driver = ais.get(i);
        const input = driver.update(DT, car, rivals);
        modes.add(driver.mode);
        return input;
      }
      if (human && i === 0 && alive[i]) return human(car, cars, stepIndex);
      return NO_INPUT;
    });
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      car.step(DT, car.eliminated ? null : inputs[i] ?? HOLD_INPUT);
      if (car.consumeBoost()) boosts[i] += 1;
    }
    for (const car of cars) car.capturePrevVelocity();
    const contacts = physics.step();
    for (const contact of contacts) {
      const a = cars.find((c) => c.id === contact.a);
      const b = cars.find((c) => c.id === contact.b);
      if (!a || !b || a.eliminated || b.eliminated) continue;
      const hit = physics.resolveCarImpact(a, b, CAR.bumperRestitution);
      if (hit) impacts += 1;
    }
    for (let i = 0; i < cars.length; i++) {
      if (outAt[i] === null && isOut(cars[i])) {
        outAt[i] = (stepIndex + 1) * DT;
        cars[i].eliminate();
      }
    }
    onStep?.(stepIndex, cars, ais, outAt);
  }
  return { cars, ais, outAt, boosts, modes, impacts };
}

{
  const run = runAIScenario({ count: 2, seconds: 8, aiIndices: [1], seed: 1 });
  const driver = run.ais.get(1);
  const dummyOut = run.outAt[0] !== null;
  check(
    'AI hunts the centre boost and attacks the nearest rival',
    run.boosts[1] >= 1 &&
      driver.boostUses >= 1 &&
      run.modes.has('charge') &&
      run.modes.has('strike') &&
      run.impacts >= 1 &&
      run.outAt[1] === null,
    `boosts=${run.boosts[1]} impacts=${run.impacts} modes=${[...run.modes].join(',')} dummyOut=${dummyOut ? run.outAt[0].toFixed(2) + 's' : '-' } aiOut=${run.outAt[1] ?? '-'}`,
  );
}
{
  let knockouts = 0;
  let selfOuts = 0;
  const details = [];
  for (const seed of [1, 2, 4, 5]) {
    const run = runAIScenario({ count: 2, seconds: 10, aiIndices: [1], seed });
    if (run.outAt[0] !== null && run.outAt[1] === null) knockouts += 1;
    if (run.outAt[1] !== null) selfOuts += 1;
    details.push(run.outAt[0] === null ? '-' : run.outAt[0].toFixed(1));
  }
  const p4 = runAIScenario({ count: 4, seconds: 20, aiIndices: [3], seed: 1 });
  const p4DummiesOut = p4.outAt.slice(0, 3).filter((t) => t !== null).length;
  check(
    'AI knocks passive rivals out while staying in the bowl',
    knockouts >= 3 && selfOuts === 0 && p4DummiesOut >= 1 && p4.outAt[3] === null,
    `2P=${details.join('/')} knockouts=${knockouts} selfOuts=${selfOuts} 4P dummiesOut=${p4DummiesOut} aiOut=${p4.outAt[3] ?? '-'}`,
  );
}
{
  const rimSpawn = { x: 15.5, z: 0, yaw: Math.PI / 2 }; // Near the rim, facing straight out.
  let survived = 0;
  let earlyOrbit = 0;
  for (const seed of [1, 2, 3]) {
    let orbited = false;
    const run = runAIScenario({
      count: 2,
      seconds: 6,
      aiIndices: [1],
      seed,
      spawns: [getSpawns(2)[0], rimSpawn],
      onStep(stepIndex, cars, ais) {
        if (stepIndex === 6) {
          const driver = ais.get(1);
          orbited = driver.evading && driver.mode === 'orbit';
        }
      },
    });
    if (run.outAt[1] === null) survived += 1;
    if (orbited) earlyOrbit += 1;
  }
  check(
    'AI steers inward and survives when spawned near the rim facing out',
    survived === 3 && earlyOrbit === 3,
    `survived=${survived}/3 orbit=${earlyOrbit}/3`,
  );
}
{
  // A simple human pursuer (aims at the AI, full throttle, backs off near the
  // rim) should be able to win rounds: the bot is meant to be beatable.
  const pursuit = (car, cars) => {
    const rival = cars[1];
    if (rival.eliminated) return NO_INPUT;
    const p = car.getPosition();
    const rp = rival.getPosition();
    const rv = rival.getVelocity();
    const targetYaw = Math.atan2(rp.x + rv.x * 0.25 - p.x, rp.z + rv.z * 0.25 - p.z);
    let err = targetYaw - car.yaw;
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;
    const steer = Math.max(-1, Math.min(1, -err * 3));
    const r = Math.hypot(p.x, p.z);
    const ux = r > 0 ? p.x / r : 0;
    const uz = r > 0 ? p.z / r : 0;
    const v = car.getVelocity();
    const vOut = v.x * ux + v.z * uz;
    return { throttle: r > 12 && vOut > 2 ? 0.2 : 1, steer };
  };
  let humanWins = 0;
  const detail = [];
  for (const seed of [4, 5]) {
    const run = runAIScenario({ count: 2, seconds: 24, aiIndices: [1], seed, human: pursuit });
    if (run.outAt[1] !== null && run.outAt[0] === null) humanWins += 1;
    detail.push(run.outAt[1] === null ? '-' : run.outAt[1].toFixed(1));
  }
  check(
    'AI is beatable by an aggressive human-style pursuer',
    humanWins >= 1,
    `humanWins=${humanWins}/2 aiOutAt=${detail.join('/')}`,
  );
}

// ---- Game feel: time scale, camera, music, impact feedback --------------

{
  const feel = new TimeFeel();
  const restScale = feel.update(1 / 60);
  feel.triggerKnockout();
  let hitstopFrames = 0;
  let slowFrames = 0;
  let minScale = 1;
  let recoveredAt = null;
  for (let i = 0; i < 120; i++) {
    const scale = feel.update(1 / 60);
    if (scale === 0) hitstopFrames += 1;
    else if (scale < 0.999) {
      slowFrames += 1;
      minScale = Math.min(minScale, scale);
    }
    if (recoveredAt === null && scale === 1 && i > 0) recoveredAt = (i + 1) / 60;
  }
  check(
    'winning knockout hit-stop then slow-mo eases back to normal speed',
    restScale === 1 &&
      hitstopFrames >= 5 &&
      hitstopFrames <= 7 &&
      slowFrames >= 20 &&
      minScale <= 0.34 &&
      minScale >= 0.3 &&
      recoveredAt !== null &&
      recoveredAt > 0.45 &&
      recoveredAt < 0.65 &&
      feel.scale === 1,
    `hitstop=${hitstopFrames}f slowmo=${slowFrames}f min=${minScale.toFixed(2)} recovered=${recoveredAt?.toFixed(2)}s`,
  );
}

{
  const stages = [
    musicStageForAlive(4),
    musicStageForAlive(5),
    musicStageForAlive(3),
    musicStageForAlive(2),
    musicStageForAlive(1),
  ];
  const stageOk =
    stages[0] === MUSIC_STAGE.BASS &&
    stages[1] === MUSIC_STAGE.BASS &&
    stages[2] === MUSIC_STAGE.ARP &&
    stages[3] === MUSIC_STAGE.DUEL &&
    stages[4] === MUSIC_STAGE.DUEL;

  const counts = [MUSIC_STAGE.BASS, MUSIC_STAGE.ARP, MUSIC_STAGE.DUEL].map((stage) => {
    let bass = 0;
    let arp = 0;
    for (let step = 0; step < MUSIC_STEPS; step++) {
      for (const event of musicEventsForStep(step, stage)) {
        if (event.voice === 'bass') bass += 1;
        else arp += 1;
      }
    }
    return { bass, arp };
  });
  const layersOk =
    counts[0].bass > 0 &&
    counts[0].arp === 0 &&
    counts[1].bass === counts[0].bass &&
    counts[1].arp === 8 &&
    counts[2].bass === counts[0].bass &&
    counts[2].arp === 16 &&
    counts[2].arp > counts[1].arp;

  // Minimal Web Audio fake for the scheduler.
  const makeParam = (value = 0) => ({
    value,
    setValueAtTime(v) {
      this.value = v;
      return this;
    },
    exponentialRampToValueAtTime(v) {
      this.value = v;
      return this;
    },
    setTargetAtTime(v) {
      this.value = v;
      return this;
    },
    cancelScheduledValues() {
      return this;
    },
  });
  const makeNode = () => ({ connect(dest) { return dest; } });
  const fakeCtx = {
    currentTime: 0,
    oscillators: [],
    createGain() {
      const node = makeNode();
      node.gain = makeParam(1);
      return node;
    },
    createOscillator() {
      const node = makeNode();
      node.type = 'sine';
      node.frequency = makeParam(440);
      node.startTime = null;
      node.stopTime = null;
      node.start = (t) => { node.startTime = t; };
      node.stop = (t) => { node.stopTime = t; };
      fakeCtx.oscillators.push(node);
      return node;
    },
    createBiquadFilter() {
      const node = makeNode();
      node.type = 'lowpass';
      node.frequency = makeParam(350);
      node.Q = makeParam(1);
      return node;
    },
  };
  const destination = makeNode();
  const music = new MusicPlayer(fakeCtx, destination);
  const runFor = (seconds) => {
    const frames = Math.round(seconds * 60);
    for (let i = 0; i < frames; i++) {
      fakeCtx.currentTime += 1 / 60;
      music.update();
    }
  };
  const activeGain = () => music.out.gain.value;

  music.setStage(MUSIC_STAGE.BASS);
  music.setActive(true);
  runFor(2);
  const bassOsc = fakeCtx.oscillators.length;
  const bassHasArp = fakeCtx.oscillators.some((o) => o.type === 'square');
  const gainOn = activeGain();

  fakeCtx.oscillators.length = 0;
  music.setStage(MUSIC_STAGE.ARP);
  runFor(2);
  const arpOsc = fakeCtx.oscillators.length;
  const slowArps = fakeCtx.oscillators.filter((o) => o.type === 'square').length;

  fakeCtx.oscillators.length = 0;
  music.setStage(MUSIC_STAGE.DUEL);
  runFor(2);
  const duelOsc = fakeCtx.oscillators.length;
  const fastArps = fakeCtx.oscillators.filter((o) => o.type === 'square').length;

  music.setActive(false);
  const gainOff = activeGain();
  fakeCtx.oscillators.length = 0;
  runFor(1);
  const silentAfterStop = fakeCtx.oscillators.length === 0 && music.active === false;

  check(
    'dynamic music layers bassline, slow arpeggio and fast duel arpeggio',
    stageOk &&
      layersOk &&
      gainOn > 0.2 &&
      gainOff === 0 &&
      bassOsc > 0 &&
      !bassHasArp &&
      arpOsc > bassOsc &&
      slowArps > 0 &&
      duelOsc > arpOsc &&
      fastArps > slowArps &&
      silentAfterStop,
    `stage=${stages.join('/')} loops=${counts.map((c) => `${c.bass}b+${c.arp}a`).join(' ')} osc=${bassOsc}/${arpOsc}/${duelOsc} arps=${slowArps}/${fastArps}`,
  );
}

{
  const quiet = impactFeedback(1.5, { x: 2, y: 2, z: 0 });
  const tap = impactFeedback(4.5, { x: 2, y: 2, z: 0 });
  const centerHeavy = impactFeedback(30, { x: 2, y: 2, z: 0 });
  const rimLight = impactFeedback(4.5, { x: 14, y: 5, z: 0 });
  const rimHeavy = impactFeedback(30, { x: 14, y: 5, z: 0 });
  const kinds = rimHeavy?.bursts.map((b) => b.kind).join(',');
  const lip = rimHeavy?.bursts.find((b) => b.kind === 'rimLip')?.point;
  const lipRadius = lip ? Math.hypot(lip.x, lip.z) : 0;
  const rimBurstCount = rimHeavy?.bursts.reduce((sum, b) => sum + b.count, 0) ?? 0;
  const centerBurstCount = centerHeavy?.bursts.reduce((sum, b) => sum + b.count, 0) ?? 0;

  check(
    'impact feedback scales with relative speed and adds burst layers on rim hits',
    quiet === null &&
      tap !== null &&
      tap.bursts.length === 0 &&
      centerHeavy !== null &&
      centerHeavy.nearRim === false &&
      centerHeavy.bursts.length === 1 &&
      rimHeavy !== null &&
      rimHeavy.nearRim === true &&
      centerHeavy.strength > tap.strength &&
      rimHeavy.bursts.length === 3 &&
      kinds === 'hit,rimContact,rimLip' &&
      Math.abs(lipRadius - ARENA.R_CREST) < 0.01 &&
      lip.y > ARENA.H_CREST &&
      rimLight !== null &&
      rimLight.nearRim === true &&
      rimLight.bursts.some((b) => b.kind === 'rimLip') &&
      rimBurstCount > centerBurstCount &&
      rimHeavy.shake > centerHeavy.shake,
    `kinds=${kinds} particles=${centerBurstCount}->${rimBurstCount} lipR=${lipRadius.toFixed(2)} rimRadius=${IMPACT_FX.RIM_RADIUS}`,
  );
}

{
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 420);
  const rig = new CameraRig(camera);
  const winner = { x: 8, y: 2.5, z: -3 };
  rig.setMode('results');
  const tick = (frames, cars = [], targetWinner = winner) => {
    for (let i = 0; i < frames; i++) rig.update(1 / 60, 16 / 9, cars, targetWinner);
  };
  tick(120);
  const angle0 = Math.atan2(rig.pos.x - rig.target.x, rig.pos.z - rig.target.z);
  const radius0 = Math.hypot(rig.pos.x - rig.target.x, rig.pos.z - rig.target.z);
  const target0 = { x: rig.target.x, z: rig.target.z };
  tick(90); // 1.5 seconds
  const angle1 = Math.atan2(rig.pos.x - rig.target.x, rig.pos.z - rig.target.z);
  const radius1 = Math.hypot(rig.pos.x - rig.target.x, rig.pos.z - rig.target.z);
  let orbitDelta = angle1 - angle0;
  while (orbitDelta > Math.PI) orbitDelta -= Math.PI * 2;
  while (orbitDelta < -Math.PI) orbitDelta += Math.PI * 2;
  const expectedOrbit = GAME_FEEL.RESULTS_ORBIT_SPEED * 1.5;

  const camera2 = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 420);
  const rig2 = new CameraRig(camera2);
  rig2.setMode('game');
  const winnerCar = { eliminated: false, getPosition: () => ({ x: 0, y: 1.5, z: 0 }) };
  const faller = { id: 'p2', eliminated: true, getPosition: () => ({ x: 14, y: 5.2, z: 0 }) };
  for (let i = 0; i < 120; i++) rig2.update(1 / 60, 16 / 9, [winnerCar, faller]);
  const baseDist = rig2.pos.distanceTo(rig2.target);
  const baseFov = rig2.fov;
  const baseTargetX = rig2.target.x;
  rig2.focusOn(faller, GAME_FEEL.KNOCKOUT_ZOOM);
  let maxFocus = 0;
  let minDist = Infinity;
  let minFov = Infinity;
  let maxTargetX = baseTargetX;
  const focusFrames = Math.round(GAME_FEEL.KNOCKOUT_ZOOM * 60) + 6;
  for (let i = 0; i < focusFrames; i++) {
    rig2.update(1 / 60, 16 / 9, [winnerCar, faller]);
    maxFocus = Math.max(maxFocus, rig2._focusStrength);
    minDist = Math.min(minDist, rig2.pos.distanceTo(rig2.target));
    minFov = Math.min(minFov, rig2.fov);
    maxTargetX = Math.max(maxTargetX, rig2.target.x);
  }
  const focusReleased = rig2.focusVehicle === null && rig2._focusStrength === 0;
  for (let i = 0; i < 120; i++) rig2.update(1 / 60, 16 / 9, [winnerCar, faller]);
  const settledDist = rig2.pos.distanceTo(rig2.target);
  const settledTargetX = rig2.target.x;

  check(
    'results camera orbits continuously around bowl/champion and knockout zoom pushes in then releases',
    Math.abs(orbitDelta - expectedOrbit) < 0.25 &&
      Math.abs(radius1 - radius0) < 2 &&
      radius0 > 20 &&
      Math.abs(target0.x - winner.x * 0.35) < 1 &&
      Math.abs(target0.z - winner.z * 0.35) < 1 &&
      maxFocus > 0.85 &&
      minDist < baseDist * 0.84 &&
      minFov < baseFov - 1.5 &&
      maxTargetX > baseTargetX + 5 &&
      focusReleased &&
      Math.abs(settledDist - baseDist) < 2 &&
      Math.abs(settledTargetX - baseTargetX) < 1.5,
    `orbit=${orbitDelta.toFixed(2)}rad/${expectedOrbit.toFixed(2)} r=${radius0.toFixed(1)} zoom=${(minDist / baseDist).toFixed(2)}x fov=${baseFov.toFixed(1)}->${minFov.toFixed(1)} targetX=${baseTargetX.toFixed(1)}->${maxTargetX.toFixed(1)}`,
  );
}

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exitCode = failed === 0 ? 0 : 1;
