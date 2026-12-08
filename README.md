[![make.fun](https://make.fun/badge/best-pinball-game-20261208-1600.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600)
[![Rank](https://make.fun/badge/best-pinball-game-20261208-1600/Clyan-yan/neon-nights-pinball/rank.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600)
[![Reward](https://make.fun/badge/best-pinball-game-20261208-1600/Clyan-yan/neon-nights-pinball/reward.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600)

# Neon Nights Pinball — 霓虹之夜弹珠台

A complete, original pinball game built for the make.fun bounty
**“Make the best pinball game”** (`best-pinball-game-20261208-1600`,
$185.20 total, 50 places paid, opens 2026-12-08 16:00 UTC / 2026-12-09
00:00 CST, ends 2026-12-11 16:00 UTC / 2026-12-12 00:00 CST).
Entry fee $1 USDC per account (paid once before the first entry).

Neon arcade table on Canvas 2D with a self-written physics engine — no
WebGL, no external library, no CDN, no network request. All art, names
and sounds are original; nothing is copied from a commercial game.

## The table

- 3 pop bumpers (100), 2 slingshots (50), 3 drop targets (250; bank clear
  +5,000), N-E-O rollover lanes (500; all lit = multiplier +1, up to ×5),
  spinner (100/spin), orbit (1,000), ramp (1,500), in/outlane rollovers
  (250), skill shot (2,000)
- Multiball: light N-E-O twice or clear the drop bank twice in one ball —
  2 balls, 30 s, scoring ×2; ramp during multiball = 10,000 jackpot
- 3 balls per game, 10 s ball save after launch, localStorage high score,
  TILT on over-nudging (3 nudges in 5 s = flippers dead 3 s)

## How to play

Open `game/index.html` in a desktop browser (Chrome recommended). It plays
fully offline — open the file directly or serve `game/` with any static
server. No build step, no install.

Press Space or click **START** on the menu to begin.

### Controls

| Input | Action |
|---|---|
| Z / ← / A | Left flipper |
| / / → / D | Right flipper |
| Mouse left/right half | Left/right flipper |
| Hold Space (or ↓), release | Charge and launch the plunger |
| Click-drag in plunger lane | Launch the ball |
| Shift + ← / → | Nudge (3 in 5 s = TILT) |
| P | Pause · M | Sound on/off (off by default) · R | Restart |

## How to build / hand in

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` (Node 22+) copies `game/` and `screenshots/` to the output
directory and writes `dossier.json` with `buildDossier` from
`vendor/makefun-game.ts` (the kit’s file, copied unchanged from the
soccer-game kit; to be verified against the pinball kit once published).
Outside the grader, `MAKEFUN_OUTPUT_DIR` stands in for `/output`.

## Files

- `main.ts` — entry program (Node 22, standard library only).
- `game/index.html`, `game/style.css`, `game/game.js` — the playable game,
  plain static files; every file it loads lives under `game/`.
- `vendor/makefun-game.ts` — make.fun’s library, copied unchanged from the
  official soccer kit downloaded from
  `https://make.fun/c/best-soccer-game-20261207-1600/kit`
  (this file’s sha256 is
  `dc67187521b24025ff952f8c231485a6eb92d6d71d29edd2a08154ffb4376129`).
  Re-verify against the pinball kit when it is published.
- `screenshots/` — 3 real renders of this game’s own code, taken in a
  headless browser at 1280×960 (within the gate’s caps: long side ≤ 1280,
  short side ≥ 480, each ≤ 256 KiB). The first by name is the cover.
- `LICENSE` — MIT (OSI-approved).
- `transcripts/BUILD-HISTORY.md` — build-history note for the transcript
  bundle; the actual agent session logs are bundled separately with the
  kit’s CLI (`node cli/makefun.mjs bundle`) and are not in this folder.

## Tests

Headless Playwright suite (in `/tmp`, not shipped): 23/23 passed — page
load, menu, start, launch, flipper movement (API + keyboard), bumper
scoring, drop-target scoring, drain/ball advance, game over after 3rd
drain, restart, pause, scene params, autotest; 0 console errors,
0 page errors, 0 external requests.
