# BUILD SPEC

## 1. Minimal complete game

The first complete playable build should contain:

- 5 commodities
- one shared market price per commodity
- buy/sell actions that move price
- limited production slots
- input/output production chains
- external baseline demand
- one rule-based bot
- company valuation
- company shares
- hostile takeover victory
- debt
- a very small set of economic attacks
- seeded randomness
- telemetry and debug controls

Do not add art-heavy or infrastructure-heavy systems until this version is fun.

---

## 2. Commodities

Use five commodities initially:

| Resource | Role | Function |
|---|---|---|
| Ore | raw | input to Metal |
| Water | raw | input to Food |
| Power | utility | input to processing and recurring demand |
| Metal | processed | upgrades/building economy |
| Food | processed | recurring company consumption |

Optional later sixth commodity: Tech.

Do not add more resources until these five create meaningful opportunity costs.

---

## 3. Production recipes

Rates are per simulated second.

### Ore Mine
- output: 1.0 Ore
- build cost: $500

### Water Pump
- output: 1.0 Water
- build cost: $500

### Power Plant
- output: 1.0 Power
- build cost: $500

### Metal Works
- input: 1.0 Ore
- input: 0.25 Power
- output: 1.0 Metal
- build cost: $800

### Farm
- input: 1.0 Water
- input: 0.25 Power
- output: 1.0 Food
- build cost: $800

These are starting values only. All numbers must live in central configuration.

---

## 4. Production slots

HQ Level 1: 3 slots  
HQ Level 2: 5 slots  
HQ Level 3: 7 slots

One slot contains one building.

Players can:
- build,
- demolish,
- replace.

Demolition refund: start at 25% of original build cost.

The purpose of the slot cap is to force non-autarky.

Do not implement spatial adjacency initially.

If specialization needs reinforcement, temporarily use:

- 1 identical building: 100%
- 2: 115%
- 3: 130%
- 4+: 140%

---

## 5. Shared market

One global price exists for each commodity.

No bid/ask spread in the PoC.

### Buy

`P_new = clamp(P_old * exp(k*q), P_min, P_max)`

### Sell

`P_new = clamp(P_old * exp(-k*q), P_min, P_max)`

Initial parameters:

- `k = 0.006`
- `P_min = 1`
- `P_max = 500`

All players affect the same prices.

This is the central system.

---

## 6. Slippage

Large trades must not execute entirely at the pre-trade price.

For the first implementation, process the transaction in single-unit or small substeps and accumulate total cost/revenue.

Example:

```ts
let total = 0;
for (let i = 0; i < amount; i++) {
  total += price;
  price *= Math.exp(k);
}
```

This makes a large buy progressively more expensive and a large sale progressively less valuable.

---

## 7. External demand

Add continuous positive demand pressure so the market cannot stagnate.

Starting rates:

- Ore: 0.05/s
- Water: 0.08/s
- Power: 0.12/s
- Metal: 0.06/s
- Food: 0.14/s

Scale with one debug multiplier.

Later add seeded demand profiles such as:
- industrial,
- agricultural,
- energy-heavy,
- construction boom.

---

## 8. Company consumption

Each company continuously consumes:

- Food: 0.20/s
- Power: 0.10/s

If inventory is missing:
1. auto-buy from market;
2. if cash is insufficient and debt is enabled, buy on credit.

This recurring demand creates dependency.

---

## 9. Inventory and trading

Companies hold inventory.

Player actions:
- Buy 10
- Sell 10

Later:
- Buy 50
- Sell 50
- Sell all
- optional automation

Production should initially enter inventory rather than auto-sell.

Holding inventory enables speculation and exposure to price movement.

---

## 10. Building profitability

Display a live estimate for each processor:

`profit/s = output_rate * output_price - Σ(input_rate * input_price)`

Example:

`Metal Works margin = MetalPrice - OrePrice - 0.25*PowerPrice`

The UI should make it obvious when a building crosses from profitable to unprofitable.

This estimate is informational; realized profit still depends on actual selling.

---

## 11. Starting prices

