# Market RTS — proof of concept

Browser prototype for a competitive real-time shared-market strategy game, built
against `BUILD_SPEC.md` / `TASKS.md` from the handoff package.

**Milestones A through E are implemented**: deterministic market core,
production slots and recipes, a rule-based bot, HQ progression, and shares with
a hostile-takeover victory. Milestones F–I (debt, economic attacks, simulation
lab, go/no-go) are not.

Read [`docs/FINDINGS.md`](docs/FINDINGS.md) before changing balance. It records
what the simulation says about the design, including two places where the spec
does not survive contact with the numbers.

## Run

```bash
npm install
npm run dev
```

Then open the URL Vite prints. The seed is in the query string, so a match can be
shared or reopened by URL.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Typecheck and production build |
| `npm run verify` | Acceptance checks for Milestones A–E, from `TASKS.md` |
| `npm run lab -- [seeds] [seconds]` | Headless bot-vs-bot batch, prints the shape of the economy |
| `npm run typecheck` | `tsc --noEmit` |

`scripts/trace.ts` prints a minute-by-minute timeline for one seed, and
`scripts/sweep.ts` grid-searches the endgame tunables. Both are tuning
instruments rather than game features.

## Controls

- **Pause** (or the space bar), and **1× / 5× / 20× / 100×** simulation speed.
  Every speed produces an identical match; this is asserted in `npm run verify`.
- **Reset same seed** replays the current match from scratch. **New seed** starts
  a different one. Debug slider values carry across a restart.
- Buy and sell in batches of 10 or 50, or sell a whole position. Every trade
  walks the price in unit substeps, so a large order does not clear at the
  pre-trade price.
- Each slot can be built, replaced or demolished. The coloured edge shows whether
  the recipe is profitable, unprofitable, or stalled for want of inputs.
- Shares: buy your own as defence, buy the rival's as attack. Three of a rival's
  five ends the match.

## What is in the box

```
src/
  game/            simulation — no DOM access anywhere in here
    config.ts        every balance value, with SPEC references and tuning notes
    types.ts         shared vocabulary
    rng.ts           seeded mulberry32; Math.random never touches gameplay
    state.ts         match construction and a state fingerprint for tests
    market.ts        shared prices, slippage, external demand, telemetry
    production.ts    recipes, auto-buying inputs, passive consumption, margins
    company.ts       cash, inventory, slots, valuation, HQ upgrades
    stocks.ts        share ledger, pricing, buybacks, takeover
    ai.ts            bot V1
    simulation.ts    fixed timestep and the wall-clock accumulator
  ui/              rendering and input only
    market.ts  company.ts  rivals.ts  shares.ts  debug.ts  dom.ts
  main.ts          wiring
scripts/
  verify.ts        acceptance criteria
  lab.ts           batch probe
  sweep.ts         parameter grid search
  trace.ts         single-seed timeline
docs/
  FINDINGS.md      what the simulation revealed about the design
```

The separation in BUILD_SPEC §18 is enforced by convention and by review: nothing
under `src/game` imports a DOM API, which is what lets the whole game run
headlessly in `scripts/`.

## Determinism

Same seed + same config + same inputs reproduces the same match, byte for byte in
the state fingerprint. This is what makes the batch scripts trustworthy, so it is
worth protecting:

- never call `Math.random()` inside `src/game`; use the seeded helpers in `rng.ts`
- keep the RNG cursor on `GameState`, so a snapshot fully determines the future
- do all gameplay work inside `step()`, never in a render path

## Balance

Every number lives in `src/game/config.ts`. Values marked `SPEC` are verbatim
from `BUILD_SPEC.md`; values marked `TUNED` were changed after batch simulation
and carry the original figure and the reason in a comment.

At the committed config, `npm run lab -- 60 1500` reports 59/60 bot-vs-bot
matches ending in takeover, median 10.7 minutes, 53 of them inside the 8–15
minute target, with 20 distinct opening build sets and prices settling near their
baselines. `npm run verify` passes 18/18, four of which are explicitly labelled
proxies for criteria that TASKS.md states qualitatively.

## Not implemented

Debt and interest, the four economic attacks, the simulation lab with JSON
export, multiplayer, and anything to do with art, setting or theme. Per
AGENT_BRIEF, presentation work should wait until Milestone I passes.
