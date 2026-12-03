# Ember Ridge Grand Prix

A complete top-down arcade racing game that plays offline in a desktop browser — three original circuits, four rival drivers, 3-lap races with positions, lap times, drift, and a checkered finish that means something.

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/chillboy67/mf-racing-game/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/chillboy67/mf-racing-game/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

[Play the competition entry](https://make.fun/c/best-racing-game-20261202-2000)

## Play

Open `game/index.html` in desktop Chrome (or serve `game/` with any static server). No network requests, no build step.

- **Drive:** WASD or arrow keys · **Drift:** Space · **Restart:** R · **Pause:** P · **Mute:** M
- Pick one of three tracks — Ember Ridge Loop, Harbor Hairpins, Dune Sweepers — and one of three cars, each with its own top speed, acceleration, and grip. Then beat Mara Voss, Jin Park, and Ada Kline over 3 laps.

## What is in the game

- **Real racing:** braking zones that reward braking early, a racing line the AI follows, off-track grass that slows you, walls that scrape, and car-to-car contact so the field cannot stack into one pile.
- **Race structure:** countdown start lights, lap counter, live positions, race timer, best lap, sector checkpoints so cutting a corner cannot skip a lap, a finish-line gantry, and a results table with gaps and best laps.
- **Feel:** drift with fading skid marks, speed lines at full throttle, dust and spark particles, and a synthesised WebAudio engine, skid, and countdown sounds (no audio files).
- **Look:** each track has its own shape and corner character, cars are told apart by silhouette and number, and a live minimap shows the whole field.
- **Menu attract mode:** an AI field races behind the menu while you pick a track.

## Layout

- `game/index.html` + `game/style.css` — page and HUD
- `game/src/main.js` — menu, race states, countdown, results, photo mode
- `game/src/track.js` — the three circuits (Catmull-Rom centrelines, sectors, racing line)
- `game/src/physics.js` — car physics, off-track, lap validation, ranking
- `game/src/ai.js` — rival drivers and the auto-driver
- `game/src/render.js` — canvas drawing: track, cars, effects, minimap
- `game/src/audio.js` — synthesised WebAudio sounds
- `main.ts` — hands the game, screenshots, and dossier in (Node 22, standard library only)
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged

## Screenshots

Real renders of the game's own code: the start at the finish gantry, the esses, a Harbor hairpin battle, and the final lap on Dune Sweepers.