Use deterministic seeded randomness.

Baselines:

- Ore: 15
- Water: 18
- Power: 25
- Metal: 40
- Food: 45

Recommended:

`startPrice = baseline * exp(randomNormal(0, sigma))`

with:

`sigma = 0.35`

Clamp pathological extremes.

Purpose: prevent fixed openings.

---

## 12. Bot V1

The first bot must be simple.

Every ~1 simulated second:

1. estimate current profit/s for possible buildings;
2. fill empty slots with attractive options;
3. replace the worst building only if improvement exceeds a threshold;
4. maintain basic Food/Power safety;
5. sell excess inventory;
6. once shares exist, sometimes spend on takeover according to aggression.

Suggested score:

`score = expectedProfitPerSecond - switchingPenalty - riskPenalty`

No machine learning.

No deep search.

The system, not the bot, should create complexity.

---

## 13. HQ upgrades

Upgrades add production capacity.

Suggested implementation:

- L1 → L2: cash + Metal
- L2 → L3: more cash + more Metal

Exact costs must be tuned so upgrading competes with:
- trading,
- building,
- buying shares.

Upgrading should not always be correct.

---

## 14. Company valuation

Initial formula:

`value = cash + inventoryMarketValue + buildingBookValue - 1.5*debt`

Keep this transparent.

It exists mainly to support share pricing.

---

## 15. Shares and victory

Each company has 5 shares.

At start:
- founder owns 2,
- 3 are public.

Approximate public share price:

`sharePrice = companyValue / 5`

The player may:
- buy public shares in rivals = attack,
- buy public shares in self = defense.

Initial takeover rule:
- control 3 rival shares → takeover victory over that company.

If self-buying creates hard lockouts, add a premium final-buyout rule later.

This system should create:

`cash → economy`
versus
`cash → defense`
versus
`cash → attack`

---

## 16. Debt

Add debt only after production, bot, and shares work.

Debt should allow continued operation rather than hard failure.

Suggested interest per minute:

| Debt / Assets | Interest |
|---|---:|
| <10% | 2% |
| 10–25% | 5% |
| 25–50% | 10% |
| >50% | 20% |

Debt:
- lowers valuation,
- compounds,
- enables risky greed,
- should not instantly disable a player.

---

## 17. Economic attacks

Only after the economic loop works.

Use four actions:

### EMP
Disable one rival building for 15–20 s.

### Hijack
Redirect one rival building's output to attacker for 10–15 s.

### Rumor / Shortage
Apply temporary positive market pressure to one commodity.

### Security
Blocks the next hostile action against one protected building.

Rules:
- shared cooldown,
- escalating price after purchases,
- price increase is visible,
- buyer identity can remain hidden.

Economic attacks must amplify the market game, not replace it.

---

## 18. Architecture

Strict separation:

```text
Player/UI actions
       ↓
Simulation core
       ↓
GameState
       ↓
Rendering
```

Simulation code must not depend on DOM APIs.

Recommended eventual structure:

```text
src/
  game/
    config.ts
    types.ts
    rng.ts
    state.ts
    market.ts
    production.ts
    company.ts
    stocks.ts
    debt.ts
    ai.ts
    simulation.ts
  ui/
    market.ts
    company.ts
    rivals.ts
    debug.ts
  main.ts
```

Do not split files prematurely if the code is still small.

---

## 19. Determinism

All random simulation events must use seeded RNG.

Never use `Math.random()` inside gameplay simulation.

Same:
- seed,
- config,
- player inputs,
- bot code

should reproduce the same match.

This is required for:
- debugging,
- balance comparison,
- regression tests,
- batch simulation.

---

## 20. Timing

Use a fixed simulation timestep.

Recommended:
- tick = 0.1 s
- rendering = requestAnimationFrame
- debug speeds = 1×, 5×, 20×, 100×

Use an accumulator so simulation outcome does not depend on display framerate.

---

## 21. Debug UI

Required controls:

