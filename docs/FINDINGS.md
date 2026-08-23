# Findings from building Milestones A–E

Written for the next person to pick this up. Everything here came out of running
the simulation, not from reading the spec. Numbers cited are from
`npm run lab -- 60 1500` and `npm run verify` at the committed config.

The short version: the market model works and is legible, production pivots
happen, and matches land in the 8–15 minute band. Two things in the spec do not
survive contact with the simulation, and one of them is load-bearing for
Milestone I.

---

## 1. The external demand rates in SPEC §7 flatline the market

**Spec values:** Ore 0.05/s, Water 0.08/s, Power 0.12/s, Metal 0.06/s, Food 0.14/s.

**Problem:** a single building produces 1.0 units/s. External demand is therefore
between 7x and 20x smaller than one producer. With the exponential price rule and
`k = 0.006`, one Ore Mine selling its output drives ore down roughly 30% per
minute while external demand pushes it up 0.03% per second. Every commodity
anyone produces reaches `P_min` within about a minute, and the game becomes a
race to the floor.

**Change:** rates raised to the same order as one building (Ore 0.90, Water 0.95,
Power 1.15, Metal 0.72, Food 0.85 at baseline price). The spec figures are kept
in `config.ts` as `SPEC_NPC_DEMAND_PER_SECOND` for reference.

**Result:** roughly one dedicated producer holds a commodity near its baseline, a
second producer roughly halves it, and no producer at all sends it toward the
ceiling. The sign of `(demand − supply)` is now the thing the player is reading,
which is what SPEC §23 "legibility" is asking for.

---

## 2. Constant demand cannot hold a price at all

Even at the corrected magnitude, constant demand only relocates the problem.
Total supply grows every time anyone upgrades their HQ; total demand does not.
Batch runs with constant demand deflated to the floor in every seed regardless of
how the companies played — the price level was a function of the clock, not of
anyone's decisions.

**Change:** one elastic term, `demand = base × (baseline / price) ^ elasticity`,
with `elasticity = 1.0`. Setting it to `0` recovers the spec's behaviour exactly.

**Why this rather than more tuning:** it is the smallest rule that gives the
demand side the same self-correction SPEC §23 already asks of the supply side,
and it replaces a whole family of per-commodity hand-corrections (SPEC §27
question 4). It also makes the equilibrium legible: with elasticity 1, price
settles at `baseline × base_demand / net_supply`, so "two farms halve the food
price" is exactly true and a player can learn it.

---

## 3. The takeover pressure curve runs backwards — this is the important one

A company's ready cash is at its maximum in the first second of the match and
falls from there as cash converts into buildings, inventory and HQ levels. Share
price tracks valuation. So the cheapest moment to buy out a rival is the opening,
and it gets harder from then on. Nothing in Milestones A–E makes a company
*progressively more vulnerable*.

The sweep in `scripts/sweep.ts` shows the consequence sharply. Across the whole
premium × bot-aggression grid, outcomes were bimodal: either takeovers landed
inside two minutes, or they never landed at all. There was no setting that
produced takeovers at minute ten as a consequence of the economy.

**Current stopgap:** `stocks.hostileUnlockSeconds = 480`. Hostile purchases are
locked for the first eight minutes. With that lock, 59/60 bot-vs-bot matches end
in takeover with a median of 10.7 minutes and 53/59 inside the target band. But
be honest about what that number means: **match length currently tracks the lock,
not the economy.** Moving the lock moves the median almost one-for-one.

**The real fix is Milestone F.** SPEC §16 already contains the missing system:
debt lowers valuation, compounds, and "excessive debt creates takeover
vulnerability". That is precisely a mechanism that makes a company *more* buyable
the longer it over-extends — the pressure curve the endgame needs. Milestone E
was specified to be built before debt, and in isolation it has no engine.

Recommendation: build Milestone F next, then delete or greatly reduce
`hostileUnlockSeconds` and re-run the sweep. If takeovers cluster around
over-leveraged companies rather than around the clock, the endgame is real.

---

## 4. Valuing buildings below cost punishes the player for playing

The first implementation used `bookValueFraction = 0.6`, on the reasoning that a
slot is illiquid. The effect in batch runs was the opposite of intended: a
company that spent $1,800 on three buildings lost ~$720 of valuation instantly,
so **the company that built its economy became cheaper to buy than the company
that sat on its cash.** Takeovers landed at 41 seconds against players who had
done nothing wrong except invest.

**Change:** `bookValueFraction = 1.0`; HQ upgrade spend is carried as
`hqBookValue`. Investment is now valuation-neutral, and share price reflects size
rather than liquidity.

Note this makes SPEC §14's formula slightly less punchy but much safer. If a
liquidity discount is wanted back later, it has to be paired with something that
values *earning power*, otherwise it will re-create this exact bug.

---

## 5. Defending with your own shares originally made you easier to take over

SPEC §15 offers self-purchase as defence. Implemented literally — cash leaves the
company to buy a share off the float — it lowers your valuation, which lowers
your share price, which makes the attacker's remaining purchases cheaper. Measured
across the scripted test: defending made a takeover **21% cheaper**.

