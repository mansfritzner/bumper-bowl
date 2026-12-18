# Bumper Bowl

A local **1–4 player**, single-screen 3D bumper-car knockout game that runs in the browser.
Share one keyboard (or plug in gamepads) and race to be the first to win **3 rounds** — or pick
**1P** for solo practice against a simple CPU driver. Up to four chunky retro bumper cars share
one concave bowl: charge through the glowing centre ring for a speed boost, bang into your
rivals, send them sliding up the curved wall and over the lip, and be the last car still in
the bowl.

Built with **Three.js** (rendering), **Rapier.js** (physics) and vanilla JS/HTML/CSS,
bundled with **Vite**.

---

## Run it

Requirements: Node.js 20.19+ (or 22.12+) and npm.

```bash
npm install
npm run dev
```

Open the URL Vite prints (by default <http://localhost:5173>).

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server with hot reload |
| `npm run build` | Produce a production build in `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run check` | Run the headless physics smoke test (`scripts/sim-check.mjs`) |

A desktop browser with WebGL and a keyboard (and optionally standard-mapping gamepads)
is required (tested in Chromium).

## Deploy to GitHub Pages

The game is fully static once built, and `vite.config.js` sets `base: './'` so the bundle
works under a project path such as `https://<user>.github.io/bumper-bowl/`.

1. Push the project to a GitHub repository's `main` branch.
2. In the repository, open **Settings → Pages → Build and deployment** and set **Source** to
   **GitHub Actions** (one-time setup).
3. Every push to `main` runs `.github/workflows/deploy.yml`: it installs dependencies,
   runs `npm run check` and `npm run build`, then publishes `dist/` to GitHub Pages. You can
   also trigger it manually from the **Actions** tab (**Deploy to GitHub Pages → Run workflow**).
4. The game is served from `https://<user>.github.io/<repo>/` (for this repo:
   <https://mansfritzner.github.io/bumper-bowl/>).

The workflow needs no secrets: it uses GitHub's own Pages deployment actions with the
standard `pages: write` and `id-token: write` permissions. To sanity-check the production
bundle locally, run `npm run build` followed by `npm run preview`.

## Controls

| Action | P1 (Tangerine) | P2 (Volt) | P3 (Cobalt) | P4 (Magenta) |
| --- | --- | --- | --- | --- |
| Accelerate | `W` | `↑` | `I` | `8` (numpad or row) / `T` |
| Reverse / brake | `S` | `↓` | `K` | `5` (numpad or row) / `G` |
| Steer | `A` / `D` | `←` / `→` | `J` / `L` | `4` / `6` (numpad or row) / `F` / `H` |

P4 has three alternate layouts so four people can play on a laptop keyboard:
**numpad 8/5/4/6**, the **top-row digits 8/5/4/6**, or **T/F/G/H**.

Global keys: `Enter` starts a match / rematches from the results screen, `R` rematches
from the results screen, `M` (or the button in the top-right corner) mutes/unmutes all
audio — sound effects, engines and music together. All keys are read simultaneously, so
every player can drive and bump at the same time.

### Gamepads

Any connected standard-mapping gamepad (Xbox / PlayStation / Switch Pro style) is picked up
automatically via the Web Gamepad API and assigned to player slots in connection order:
first pad → P1, second → P2, third → P3, fourth → P4. A cyan **PAD** badge appears on that
player's menu card. If a pad disconnects its seat is freed, and reconnecting the same pad
restores its previous slot.

| Gamepad control | Action |
| --- | --- |
| Left stick / D-pad up-down, `A` or `RT`, D-pad up | Accelerate |
| Left stick / D-pad down, `B` or `LT`, D-pad down | Reverse / brake |
| Left stick left-right, D-pad left-right | Steer |
| `A` or `Start` (press edge) | Start match / rematch (same as `Enter`) |

Stick input has a small deadzone; triggers are analogue. Gamepad and keyboard input for a
slot are merged, so a player can use either (or switch mid-round). Note that `A` is both
accelerate and confirm: pressing it on the menu starts the match, and holding it will drive
once the countdown ends.

### Settings persistence

Sound mute (SFX, engines and music together) and the selected mode (1P–4P) are saved to
`localStorage` under `bumperbowl.settings.v1` and restored on reload. Invalid/corrupt saved
values fall back to defaults (2P, sound on), and read/write failures (private browsing,
blocked storage) are ignored so the game still runs.

## How a match plays

A match is a **first-to-3 series**: each round is a knockout, the round winner earns a round
point (shown as three diamond pips on their HUD badge), and the first player to 3 round wins
takes the series. First to 3 rather than best-of-3 fits this game: rounds are short and
chaotic, so three wins leaves room for a comeback and still guarantees a clear champion.

1. **Main menu** — title, a **1P / 2P / 3P / 4P** selector, and a card per active player with
   their controls or CPU badge, car colour, and a **PAD** badge if a gamepad is assigned.
   `1P` is you (P1) against the CPU (P2); `2P`–`4P` are all human. Changing the mode re-seats
   the cars on the bowl immediately and remembers the choice.
2. **Countdown** — cars are planted on their spawn spots facing the middle while `3, 2, 1, GO!` plays.
   2P keeps the classic left/right face-off; 3P and 4P spread evenly around the centre dish.
   The HUD chip shows the round and target (`ROUND 2 · FIRST TO 3 WINS`).
3. **Play** — first car to leave the bowl (over the raised rim, or by dropping below the
   fall limit) is **OUT!**. There is no respawn. The round-winning knockout gets a short
   hit-stop + slow-motion beat and a brief camera push-in on the car that fell.
4. **Finishing beat** — after the first elimination the round result is held for a beat (~0.95 s).
   If the last car still in also flies out during that beat, the car that fell **last** wins:
   you still get the win if you knocked a rival out just before tumbling out yourself. Only
   when the final cars leave the bowl in the exact same physics step is the round a **draw**.
5. **Round break** — the round winner gets a pip on their badge and a banner (`ROUND 2 ·
   P1 TAKES THE ROUND!`) with the running score (`P1 2 · P2 1`). A drawn round awards no
   pip and replays the same round number (`DRAW! · REPLAYING ROUND 2`). After ~2.3 s the
   cars reset to their spawns and the next round counts down automatically.
6. **Series results** — once someone reaches 3 round wins, the results screen shows the
   champion (`P1 WINS THE SERIES!`), the final round-win score chips for every player
   (`P1 3`, `P2 1`, …) and the usual **Rematch** and **Main Menu** buttons. Rematch resets
   the series to 0–0 at round 1; returning to the menu does the same. The camera slowly orbits
   the bowl and the winning car, framed above the results card.

## Solo mode and the CPU driver

Pick **1P** on the menu to play alone against a CPU-driven P2 (Volt, green). It is meant to
feel like an eager, slightly clumsy friend rather than a perfect bot, and it uses the exact
same car physics and inputs as a human (`src/game/AIDriver.js`):

1. **Hunt the centre boost** — when the boost is ready and it is outside the arm ring, it
   lines up on the middle and crosses the glowing pad for a boost run.
2. **Attack the nearest living rival** — it aims at the closest opponent with a small lead,
   wobbled by a bit of aim jitter and reaction delay.
3. **Stay in the bowl** — near the rim or sliding outward it backs off and orbits inward
   under control until it is safely back in the middle; it does not launch itself out of
   the bowl on purpose.

The bot only re-aims about eight times a second, adds a random aim bias per round, and waits
a short beat between boost runs, so it can be dodged and knocked out by an aggressive player
(and sometimes misses a slow-moving target). Each round resets the driver with a new seed.

## Game feel, camera and audio

Presentation stays restrained and retro — everything is procedural (no art or music assets)
and tuned in `GAME_FEEL` in `src/config.js`:

- **Winning knockout slow-mo:** the round-winning elimination freezes the simulation briefly
  (`KNOCKOUT_HITSTOP` 0.085 s) and then plays the fall in slow motion (`KNOCKOUT_SLOWMO`
  0.42 s at `0.32×`, easing back to normal speed). Only the fixed-step accumulator is scaled,
  so the camera, particles and UI keep animating in real time. Simultaneously the camera
  pushes in on the falling car for `KNOCKOUT_ZOOM` (0.85 s) and eases back out.
- **Results orbit:** the results camera continuously circles the bowl and is nudged towards
  the champion (`RESULTS_ORBIT_SPEED` 0.34 rad/s), aimed low so the arena frames above the
  results card.
- **Impact feedback:** `ImpactFeedback.js` turns the relative closing speed and contact point
  into a feedback plan. Hit SFX change timbre with speed — light plastic taps, rounder medium
  thuds, and a layered sub-boom + crunch + debris hiss for heavy hits — while camera shake
  scales with strength. Rim-side bumps add extra spark bursts at the contact point and a
  hazard-coloured splash on the rim lip above it; eliminations also spark the lip.
- **Dynamic music:** a zero-asset Web Audio sequencer (`MusicPlayer.js`) loops a 120 BPM
  synth bassline during play. With 3 cars left a slow square-wave arpeggio layers on top; in
  the final duel (2 cars left) it becomes a faster, higher 16th-note arpeggio. It stops during
  round breaks and results. Music routes through the same master gain as SFX, so the single
  `M` / sound button mutes everything (no separate music toggle).

## Driving and physics notes

- **Bowl:** one shared radial profile (`src/arena/profile.js`) generates both the visible
  low-poly mesh and the Rapier trimesh collider: a flat-ish centre dish, curved checkerboard
  slopes, a raised outer lip and a visible hull below it. Collision and visuals cannot drift apart.
- **Cars:** locked-rotation dynamic Rapier bodies with a spherical chassis collider. Each fixed
  step the arcade controller edits only the tangential velocity: acceleration, tapered top
  speed (24 u/s forward, 12.5 reverse), coasting drag, steering, speed-sensitive grip for
  high-speed drift, and surface-normal alignment when grounded. Gravity, downhill acceleration
  and launch off the lip are left to Rapier.
- **Bumps:** cars carry a second "bumper" collider used only for car-to-car contact. When two
  bumpers meet, `PhysicsWorld.resolveCarImpact` applies an exact equal-mass bounce
  (restitution `0.9` plus a speed-scaled "oomph" bonus), pushing the cars apart along the
  contact normal. The bowl itself is completely non-bouncy.
- **Centre boost:** the glowing pad in the middle of the bowl (`ARENA.R_BOOST`, radius 3.1)
  kicks any car that crosses it along its heading and raises its top speed from 24 to 26 u/s
  for about 1.15 s (`BOOST` in `src/config.js`). The pad only re-arms after the car has left
  the ring (`R_BOOST_ARM` 3.62), so it cannot be chain-triggered while circling inside it,
  but every spawn starts armed for a first-lap boost. Boosted cars get extra grip and steering
  bite so they stay controllable, and a boosted charge sends a rim-side rival out noticeably
  faster. Each boost flashes the pad, the antenna topper, a puff of particles, a small FOV
  punch and a synth swoosh. There is deliberately no on-screen boost popup to keep the bowl
  clear.
- **Feel tuning:** all numbers live in `src/config.js` (`CAR`, `BOOST`, `MATCH`, `GAME_FEEL`,
  `SIMULATION`, `PLAYER_DEFS`, `PLAYER_COUNTS`, `getSpawns`, `PALETTE`) and
  `src/arena/profile.js` (`ARENA`). The simulation runs on a fixed `1/60 s` step, so behaviour
  is frame-rate independent.

## Project structure

```
index.html                 UI markup: menu, HUD, countdown, round banner, results, sound toggle, loading/fatal
vite.config.js             Vite build config (relative `base: './'` for GitHub Pages)
.github/workflows/deploy.yml  CI: install, check, build and deploy dist/ to GitHub Pages
src/
  main.js                  Boot: Rapier init, renderer, physics, input, audio, UI, game loop
  config.js                Palette, player definitions, spawn layouts, simulation/car/boost/match tuning
  styles.css               Retro-arcade UI styling and responsive rules
  arena/profile.js         Shared bowl profile, height/normal sampling, collider geometry
  physics/
    PhysicsWorld.js        Rapier world, bowl trimesh, car bodies/colliders, impact resolution
    Vehicle.js             Arcade bumper-car controller on top of a Rapier body
  game/
    Game.js                Series orchestrator: fixed step, player/CPU inputs, collisions, eliminations, scoring, results
    GameState.js           Phases: menu → countdown → playing → finishing → round-over → (next round | results)
    Series.js              First-to-3 round-win tracker: pips, round numbers, draw replays, champion
    InputManager.js        Simultaneous keyboard bindings (multi-code alternates) + gamepad polling/assignment/merge
    PlayerManager.js       Modes 1P (human + CPU) and 2P–4P rosters, elimination order, round result computation
    AIDriver.js            Simple three-behaviour CPU driver (boost hunt, attack nearest rival, rim orbit)
    TimeFeel.js            Winning-knockout hit-stop + slow-motion presentation clock
    ImpactFeedback.js      Pure impact plan: hit strength/shake, rim wind-up, burst counts/palettes
    MusicPlayer.js         Zero-asset looping synth bassline + arpeggio layers
    Settings.js            localStorage persistence for mute + mode with validation and storage-error fallback
    AudioManager.js        Zero-asset Web Audio synth: clicks, beeps, boosts, speed-varied hits, engines, dynamic music, round-win/win/draw
  rendering/
    GameRenderer.js        Scene/renderer composition, car views, effects, camera hooks
    ArenaRenderer.js       Bowl mesh, checkerboard slope, hazard rim, hull, pulsing boost pad
    Environment.js         Starry sky, retro sun, neon floor grid, floating low-poly props
    CarView.js             Chunky low-poly bumper cars with squash/bob feedback
    Effects.js             Confetti / impact bursts
    CameraRig.js           Menu, gameplay and results cameras, knockout zoom, framing, shake
  ui/UIManager.js          DOM screens, mode selector, roster cards (keys/CPU/PAD badge), HUD badges + win pips, countdown, round banner, results scoreboard
scripts/
  sim-check.mjs            Headless checks: physics, series, settings, input/gamepads, AI driver, feel/music/impact/camera
```

## Automated check

`npm run check` drives the real physics code without a browser and asserts:

- 2P, 3P and 4P cars rest still on their spawn spots;
- a full-throttle straight run grabs the centre boost, climbs the far wall and exits, exceeding
  the normal top speed but staying within the 26 u/s boost cap;
- steering around the outside of the centre ring never triggers a boost;
- holding full throttle plus full steering stays in a controllable orbit inside the rim, even
  while clipping the boost pad;
- a head-on collision produces a bouncy separation;
- a solid charge near the rim knocks the victim out while the attacker stays in;
- a boosted charge from the centre ring knocks a rim-side rival out even faster;
- 3P and 4P spawn rings are evenly spaced, face the centre and start armed for a boost;
- if the last car still in also falls during the finishing beat, the car that fell later
  wins, while a same-step double knockout is a draw (checked for 2P and 4P);
- the first-to-3 series logic: a champion only after the third round win, 4P scoring for
  every player, drawn rounds awarding nothing and replaying the same round number, and
  reset clearing wins and champion;
- settings persistence: mute/mode round-trip, invalid JSON and out-of-range values rejected,
  and blocked storage handled without throwing;
- mode rosters: 1P builds a two-car human + CPU lineup while 2P/3P/4P build human-only
  rosters of the right size;
- P4 alternates: TFGH, top-row digits and numpad all map to the same drive/steer axes and
  work simultaneously with the other players' keys;
- gamepad support (with mocked `getGamepads`): auto-assignment in connection order, standard
  stick/trigger/D-pad/button mapping, deadzone, keyboard + pad merge, virtual `GamepadA`/
  `GamepadStart` confirm edges (no repeat while held), disconnect/reconnect and the 4-pad cap;
- AI driver: hunts the centre boost and attacks the nearest rival, knocks passive dummies out
  while staying in the bowl, steers inward and survives when spawned near the rim facing
  out, and is beatable by a simple aggressive human-style pursuer;
- winning-knockout time feel: hit-stop frames at zero time scale, slow-mo holding ~0.32× and
  easing back to normal;
- dynamic music: stage thresholds (4+ → 3 → 2 cars), bass-only / slow-arp / fast-arp note
  counts per 16-step loop, and scheduling with a fake Web Audio context (gain on/off, layers
  growing with intensity, scheduler stops when inactive);
- impact feedback: closing-speed thresholds, shake scaling, no burst for light taps, one hit
  burst in the middle and three bursts on rim contacts with the lip splash snapped to the
  crest;
- camera: results orbit advances by the expected angle around bowl/champion while keeping
  its radius and champion-nudged target, and the knockout zoom pushes in (distance + FOV) on
  the falling car and releases afterwards.

## Known limitations (prototype scope)

- **Local play only:** 1–4 players sharing one keyboard and/or standard-mapping gamepads.
  There is no touch control, button remapping, rumble, or online play; non-standard pads
  may not map correctly.
- The CPU driver is a single friendly difficulty (no difficulty selector); 1P is always P1
  human vs P2 CPU rather than multiple bots.
- One arena, one game mode (first-to-3 series of knockout rounds); no respawns, power-ups
  beyond the centre boost, health, per-bump scoring or character select.
- Only mute and mode are saved between sessions; there are no high scores, stats or separate
  music/SFX volume sliders.
- Audio is fully synthesised in the browser (SFX, engines and the dynamic soundtrack) and only
  starts after the first click or key press, as required by browser autoplay policies.
- The production build is large (~4.9 MB of JS, mostly Rapier's inlined WASM and Three.js) and
  Vite warns about chunk size. That is fine for a local prototype but would be split for the web.
- The debug handle `window.__BUMPER_BOWL__` is only exposed in dev builds (`import.meta.env.DEV`).
- Tested in desktop Chromium only; real-hardware gamepad layouts vary, and Safari/Firefox
  and mobile layouts are unverified.

## Next steps

- Add selectable gamepad layouts/remapping, rumble, and optional CPU difficulty or multiple
  bots for solo modes.
- Tune per-arena friction and bump parameters further after real playtests; add a light
  "how to play" replay and maybe a selectable series length (first to 2 / 3 / 5).
- Split vendor chunks (Three.js / Rapier) and lazy-load the game once the menu is shown.
- Responsive/mobile pass with touch controls and cross-browser testing; more persisted
  preferences (e.g. last series length, pad assignments, separate music/SFX volumes).
