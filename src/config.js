/** Central tuning + palette for Bumper Bowl. */

export const PALETTE = Object.freeze({
  ink: '#16062f',
  deep: '#10052a',
  purple: '#3a1594',
  violet: '#7c45ff',
  blue: '#1f8cff',
  cyan: '#27d7ff',
  orange: '#ff7a24',
  green: '#8dff36',
  yellow: '#ffd23f',
  cream: '#fff4d9',
  magenta: '#ff5ad1',
});

export const PLAYER_COUNTS = Object.freeze([2, 3, 4]);
// Modes 1-4: 1P is solo human vs one CPU driver, 2P-4P are all human.
export const PLAYER_MODES = Object.freeze([1, 2, 3, 4]);
export const DEFAULT_MODE = 2;

export const PLAYER_DEFS = Object.freeze([
  {
    id: 'p1',
    index: 0,
    label: 'P1',
    name: 'TANGERINE',
    color: PALETTE.orange,
    lightColor: '#ffc23d',
    darkColor: '#a63a0a',
    controls: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'] },
    keyHints: { up: 'W', down: 'S', left: 'A', right: 'D' },
    role: 'DRIVE·REVERSE·STEER',
  },
  {
    id: 'p2',
    index: 1,
    label: 'P2',
    name: 'VOLT',
    color: PALETTE.green,
    lightColor: '#e6ff6b',
    darkColor: '#2d7d14',
    controls: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'] },
    keyHints: { up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT' },
    role: 'DRIVE·REVERSE·STEER',
  },
  {
    id: 'p3',
    index: 2,
    label: 'P3',
    name: 'COBALT',
    color: '#2aa9ff',
    lightColor: '#b8f1ff',
    darkColor: '#0a4f9c',
    controls: { up: ['KeyI'], down: ['KeyK'], left: ['KeyJ'], right: ['KeyL'] },
    keyHints: { up: 'I', down: 'K', left: 'J', right: 'L' },
    role: 'DRIVE·REVERSE·STEER',
  },
  {
    id: 'p4',
    index: 3,
    label: 'P4',
    name: 'MAGENTA',
    color: PALETTE.magenta,
    lightColor: '#ffc4f1',
    darkColor: '#8f1a78',
    // Numpad (8/5/4/6), main-row digits (for laptops without a numpad) and
    // T/F/G/H all work for P4 so four people can play on one keyboard.
    controls: {
      up: ['Numpad8', 'Digit8', 'KeyT'],
      down: ['Numpad5', 'Digit5', 'KeyG'],
      left: ['Numpad4', 'Digit4', 'KeyF'],
      right: ['Numpad6', 'Digit6', 'KeyH'],
    },
    keyHints: { up: '8', down: '5', left: '4', right: '6' },
    role: 'NUMPAD·TFGH·8546',
  },
]);

/**
 * Spawn ring for each player count. Two players keep the classic left/right
 * face-off; three and four players are spread evenly around the centre dish,
 * all facing the middle.
 */
export function getSpawns(count) {
  if (count <= 2) {
    return [
      { x: -3.8, z: 0, yaw: Math.PI / 2 },
      { x: 3.8, z: 0, yaw: -Math.PI / 2 },
    ];
  }
  const radius = count >= 4 ? 4.25 : 4.1;
  // Polar angle phi in the x/z plane: 0 = right, PI/2 = near side (+z), PI = left.
  // 4P: P1 left, P2 right, P3 top (far side), P4 bottom (near side).
  // 3P: P1 left, P2 top-right, P3 bottom-right.
  const angles = count >= 4 ? [Math.PI, 0, -Math.PI / 2, Math.PI / 2] : [Math.PI, -Math.PI / 3, Math.PI / 3];
  return angles.map((phi) => {
    const x = Math.cos(phi) * radius;
    const z = Math.sin(phi) * radius;
    return { x, z, yaw: Math.atan2(-x, -z) };
  });
}

export const SIMULATION = Object.freeze({
  FIXED_DT: 1 / 60,
  MAX_FRAME_DT: 0.1,
  MAX_STEPS_PER_FRAME: 5,
  GRAVITY: -28,
});

export const CAR = Object.freeze({
  radius: 1.05,
  density: 1.0,
  // Engine
  maxSpeed: 24,
  reverseSpeed: 12.5,
  accel: 28,
  reverseAccel: 23,
  accelTaper: 5,
  reverseTaper: 3.5,
  coastDecel: 4.5,
  coastDrag: 0.28,
  driveDrag: 0.03,
  maxTotalSpeed: 46,
  // Steering
  turnLow: 3.2,
  turnHigh: 3.2,
  steerResponse: 11,
  steerReturn: 13,
  // Grip: high at low speed (precise), low at high speed (drift + knockback)
  gripLow: 14,
  gripHigh: 4.8,
  gripSteerCut: 0.28,
  stabilityGrip: 9,
  // Ground contact
  groundTolerance: 0.24,
  airLaunchVy: 8.5,
  airNormalReturn: 2.8,
  // Collisions
  bumperRestitution: 0.9,
  // Extra oomph (m/s) added along the collision normal on solid hits so
  // mid-bowl bumps still send cars sliding up the wall. Scales in with impact.
  bumpBonus: 3.2,
  bumpBonusFullSpeed: 11,
});

/**
 * Centre-ring speed boost. Crossing the glowing middle of the bowl kicks the
 * car forward and lets it hold a much higher top speed for a short burst.
 */
export const BOOST = Object.freeze({
  duration: 1.15,
  speed: 26,
  kick: 6,
  minSpeed: 20,
  accel: 40,
  recharge: 0.45,
  // Extra lateral grip and steering bite while boosting so a 33 u/s car can
  // still carve an orbit instead of sliding straight out over the rim.
  gripMultiplier: 5.0,
  turnMultiplier: 1.2,
});

export const MATCH = Object.freeze({
  COUNTDOWN_STEP: 0.8,
  COUNTDOWN_STEPS: 3,
  FINISH_DELAY: 0.95,
  // Series format: first player to win this many rounds takes the match.
  ROUNDS_TO_WIN: 3,
  // How long the "ROUND N" result banner stays up before the next countdown.
  ROUND_BREAK: 2.3,
});

/** Presentation / game-feel timing (slow-mo, zoom, results orbit). */
export const GAME_FEEL = Object.freeze({
  // Freeze simulation briefly on the round-winning knockout, then slow down.
  KNOCKOUT_HITSTOP: 0.085,
  KNOCKOUT_SLOWMO: 0.42,
  KNOCKOUT_SLOWMO_SCALE: 0.32,
  // Real-time duration of the brief camera push-in on the falling car.
  KNOCKOUT_ZOOM: 0.85,
  // Radians per second for the continuous results-screen orbit.
  RESULTS_ORBIT_SPEED: 0.34,
});
