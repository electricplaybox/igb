# IGB Prototypes: notes for AI agents

Browser prototypes for the Immersive Gamebox: three projected walls (left,
front, right, 1600x1000 each, 4800x1000 world) and players tracked on the
floor. README.md is the full platform reference; read it before writing a
game.

## Making or changing a game

- New games start from `games/_template.js` (it runs Showtime's full show:
  player picker, title, tutorial, play, scores, rank) and get an entry in the
  **10-Minute Games** folder of `games/manifest.js` (the hub shows every
  folder; `IGB.menu` at the bottom is the featured list the end screens
  suggest). Use lower-case-with-dashes ids.
- A game whose art is too big for the hub artifact (it holds 511 files)
  prefixes its asset folder with `IGB.assetBase` (`const A = IGB.assetBase +
  'assets/<id>/';`): '' on GitHub Pages and locally, Pages inside the artifact.
- 3D games are ES modules (`module: true`) using `lib/three/`; copy the shape
  of `games/loop-island/` or `games/red-light-green-light/` (a camera per
  wall, `lib/three/walls.js` for the bloom).
- Menu icons: `icon: 'assets/icons/<id>.png'` (square), then run
  `node tools/icon-sheet.mjs`. The menu draws every icon from one spritesheet,
  `assets/icons/sheet.webp`; an icon left out of it loads its own big file.
- Assets go in `assets/<id>/`. Only use assets you made or that are openly
  licensed (CC0 or similar). No copyrighted characters, art or music.
- Run it with `python3 -m http.server 4300` and open
  `http://localhost:4300/?players=3#<id>`.

## Rules that are easy to get wrong

- **Depth axis:** `pz` is 1 right up against the front wall and 0 at the back.
  Along a side wall, the left wall's fraction is `pz` and the right wall's is
  `1 - pz`. Check `core/players.js` before trusting a brief that says
  otherwise.
- **Reachable taps only:** never ask a player to tap something on a wall they
  couldn't physically reach from where they stand (within about 0.2 of the room
  of that spot). Drive actions by standing on a floor spot instead, and show a
  "what to do next" hint over each player.
- **Showtime is the default UI:** use `show.pickPlayers` and
  `show.beats.scores()` / `show.beats.rank()`, not the old
  `hud.initPlayerCount` / `hud.showFinalScores`. Drive drawing through
  `show.frame(ctx, dt, drawWorld)` and hold the game while `show.paused`.
- Use the stage's timers and audio (`stage.timeout`, `stage.interval`,
  `stage.audio()`) so everything stops with the game.
- `core/`, `shared/` (especially `shared/showtime.js`), `index.html` and
  `lib/` are shared by every game. Keep changes there minimal and make sure
  other games still start.

## Shipping

Commit and push straight to `main` (`git pull --rebase` first; others work
here at once). GitHub Pages serves `main` live at
https://electricplaybox.github.io/igb/ a minute or two later, and the gamebox
web host loads it from there.
