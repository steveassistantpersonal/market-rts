# Findings from building Milestones A–E

Written for the next person to pick this up. Everything here came out of running
the simulation, not from reading the spec. Numbers cited are from
`npm run lab -- 60 1500` and `npm run verify` at the committed config.

The short version: the market model works and is legible, production pivots
happen, and the endgame is now earned rather than scheduled. Two things in the
spec do not survive contact with the simulation. One open failure remains, and
it is strategic viability rather than anything in the market itself.

Findings 3, 11 and 12 were revised after further measurement. Where an earlier
conclusion turned out to be wrong, the correction is in the text rather than a
quiet edit, because the wrong turn is itself worth knowing about.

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

## 3. The takeover was on a clock. It is not any more.

**The original problem.** A company's ready cash is at its maximum in the first
second of a match and falls from there as cash turns into buildings, inventory
and HQ levels. Share price tracks valuation. So the cheapest moment to buy out a
rival was the opening, and it got harder from then on. Match length tracked
`hostileUnlockSeconds` almost one for one: median 5.8 minutes at 180, 8.1 at 300,
10.1 at 480. Remove the lock and 144 of 150 matches finished inside three
minutes. The endgame was not earned, it was scheduled.

Raising the premium ramp does not fix this on its own. At kick-off cash *equals*
valuation, so making parity unaffordable requires roughly a 1.4x lead, and in
batch runs a lead that size never appeared (see finding 11).

**The fix, in two parts.**

First, a floor under the share price: `stocks.minSharePrice`, raised from $250 to
$3,000. A full takeover now costs more than a company starts with, so minute one
is closed. The floor stops binding once a company is worth about $15,000, which
it reaches by playing well, so the endgame opens when the economy has produced
something rather than when the clock says so. A company that grows faster gets
there sooner, which is the pressure the design wanted all along. The floor also
still does its original job of stopping a bankrupt company being bought for
nothing.

Second, a final whistle at 15 minutes, decided on valuation. Two evenly matched
companies can legitimately reach the end with neither able to afford a takeover.
Before, that meant a match that never resolved: 28 of 120 even games ran past 20
minutes. Something has to end the match, but it does not have to be the same
thing that decides when the endgame may begin.

`hostileUnlockSeconds` is now 0 and should stay there.

**What it costs.** The tight 8-15 band the timer produced was an illusion; it
clustered 114 of 180 matches into the two minutes right after the lock lifted.
Real match length is a distribution now, and a wider one: median 8.4 minutes over
120 even matches, 46 of 79 takeovers inside 8-15, the rest split between quicker
wins and games that go to the whistle. Against mismatched opponents 12 of 574
resolve inside three minutes, which reads as a blowout rather than a bug.

The gain: the four-minute leader now wins 76.8% of matches between differing
strategies, up from 71.7% under the timer, and nothing resolves before the
economy has run.

**On Milestone F.** The earlier recommendation here was to build debt next,
because §16 makes debt the source of late-game vulnerability. Measurement does
not support that any more. Buildings stall for want of inputs 0.70% of
building-time, companies go short on food or power 0.73% of the time, and cash
falls below $400 in 1.0% of company-time. Nobody is running out of money, so
debt-as-lifeline is solving a problem the game does not have. If debt goes in, it
should go in as leverage.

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
| Market movement is understandable | Likely. Price follows `sign(demand - supply)` and the panel shows both numbers. |
| Opportunities are temporary | Yes. Metal Works margin changed sign in 40/40 seeds, mean swing $126/s. |
| Production pivots are common | Yes, arguably too common. ~20 per company per match. |
| Opponent actions matter | Yes. Silencing the bot moves prices by up to 362% over three minutes on the same seed. |
| Takeover creates tension | Now earned rather than timed (finding 3). The four-minute leader wins 76.8%. Whether it *feels* tense is a question for the 20 games. |
| Several strategies are viable | **No.** 40.5 point spread across archetypes, four of six outside 40-60 (finding 13). |
| The dashboard version is already enjoyable | Unanswered. Needs the 20 human games. |

One of seven now fails outright and one is unanswerable without playing.

The failing one is strategic viability, and the lever for it is the resource
economy rather than the endgame: the price ladder still has a 2.13x return-on-
capital spread, and Ore and Metal still have no recurring sink. Both are worked
through in `docs/BALANCE.md`, including a derived config that narrows the slot
spread from 10.6-29.0% to 17.5-21.5%.

I would do that before the 20-game go/no-go, and would no longer put Milestone F
ahead of it: the measurements in finding 3 show debt-as-lifeline is not needed.

---

## 11. Processing order was worth ten points of win rate

Companies were processed in a fixed array order every tick. Acting first means
buying your recipe inputs before anyone has pushed the price up; acting last
means choosing on fresher numbers. Both are real edges, and one company had the
same one for the whole match.

Measured across 400 bot-vs-bot matches on identical rules, the company evaluated
second won 59.2% of decided games (236 of 396, p = 0.0001). That is not noise and
it silently biased every batch measurement taken before it was found.

Fixed by drawing a fresh processing order from the seeded stream every tick,
applied to production, standing orders and bot decisions alike. Re-measured at
198 / 198. A `Fair` check in `npm run verify` holds it there.

The earlier phase stagger in `state.ts` is retired. It broke the bots out of
lockstep, which was its job, but it did so by permanently handing one of them the
later and better-informed slot. A per-tick shuffle does the same job and is fair
in expectation.