- pause
- speed selector
- reset same seed
- new seed
- trade impact
- external demand multiplier
- starting-price variance
- bot decision interval
- bot aggression
- later: interest multiplier

Display:

- seed
- current prices
- price trend
- inventories
- production/s
- consumption/s
- building profit/s
- cash
- debt
- valuation
- share ownership
- recent bot actions

---

## 22. Telemetry

Per commodity:
- price history
- buy volume
- sell volume
- production
- consumption

Per company:
- cash
- debt
- valuation
- inventory
- production mix
- number of building pivots
- share purchases

Per match:
- seed
- duration
- winner
- takeover timing
- min/max price
- volatility

Later export JSON and optionally CSV.

---

## 23. Balance targets

A healthy prototype should show:

### Volatility
Prices create opportunities.

### Legibility
Players can usually explain price movement.

### Self-correction
High prices attract supply; supply tends to reduce price.

### Commitment
Switching production is possible but not free.

### Specialization
Producing everything is inefficient or impossible.

### Interaction
Opponent activity changes your best move.

### Strategic conversion
Economic advantage must be converted into victory.

### Replayability
Different seeds create different openings.

---

## 24. Failure modes

### Market too stable
Increase trade impact, demand variability, or scarcity.

### Market too chaotic
Reduce impact/event magnitude and increase smoothing.

### One commodity dominates
Vary starting prices, recipes, and demand profiles.

### Players become autarkic
Reduce slots or increase competing needs.

### Too much spreadsheet watching
Improve live margins, trends, transaction feedback, and sparklines.

### Snowballing
Use slot caps, takeover pressure, upgrade opportunity costs, and debt effects.

---

## 25. Development phases

### Phase 0 — Market Toy
Already started.

Contains:
- five prices,
- cash,
- inventory,
- buy/sell,
- market impact,
- external demand,
- tuning sliders.

Exit:
trades create immediate, understandable price changes.

### Phase 1 — Production
Add:
- 3 slots,
- five buildings,
- recipes,
- build/rebuild,
- consumption,
- profit/s.

Exit:
the optimal production choice changes during play.

### Phase 2 — Opponent
Add:
- one bot,
- identical economic rules,
- bot trading/production.

Exit:
opponent behavior visibly changes player opportunities.

### Phase 3 — Endgame
Add:
- valuation,
- shares,
- takeover.

Exit:
reinvestment and attack meaningfully compete.

Target match:
8–15 minutes.

### Phase 4 — Risk
Add:
- debt,
- interest,
- credit purchases,
- valuation penalty.

Exit:
temporary debt can be rational, excessive debt dangerous.

### Phase 5 — Economic combat
Add:
- EMP,
- Hijack,
- Rumor,
- Security.

Exit:
attacks create timing/counterplay without replacing the economy.

### Phase 6 — Replayability / simulation lab
Add:
- demand profiles,
- seeded starts,
- bot archetypes,
- 100× mode,
- headless bot-vs-bot batches,
- telemetry export.

Exit:
no obvious dominant opening across many seeds.

---

## 26. PoC success definition

The prototype is successful if the plain dashboard repeatedly produces decisions such as:

- “Power is too expensive; I should stop processing.”
- “The opponent is flooding Metal; I should exit that market.”
- “Food is lucrative, but my own farms may crash it.”
- “I can upgrade, but then I cannot buy their share.”
- “I can tolerate debt for another minute to keep booming.”
- “That price spike looks manipulated; should I sell into it?”

If these decisions are not interesting without art, do not proceed to art.

---

## 27. Scope gate

Before adding any feature, ask:

1. Does it create a new strategic tradeoff?
2. Does it strengthen shared-player interaction?
3. Does it improve adaptation or prediction?
4. Could the same effect be achieved with a simpler rule?

If the answer is mostly no, postpone it.

---

## 28. Originality/IP constraint

Use high-level design inspiration only.

Do not copy proprietary:
- names,
- factions,
- buildings,
- map layouts,
- UI,
- text,
- icons,
- sounds,
- art,
- exact balance values.

The final product must develop its own theme and presentation after the PoC is validated.