**Change:** a buyback is booked as treasury stock (`company.treasury`), so the
cash stays on the balance sheet as an asset. The defender converts liquidity into
protection without becoming a bargain. Measured now: defending makes a takeover
12% more expensive, and $12,000 spent on buybacks raises the attacker's bill 19%
more than the same $12,000 left in the bank.

Also implemented, per SPEC §15's deferred note: once the float is empty a share
can be prised off a holder at `forcedBuyoutPremium`, paid to that holder. This
removes the hard lockout where a founder holding all five shares is immortal.

---

## 6. Autarky is possible with three slots — decide whether you mind

TASKS Milestone B asks that "the player cannot efficiently self-produce
everything with three slots". Both readings were checked:

- No three-slot combination produces all five commodities. That holds trivially,
  since there are five buildings.
- **6 of 125 three-slot combinations cover the company's own consumption
  entirely** — Water Pump + Power Plant + Farm is the clean one. Such a company
  never has to touch the market to survive.

The reason is structural: Ore and Metal have no recurring company consumption at
all, so "everything you need" is really only Food, Power and Water. The pillar
"players cannot produce everything" is not currently enforced by the recipes; it
is enforced by profit. The best three-slot plan earns $63.5/s and must buy on the
market; the best self-sufficient plan earns $52.3/s, 18% less.

That is a soft version of the pillar. If you want a hard one, the cheapest lever
is to give something recurring a Metal cost — HQ upkeep, or a maintenance draw
per building — which puts the processing chain back on everyone's critical path.
It would also address finding 7.

---

## 7. Metal Works is the least-built building

At the end of a match, Metal Works occupies about 11% of all slots, against
~28% each for Water Pump and Power Plant. The processing chain is the most
interesting part of the design and it is the part the economy uses least.

Two contributing causes:

1. It is the only recipe (with Farm) carrying real market exposure, and the bot's
   `riskPenaltyPerInput` prices that exposure honestly. Raw extraction is simply
   safer.
2. Metal's only sink is HQ upgrades. Once a company is at HQ3, metal demand is
   purely external.

This is worth fixing before Milestone I rather than after, because "the opponent
is flooding Metal, I should exit that market" is one of the decisions SPEC §26
names as the point of the whole exercise.

---

## 8. Two identical bots on identical information play identically

In the first bot-vs-bot batches the two companies had the same buildings and cash
within $400 of each other at every sample point, for fifteen minutes. That is not
a bug so much as a property: same rules, same market, same decision rule, same
tick.

Staggering the decision cadence (`state.ts`) breaks the lockstep and was enough
for the batches to be informative. But it means **the bot-vs-bot lab systematically
understates how often one side gets a decisive lead**, which is exactly the
condition an economically-driven takeover needs. Human-vs-bot will diverge much
more. Treat lab match lengths as a lower bound on variance, and get Milestone H's
bot archetypes in before drawing conclusions about snowballing.

---

## 9. A flat switching penalty is the wrong shape

SPEC §12 suggests `score = expectedProfitPerSecond - switchingPenalty - riskPenalty`
with a constant switching penalty. The actual cost of a pivot is the unrefunded
capital, which depends on what is being torn out — replacing an $800 Metal Works
costs $600 of sunk value, a $500 mine costs $375.

Implemented as amortized capital over `ai.capitalAmortizeSeconds`, for both the
new building's cost and the old one's sunk value. With a flat penalty the bot
churned ~53 slots per company per match; with amortized cost plus a minimum
building age it churns ~20, and the remaining pivots track real price moves.

---

## 10. Milestone D's acceptance criterion is only softly met

"Early upgrade is not always optimal" is currently evidenced by spread: HQ2 is
reached at mean 138s with a standard deviation of 86s. But **every** company
upgrades eventually, and none skips it. That is variance in timing, not a genuine
strategic fork.

The honest test is the A/B the criterion implies: a bot forced to rush HQ2 against
a bot forced to spend the same cash on trading, across many seeds. That needs
per-company strategy flags, which do not exist yet. Flagged as `[proxy]` in
`npm run verify` rather than claimed as a pass.

---

## Where this leaves Milestone I

Against the go/no-go list in TASKS.md, on the evidence available so far:

| Criterion | Status |
|---|---|
| Market movement is understandable | Likely. Price follows `sign(demand − supply)` and the panel shows both numbers. |
| Opportunities are temporary | Yes. Metal Works margin changed sign in 40/40 seeds, mean swing $126/s. |
| Production pivots are common | Yes, arguably too common. ~20 per company per match. |
| Opponent actions matter | Yes. Silencing the bot moves prices by up to 362% over three minutes on the same seed. |
| Takeover creates tension | Not yet earned. See finding 3 — the tension is currently on a timer. |
| Several strategies are viable | Partial. 20 distinct opening build sets, top opening 23%. But Metal Works is under-used (finding 7). |
| The dashboard version is already enjoyable | Unanswered. Needs the 20 human games. |

Two of seven are open and one of those is structural. My recommendation is to
build Milestone F before running the 20-game go/no-go, because debt is what turns
the endgame from a timer into a consequence.