---

## 12. Two identical bots cannot measure this game

Finding 8 said symmetric bots understate variance. It is worse than that: they
make several of the questions unanswerable.

Across 300 symmetric matches the median valuation gap at five minutes was 1.05x.
Nothing in the batch was ever ahead, so nothing could show whether being ahead
wins, whether a line is dominant, or whether a takeover can be earned. When I
first measured "does money buy victory" against symmetric bots the answer looked
like a weak 65%; conditioned on an actual lead, a 1.5x edge at five minutes wins
93.8% and a 2x edge wins 100%. The conversion was never broken. The instrument
could not see it.

`npm run archetypes` fixes the instrument. Five strategy weightings plus the
neutral one, played round-robin, all running the same bot code with different
dials so a win rate difference is a statement about the game rather than about
who got the better implementation. Median gap at four minutes rises to 1.14x and
the leader converts at 71-77%.

Two warnings about it. It is slow, a few minutes for a full matrix. And the
rankings move a lot when endgame parameters move, so treat any single run as
indicative: the sample is 20 seeds per ordered pairing by default.

---

## 13. "Several strategies are viable" currently fails

The first thing the new instrument says is not comfortable. On the shipped
config, over 600 matches:

| archetype | win rate |
|---|---:|
| balanced | 72.0% |
| extractor | 60.5% |
| expander | 58.0% |
| processor | 44.0% |
| raider | 34.0% |
| trader | 31.5% |

A 40.5 point spread, with four of six outside a healthy 40-60 band. The tuning
in finding 3 narrowed it from 57.5 points but did not fix it.

Two caveats worth holding. The `trader` archetype is not really a trading
strategy: it holds more stock and builds less, but it has no rule for buying low
and selling high, because the bot has no speculative behaviour to weight. Its
31.5% may be an indictment of my archetype definition rather than of the game.
The same doubt applies to `raider`, which mostly just under-builds.

What is not in doubt is that `balanced` tops the table. No exotic line beats
playing the economy straight, which is reassuring for the design and unhelpful
for the Milestone I criterion, which wants several lines to be live.

This is the open item I would take next, and it needs the recipe and price
changes in `docs/BALANCE.md` more than it needs more endgame tuning.

---

## 14. The extraction field, and what it cost to make it work

Sites are claims on finite deposits: a commodity, a yield multiplier, a reserve,
and a price. Extractors need one; processors do not. There is no position and
nothing is adjacent to anything, so this is not the spatial system SPEC §4
defers — the only spatial fact modelled is scarcity.

It went in because strategic viability was the one criterion failing outright
(finding 13) and the slot cap was doing that job badly. It did not work first
time, and the intermediate states are the useful part.

**First pass: the spread got worse, not better.** 40.5 points to 57.5. A finite
field rewards grabbing capacity early and never letting go, so the
expansion-first archetype went to 75% and the low-build one to 17.5%. The field
had introduced exactly the snowball SPEC §24 warns about.

**Match length collapsed too**, to a 6.8 minute median with takeovers as early
as 2.8 minutes. My first guess was that claim spend was vanishing from valuation,
repeating the `bookValueFraction` mistake in finding 4. Booking claims as an
asset barely moved it. The actual cause was that claims and depletion together
roughly halve a company's valuation, so the flat $3,000 share price floor — which
had been calibrated against the old, richer economy — now bound for most of the
match and fixed a takeover at about $16,100 regardless of how anyone played.
Raising it to $4,500 restored the distribution.

**The fix for the spread was one rule**, and it was one the game already used:
each further deposit a company holds costs `claimEscalation` times more than the
last, exactly as a further share in a rival does. At 1.7:

| | before the field | field, no escalation | field, escalation 1.7 |
|---|---|---|---|
| strategy spread | 40.5 pts | 57.5 pts | **12.1 pts** |
| archetypes inside 40-60% | 2 of 6 | 2 of 6 | **6 of 6** |
| median match | 6.0 min | 9.1 min | **10.3 min** |
| inside the 8-15 band | 18% | 82% | **84%** |
| resolved under 3 min | 9 | 0 | **0** |
| valuation gap at 4 min | 1.14x | 1.28x | **1.40x** |

Measured over 720 matches, 240 per archetype. At that sample the standard error
is 3.2 points, so a 12.1 point range across six strategies is about what six
genuinely equal strategies would produce by chance. Milestone I's "several
strategies are viable" passes for the first time.

**What it cost.** Two things got worse and neither should be buried:

The four-minute leader now converts at 61.3%, down from 71.3%. Leads are larger
but less decisive, which is the direct consequence of a system where nobody can
corner the field. Whether that reads as healthy comeback potential or as
economic advantage failing to pay is a judgement for the 20 games.

Matches ending in takeover fell from 81% to 55%; the rest go to the whistle on
valuation. The endgame is less often the thing that finishes a match.

**Also worth knowing.** Reserves finish at about 28% remaining with 7.5 of 12
deposits worked out, so depletion genuinely bites rather than being decoration.
Pivots settled at 9.3 per company, roughly half the pre-field 16, because a
company that holds good ground has less reason to move — a real design
consequence rather than a regression.

**Unfinished.** The player's Build button still auto-picks the best open deposit
of the right kind. That is a placeholder: choosing which deposit to take is the
most interesting decision the field adds, and the board needs to present it.
