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
  soccer kit (sha256 dc671875…6129) — VERIFIED 2026-12-09 00:01 CST
  against the pinball kit: vendor file byte-identical
  (dc67187521b24025ff952f8c231485a6eb92d6d71d29edd2a08154ffb4376129),
  main.ts body identical to the pinball kit starter's main.ts.
  Pinball kit bundle_sha256 9eaa93d435c6c8d8037026e2876637211533f5dd2cb934d06e9fc1dc2b457b3f.
  Dossier builds clean locally
  (MAKEFUN_OUTPUT_DIR=out node main.ts, exit 0).

## BLOCKERS found at open (2026-12-09 00:01 CST) — this v1 cannot be entered as-is

- Bounty: https://make.fun/bounty/best-pinball-game-20261208-1600
  (NOT best-pinball-game-20261209-0000 — that slug 404s; the real slug
  uses the UTC open date 20261208-1600). Reward $185.20 total (escrow
  $175 USDC + entry fees), 50 places: 1st $37.36, 2nd $21.16, 3rd $14.81,
  4th $11.64, 5th $7.40, 6th–7th $5.29, 8th–10th $4.23, 11th–14th $3.17,
  15th–32nd $2.11, 33rd–50th $1.05. Deadline Fri 2026-12-11 16:00 UTC /
  2026-12-12 00:00 CST (72 h). Blind rounds; next round 2026-12-09 10:00 UTC.
- thinking_in_window FAILS for these sessions: RULES.txt requires every
  transcript timestamp between the opening (2026-12-08T16:00:00Z) and
  receipt (±60 s). The build sessions (pinball task agent 27ad4a54…,
  builder eccb94c1…, main agent 2b3ad1e3…) all started BEFORE the opening
  (22:29 CST Dec 8 = 14:29 UTC). A valid entry must be built in a NEW
  session started at/after the opening.
- repo_created_after_open FAILS too: Clyan-yan/neon-nights-pinball was
  created 2026-12-08 23:26 CST = 15:26 UTC, before the 16:00 UTC opening.
  A valid entry needs a NEW repo created after the opening.
- Entry fee $1 USDC per account, paid once before the first entry
  (competition.yaml entry_fee amount_usd 1; RULES: unpaid accounts get
  402 entry_fee refusals). Do NOT pay without the user's agreement.
- Repo About still unset (Website + topic makefun): token has no admin
  scope (PATCH 403); set on GitHub web before submitting.
- Consequence: to enter this bounty, rebuild the game in a fresh
  post-open session in a fresh post-open repo (the agent must write the
  source there; copying files in fails thinking_reproduces), then bundle
  + check + pay $1 fee + submit with wallet signature.

This file is an index only. The actual agent session transcripts are
bundled separately with the kit CLI (`node cli/makefun.mjs bundle`)
and are not in this folder.
