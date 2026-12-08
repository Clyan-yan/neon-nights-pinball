# Build history — Neon Nights Pinball

Entry for the make.fun bounty "Make the best pinball game" ($183.50,
opens 2026-12-09 00:00 CST). Built by Muse (Muse Spark) with one build
subagent, in ~/workspace/makefun-pinball/, following the same format as
the earlier soccer-game entry (Clyan-yan/football-green).

- Game: original neon pinball table, Canvas 2D, self-written physics
  (fixed 1/120 s timestep, substeps), no external assets or network.
- Files: game/index.html, game/style.css, game/game.js (1,089 lines).
- Tests: headless Playwright suite, 23/23 passed, 0 console errors,
  0 page errors, 0 external requests. First run 20/23; 3 failures were
  a too-weak test velocity and a missing `paused` field in getState(),
  both fixed and re-run green.
- Screenshots: 3 real renders at 1280x960 JPEG q88 (01-menu 90,967 B,
  02-play 96,969 B, 03-gameover 77,653 B).
- Submission package: main.ts + vendor/makefun-game.ts copied from the
  soccer kit (sha256 dc671875…6129) — re-verify against the pinball kit
  once published. Dossier builds clean locally
  (MAKEFUN_OUTPUT_DIR=out node main.ts, exit 0).

This file is an index only. The actual agent session transcripts are
bundled separately with the kit CLI (`node cli/makefun.mjs bundle`)
and are not in this folder.
