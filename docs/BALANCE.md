# How to balance the resource economy

The config shipped in `src/game/config.ts` was reached by sweeping. That works
for five commodities and five buildings and stops working the moment a sixth of
either arrives. This is the method I would use instead, plus the evidence that it
works on the current game. Run it with `npm run balance`.

## What "balanced" has to mean here

Not equal payoffs. If every building earns the same at every moment, the choice
between them is arbitrary and the game has no content. The spec already says what
it should mean, in §23 and §24: no dominant opening, no dead commodity, margins
that cross zero, specialisation forced, the opponent's actions changing your best
move. Those are population statistics over many seeds, not properties of a single
match, which is why the whole thing has to be measured in batch.

So the working definition: **equal expected value at a chosen reference point,
unequal variance around it.**

## The defect the current numbers have

`npm run balance diagnose` on the committed config, whose baselines are still the
spec's (Ore 15, Water 18, Power 25, Metal 40, Food 45):

```
building       margin/s    cost   $/s per $1000 of capital
powerPlant       25.00     500    50.00
waterPump        18.00     500    36.00
oreMine          15.00     500    30.00
farm             20.75     800    25.94
metalWorks       18.75     800    23.44
spread best/worst: 2.13x
```

A **2.13x spread**, with Power Plant at the top and Metal Works at the bottom.
That single number explains the whole of finding 7 in `FINDINGS.md`: the bot was
not neglecting the
processing chain out of timidity, it was correctly noticing that a $500 building
earning $25/s beats an $800 building earning $18.75/s by more than two to one. No
amount of AI tuning fixes a price ladder that says one option is twice as good.

The second half of the same diagnosis: at elasticity 1 the equilibrium price is
`baseline x demand / netSupply`. With the spec's Metal demand of 0.06/s, metal's
equilibrium with a single producer was $0.60. Metal was not a commodity, it was a
rounding error.

## The method

Two inputs. Everything else falls out.

### 1. One target return on capital sets the whole price ladder

Pick `r`, in dollars per second of margin per $1000 of build cost. Then

```
baseline price of c = r x (capital needed to sustain 1 unit/s of c) / 1000
```

where the capital chain includes the producers of the inputs. A Metal Works costs
$800, and sustaining it needs 0.6 Ore/s ($300 of mine) and 0.25 Power/s ($125 of
plant), so metal's chain capital is $1,225 and at `r = 35` its baseline is $42.9.
Ore's chain is just the $500 mine, so ore is $17.5.

This makes the price ladder a consequence of the build costs rather than a
separate set of numbers to keep in sync. Every building earns the same return on
the capital tied up in it, by construction, and the 2.13x spread above collapses
to 1.0x.

Deeper chains automatically command higher prices, which is the shape you want:
the processed tier is worth more because more capital stands behind it, not
because someone picked a bigger number.

### 2. One reference slot mix sets the demand constants

Decide the distribution of buildings you want to see mid-game. Then, at
elasticity 1,

```
demand constant for c = net units/s of c that reference mix puts on the market
```

Setting the constant equal to the reference net supply makes the baseline price
its own equilibrium, because `P* = baseline x demand / netSupply` and the two
terms cancel. Anything the players do that deviates from the reference mix moves
the price away from baseline in a direction they can read.

### 3. Check that the mix you asked for is arithmetically reachable

This is the step that is easy to skip and expensive to skip. With recipes that
eat one full unit of raw per unit of output, an even slot distribution is
impossible: two Ore Mines feeding two Metal Works put zero ore on the market, so
ore's demand constant solves to zero and its price runs to the ceiling. The raw
tier must outnumber the processing tier, or the recipe ratio has to come down.

Cutting Metal Works to 0.6 Ore and Farm to 0.6 Water makes a flat 20/20/20/20/20
reachable. **If you want equal representation, change the recipe ratios, not the
prices.**

### 4. One correction step, then stop

The analytic solve assumes supply is fixed. It is not: the demand you set changes
what the bots build, which changes supply. The first pass lands about 20% off,
and one multiplicative correction against measured prices closes most of it.

Do not iterate this to convergence. I tried; it overshoots and then diverges,
because the per-commodity update rule treats a coupled system as five independent
ones. Prices went 0.84 / 0.92 / 1.00 / 0.69 / 0.65 of baseline at iteration 0,
0.99 / 1.18 / 1.15 / 0.81 / 0.81 at iteration 1, and by iteration 4 the raws were
at 1.3 to 1.5 while metal was still stuck at 0.87. Iteration 1 was the best point
in the sequence. Past that, use a scored search over the whole config rather than
a fixed point per commodity.

## Does it work?

`npm run balance compare`, 60 seeds each, bot vs bot:

| | committed config | derived candidate |
|---|---|---|
| slot share spread | 10.6% to 29.0% | **17.5% to 21.5%** |
| Metal Works share | 10.6% | **21.4%** |
| distinct openings | 20 | 21 |
| most common opening | 23.3% | 28.3% |
| matches ending in takeover | 59/60 | **60/60** |
| inside the 8-15 min band | 52/60 | **60/60** |
| price / baseline, worst commodity | 0.75 | **0.80** |
| baseline crossings per match | 3.8 to 5.6 | 2.4 to 4.2 |

The derived config is better on every axis except volatility. It was produced
from two numbers and a mix, not from a sweep.

It is also *controllable*, which is the part that matters for adding a sixth
commodity later. Asking for different reference mixes gives emergent mixes that
track them:

| reference mix asked for | mix that emerged |
|---|---|
| 30 / 20 / 20 / 20 / 10 | 30.9 / 17.8 / 19.7 / 22.7 / 8.9 |
| 20 / 20 / 30 / 10 / 20 | 18.2 / 22.2 / 27.4 / 14.2 / 18.0 |
| 40 / 10 / 20 / 20 / 10 | 39.4 / 10.5 / 18.8 / 22.8 / 8.5 |
| 20 / 20 / 20 / 20 / 20 | 20.4 / 19.2 / 17.5 / 21.4 / 21.5 |

Within a few points every time. You state the economy you want and the config
follows, rather than the other way round.

## What the knobs actually do

Tested, not assumed:

- **Build costs and the ROC target** set the price *ladder*. Orthogonal to
  everything else.
- **Demand constants** set the price *level* relative to baseline.
- **Trade impact `k`** is the volatility knob, and the only one. Baseline
  crossings per match went 1.2-4.5 at `k = 0.003`, 2.4-4.2 at 0.006, 4.0-6.7 at
  0.012, 4.4-8.4 at 0.02. It is not fully independent though: at 0.02 the price
  level ran to 3.6x baseline and the slot spread started degrading, so treat
  ~0.012 as the top of the usable range.
- **Demand elasticity** is *not* a volatility knob. I expected it to be. Sweeping
  0.4 to 2.2 moved baseline crossings by less than one per match. It controls how
  hard price is pulled back to the supply-determined level, not how much it jumps
  per trade. Worth knowing before someone spends an afternoon on it.

So if the derived config feels too placid, raise `k` toward 0.012 and leave the
rest alone.

## The structural fix I would make alongside this

Ore and Metal have no recurring sink. Metal is spent only on HQ upgrades, which
stop at level 3; Ore feeds only Metal Works. That means neither can be squeezed:
a rival flooding the metal market costs you nothing, because you were not going
to buy metal anyway.

One rule fixes it: **a small per-building maintenance draw in Power and Metal,
per second, for every standing building.** It gives Metal a sink that scales with
the size of the economy rather than a one-off; it puts Power on everyone's
critical path continuously; and it means expansion carries a running cost, which
is the cheapest available brake on snowballing (SPEC §24). Against the §27 scope
gate it passes on all four questions.

That also does the job that "players cannot produce everything" is currently not
doing. Right now six of 125 three-slot combinations are fully self-sufficient
(FINDINGS.md, finding 6); a Metal upkeep makes the processing chain compulsory,
so autarky needs Ore Mine plus Metal Works plus Power Plant and there is no room
left for Food or Water.

I have not implemented this. It is a mechanic, not a tuning change, and it should
go in with Milestone F's debt so both can be measured against the same baseline.

## Where this ends up

For anything past five commodities, the sequence is:

1. Fix build costs and pick `r`. Prices follow.
2. Pick the reference mix. Demand constants follow.
3. Check the mix is reachable given the recipe ratios; adjust ratios, not prices.
4. One correction step.
5. Set `k` for the volatility you want.
6. Only then run a scored search, over a scalar objective combining opening
   entropy, minimum slot share, price-clamp count, margin sign changes and the
   match-length band, and only over the parameters steps 1-5 could not fix.

Step 6 is where an optimiser earns its keep, and CMA-ES is the standard choice
for a low-dimensional continuous objective with no gradient
([Hansen & Ostermeier 2001](https://direct.mit.edu/evco/article/9/2/159/892/Completely-Derandomized-Self-Adaptation-in)).
Each 60-seed evaluation takes a couple of seconds headless, so a few thousand
evaluations is an afternoon.

The one thing batch bot-vs-bot cannot tell you is whether a strategy is
*dominant*, because two identical bots hide it (FINDINGS.md, finding 8). The
established technique for that is restricted play: handicap one side by removing
a strategy or forcing a line, and measure how much the win rate moves
([Jaffe et al., AIIDE 2012](https://homes.cs.washington.edu/~zoran/jaffe2012ecg.pdf)).
That is also the honest test for Milestone D's "early upgrade is not always
optimal", which currently only passes as a proxy: run a bot forced to rush HQ2
against one forced to spend the same cash trading, and see whether either wins
more than about 60%.
