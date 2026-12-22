# Sunspill Grand Prix

![make.fun](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)
![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/basecil/sunspill-grand-prix/rank.svg)
![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/basecil/sunspill-grand-prix/reward.svg)

An original top-down kart racer built for the make.fun bounty
[Make the best kart racer game](https://make.fun/bounty/best-kart-racer-game-20261222-1600).

Eight karts on a sunny circuit you can see all at once: red-and-white kerbs, a
checker start/finish line under a gantry banner, a grandstand full of fans,
tents, trees and an infield lake. You start fourth on the grid against seven
AI rivals (Zara, Milo, Nova, Pip, Rex, Luna, Otis) over three laps.

## How to play

Open `game/index.html` in a desktop browser — it is fully static, offline,
with no network requests and no external assets; every pixel is vector art
drawn in code.

- **W A S D / arrow keys** — drive
- **Mouse** — hold anywhere to steer toward the pointer, or use the on-screen
  STEER / GAS / ITEM buttons
- **Shift** — drift through corners; release for a boost
- **Space** — use your item
- **M** — mute, **R** — race again from the podium

Drive through the glowing `?` item boxes to pick up a rocket boost, a bubble
shield, an oil slick to drop behind you, or star power. Grass slows you down,
bumping rivals costs speed, and the live standings tower, lap counter,
position readout, minimap, speedometer and item slot keep the whole race
readable at a glance. Cross the finish after three laps for the podium and
full results.

## Layout

- `game/index.html` + `game/src/main.js` — the game (canvas 1280×720, WebAudio bleeps)
- `screenshots/` — four real renders; the first is the cover
- `main.ts` — Node 22 hand-in: copies `game/` and `screenshots/` to the output
  directory and writes `dossier.json` via `vendor/makefun-game.ts`
- `vendor/makefun-game.ts` — vendored make.fun library, unchanged from the kit

Run the hand-in locally with `MAKEFUN_OUTPUT_DIR=out node main.ts`.

MIT licensed. All names, art and code are original.
