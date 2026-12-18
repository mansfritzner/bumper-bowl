# Bumper Bowl — Prototype 1

A local 2–4 player, single-keyboard 3D bumper-car knockout game that runs in the browser.
Up to four chunky retro bumper cars share one concave bowl, racing to be the first to win
**3 rounds**. Charge through the glowing centre ring for a speed boost, bang into your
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

A desktop browser with WebGL and a keyboard is required (tested in Chromium).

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
| Accelerate | `W` | `↑` | `I` | `8` (numpad) |
| Reverse / brake | `S` | `↓` | `K` | `5` (numpad) |
| Steer | `A` / `D` | `←` / `→` | `J` / `L` | `4` / `6` (numpad) |

Global keys: `Enter` starts a match / rematches from the results screen, `R` rematches
from the results screen, `M` (or the button in the top-right corner) toggles sound.
All keys are read simultaneously, so every player can drive and bump at the same time.

## How a match plays

A match is a **first-to-3 series**: each round is a knockout, the round winner earns a round
point (shown as three diamond pips on their HUD badge), and the first player to 3 round wins
takes the series. First to 3 rather than best-of-3 fits this game: rounds are short and
chaotic, so three wins leaves room for a comeback and still guarantees a clear champion.

1. **Main menu** — title, a **2P / 3P / 4P** selector, and a card per active player with
   their controls and car colour. Changing the count re-seats the cars on the bowl immediately.
2. **Countdown** — cars are planted on their spawn spots facing the middle while `3, 2, 1, GO!` plays.
   2P keeps the classic left/right face-off; 3P and 4P spread evenly around the centre dish.
   The HUD chip shows the round and target (`ROUND 2 · FIRST TO 3 WINS`).
3. **Play** — first car to leave the bowl (over the raised rim, or by dropping below the
   fall limit) is **OUT!**. There is no respawn.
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
   the series to 0–0 at round 1; returning to the menu does the same.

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
- **Feel tuning:** all numbers live in `src/config.js` (`CAR`, `BOOST`, `MATCH`, `SIMULATION`,
  `PLAYER_DEFS`, `PLAYER_COUNTS`, `getSpawns`, `PALETTE`) and `src/arena/profile.js` (`ARENA`).
  The simulation runs on a fixed `1/60 s` step, so behaviour is frame-rate independent.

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
    Game.js                Series orchestrator: fixed step, collisions, eliminations, round scoring, results
    GameState.js           Phases: menu → countdown → playing → finishing → round-over → (next round | results)
    Series.js              First-to-3 round-win tracker: pips, round numbers, draw replays, champion
    InputManager.js        Simultaneous keyboard input, per-player bindings
    PlayerManager.js       Active roster (2–4 players), elimination order, round result computation
    AudioManager.js        Zero-asset Web Audio synth: clicks, beeps, boosts, hits, engines, round-win/win/draw
  rendering/
    GameRenderer.js        Scene/renderer composition, car views, effects, camera hooks
    ArenaRenderer.js       Bowl mesh, checkerboard slope, hazard rim, hull, pulsing boost pad
    Environment.js         Starry sky, retro sun, neon floor grid, floating low-poly props
    CarView.js             Chunky low-poly bumper cars with squash/bob feedback
    Effects.js             Confetti / impact bursts
    CameraRig.js           Menu, gameplay and results cameras, framing, shake
  ui/UIManager.js          DOM screens, player-count selector, roster cards, HUD badges + win pips, countdown, round banner, results scoreboard
scripts/
  sim-check.mjs            Headless physics checks using the real PhysicsWorld + Vehicle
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
  reset clearing wins and champion.

## Known limitations (prototype scope)

- **2–4 players on one keyboard** (P4 needs a numpad); no gamepads, touch controls, AI opponent
  or online play.
- One arena, one game mode (first-to-3 series of knockout rounds); no respawns, power-ups
  beyond the centre boost, health, per-bump scoring or character select.
- No persistence: nothing is saved between sessions; settings (mute) are not remembered.
- Audio is synthesised in the browser and only starts after the first click or key press, as
  required by browser autoplay policies.
- The production build is large (~4.9 MB of JS, mostly Rapier's inlined WASM and Three.js) and
  Vite warns about chunk size. That is fine for a local prototype but would be split for the web.
- The debug handle `window.__BUMPER_BOWL__` is only exposed in dev builds (`import.meta.env.DEV`).
- Tested in desktop Chromium only; Safari/Firefox and mobile layouts are unverified.

## Next steps

- Add a gamepad / more controller layouts and a simple AI driver for solo practice.
- Tune per-arena friction and bump parameters further after real playtests; add a light
  "how to play" replay and maybe a selectable series length (first to 2 / 3 / 5).
- Polish passes: replay/slow-mo on the winning bump, more crowd/impact particles, extra synth
  SFX and a music loop, camera orbit on the results screen.
- Split vendor chunks (Three.js / Rapier) and lazy-load the game once the menu is shown.
- Responsive/mobile pass and cross-browser testing; persistence for mute and settings.
