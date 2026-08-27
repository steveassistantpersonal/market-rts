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
[`docs/BALANCE.md`](docs/BALANCE.md) is the method for deriving the resource
economy rather than sweeping for it, with the measurements behind it.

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
| `npm run balance [diagnose\|derive\|compare]` | Balance workbench, see `docs/BALANCE.md` |
| `npm run archetypes -- [seeds]` | Round-robin between differing bot strategies; the only way to see whether a line is dominant |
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
- **Auto-sell** per commodity: set a keep threshold, switch it on, and everything
  above that is sold as it is produced. This is the tool the bot has always had
  for itself. Two properties worth knowing:
  - An order drains at a bounded rate (its own output rate, floor of 2/s), so
    switching one on over a big stockpile is a commitment, not an instant exit.
    Trickling out beats dumping by about 40% on a 100-unit position, which is
    the point: automation removes the clicking, not the timing decision.
  - Enabling an order on something you consume seeds the keep threshold with 15
    seconds of your own draw, and the row warns you if you set it lower.
    Otherwise you sell the ore your Metal Works is about to buy back, and pay
    slippage twice.
- Each slot can be built, replaced or demolished. The coloured edge shows whether
  the recipe is profitable, unprofitable, or stalled for want of inputs.
- **Extraction sites.** Ore Mines, Water Pumps and Power Plants need a deposit to
  work: a commodity, a yield multiplier, a finite reserve, and a claim price.
  Processors do not. Deposits are dealt by the seed, so what is even buildable
  differs match to match, and they run out, so the cost of extraction rises as
  the match goes on. Each further deposit you hold costs more than the last.
  Note the Build button currently auto-picks the best open deposit; choosing one
  yourself is the next piece of work.
- Shares: buy your own as defence, buy the rival's as attack. Three of a rival's
  five ends the match. A takeover costs more than a company starts with, so the
  endgame opens once someone's economy has produced enough to afford one, not on
  a timer. If neither can afford it by the 15 minute whistle, the higher
  valuation wins.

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
    field.ts         extraction sites: claims, yields, reserves, depletion
    orders.ts        standing sell orders
    stocks.ts        share ledger, pricing, buybacks, takeover
    ai.ts            bot V1, driven by per-company strategy weights
    simulation.ts    fixed timestep and the wall-clock accumulator
  ui/              rendering and input only
    market.ts  company.ts  rivals.ts  shares.ts  debug.ts  dom.ts
  main.ts          wiring
scripts/
  verify.ts        acceptance criteria
  lab.ts           batch probe
  balance.ts       price-ladder diagnosis, config derivation, A/B comparison
  archetypes.ts    strategy round-robin and win matrix
  sweep.ts         parameter grid search
  trace.ts         single-seed timeline
docs/
  FINDINGS.md      what the simulation revealed about the design
  BALANCE.md       how to derive the resource economy instead of sweeping for it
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

At the committed config, `npm run verify` passes 28/28, five of which are
explicitly labelled proxies for criteria that TASKS.md states qualitatively.
Across 120 evenly matched bot games every match reaches a result, 79 by takeover
with a median at 8.4 minutes, and none resolves before the economy has run. The
company ahead at four minutes goes on to win 76.8% of matches between differing
strategies.

Two measurement notes that matter more than they sound. Processing order used to
be worth roughly ten points of win rate and is now shuffled per tick; there is a
check holding it at 50/50. And two identical bots stay level at a 1.05x valuation
gap, which makes them useless for judging whether a strategy is dominant, so use
`npm run archetypes` for that. Both are written up in `docs/FINDINGS.md`.

Standing orders are off by default and do no work when disabled.

Strategic viability now passes: over 720 matches the six strategies sit inside a
12.1 point spread, all between 43.8% and 55.8%, which is about what six equal
strategies would produce at that sample. Getting there took the extraction field
plus escalating claim costs, and it cost some leader conversion; finding 14 in
`docs/FINDINGS.md` has the before and after and the honest downsides.

## Not implemented

Debt and interest, the four economic attacks, the simulation lab with JSON
export, multiplayer, and anything to do with art, setting or theme. Per
AGENT_BRIEF, presentation work should wait until Milestone I passes.
