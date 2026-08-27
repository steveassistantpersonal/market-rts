import type { BotStrategy, BuildingDef, BuildingType, Commodity, Ledger } from './types';

/**
 * Single source of truth for every balance value (AGENT_BRIEF rule 3).
 * Nothing outside this file may hardcode a gameplay number.
 *
 * Values marked SPEC are taken verbatim from BUILD_SPEC.md.
 * Values marked TUNED were changed after batch simulation; the original spec
 * figure is kept in a comment so the deviation stays reviewable.
 */

export const SPEC_NPC_DEMAND_PER_SECOND: Ledger = {
  ore: 0.05,
  water: 0.08,
  power: 0.12,
  metal: 0.06,
  food: 0.14,
};

export const GAME_CONFIG = {
  simulation: {
    /** SPEC §20 */
    tickSeconds: 0.1,
    debugSpeeds: [1, 5, 20, 100],
    /**
     * The final whistle, and a designed victory path rather than a safety net.
     * Two evenly matched companies can reach it with neither able to afford a
     * takeover, which is a legitimate outcome; the match is then decided on
     * valuation. This is what allows the opening lock on hostile purchases to
     * be zero: something has to end the match, but it does not have to be the
     * same thing that decides when the endgame may start.
     */
    maxMatchSeconds: 900,
  },

  market: {
    /** SPEC §5: P_new = clamp(P_old * exp(±k*q), P_min, P_max) */
    tradeImpact: 0.006,
    minPrice: 1,
    maxPrice: 500,
    /** SPEC §11 */
    startingPriceSigma: 0.35,
    /** Clamp on the seeded lognormal, as a multiple of baseline (SPEC §11 "clamp pathological extremes"). */
    startingPriceClamp: { low: 0.45, high: 2.2 },
    /** SPEC §11 */
    baselines: {
      ore: 15,
      water: 18,
      power: 25,
      metal: 40,
      food: 45,
    } as Ledger,
    /**
     * TUNED. SPEC §7 lists 0.05-0.14/s. Those rates are one to two orders of
     * magnitude below building throughput (1.0 units/s), so any producer drives
     * its commodity to P_min within a minute and the market flatlines.
     *
     * These are the rates *at baseline price*. Sized so that roughly one
     * dedicated building holds a commodity near its baseline, a second producer
     * roughly halves it, and no producer at all sends it to the ceiling. That
     * makes the sign of (demand - supply) the thing the player is reading.
     * See SPEC_NPC_DEMAND_PER_SECOND above for the original figures.
     */
    npcDemandPerSecond: {
      ore: 0.9,
      water: 0.95,
      power: 1.15,
      metal: 0.72,
      food: 0.85,
    } as Ledger,
    /**
     * TUNED, not in SPEC. External demand responds to price:
     *   demand = base * (baseline / price)^elasticity
     * SPEC §7 specifies constant demand, which cannot hold a price anywhere:
     * total supply grows with HQ upgrades while demand does not, so every match
     * deflates to the floor regardless of play. One elastic term replaces a
     * whole family of hand-tuned corrections (SPEC §27 question 4) and gives the
     * market the self-correction SPEC §23 asks for from the demand side too.
     * Set to 0 to recover the spec's constant-demand behaviour.
     */
    npcDemandElasticity: 1.0,
    /** Length of the rolling price history, in ticks. 600 ticks = 60 simulated seconds. */
    historyTicks: 600,
    /** Exponential smoothing factor for the displayed per-second rates. */
    rateSmoothing: 0.06,
  },

  company: {
    /** SPEC §25 Phase 0 */
    startingCash: 10_000,
    /** SPEC §8 */
    passiveConsumptionPerSecond: {
      food: 0.2,
      power: 0.1,
    } as Partial<Ledger>,
    /** SPEC §4 */
    slotsByHqLevel: { 1: 3, 2: 5, 3: 7 } as Record<number, number>,
    /** SPEC §4: "Demolition refund: start at 25% of original build cost." */
    demolishRefund: 0.25,
    /**
     * Fraction of build cost counted as an asset in valuation (SPEC §14
     * "buildingBookValue").
     *
     * Kept at 1.0 deliberately. Any value below it means investing in your own
     * economy immediately lowers your share price, so the company that builds
     * is cheaper to buy than the company that sits on its cash. That inverts
     * the intended pressure and, at 0.8, produced takeovers inside the first
     * minute in batch runs.
     */
    bookValueFraction: 1.0,
    /** Default batch sizes for manual trades (SPEC §9). */
    tradeSizes: [10, 50],
  },

  trading: {
    /**
     * Standing sell orders (SPEC §9 lists "optional automation" as a later
     * addition to buy/sell).
     *
     * An order liquidates at a bounded rate rather than dumping the whole
     * position, so enabling one on a large stockpile is a decision with a cost
     * rather than a free exit. The cap tracks the company's own output, so a
     * standing order can always keep up with what its buildings make:
     *   rate = max(minRate, ownProductionOfThatCommodity * overshoot)
     */
    standingOrderMinRate: 2,
    standingOrderOvershoot: 1.5,
    /** Steps the keep-threshold spinner moves in. */
    standingOrderKeepStep: 5,
    /**
     * When an order is switched on with a keep of zero on a commodity the
     * company consumes, the threshold is seeded with this many seconds of its
     * own draw. Otherwise the order sells the ore its Metal Works is about to
     * buy straight back, and the company pays slippage twice for nothing.
     */
    standingOrderKeepSeconds: 15,
  },

  /**
   * The extraction field.
   *
   * Not in SPEC, which defers spatial rules entirely (§4, "do not implement
   * spatial adjacency initially"). This is not adjacency: sites have no
   * position and nothing is adjacent to anything. A site is a claim on a
   * finite deposit, and the only spatial fact is scarcity — there are only so
   * many ore deposits, some are better than others, and they run out.
   *
   * It replaces the slot cap as the thing that forces non-autarky. The cap did
   * that weakly: six of 125 three-slot combinations cover a company's own
   * consumption, and only profit discouraged them. A seed that deals you no
   * water sites makes food impossible rather than merely unwise.
   */
  field: {
    /** Sites generated per raw commodity. Processors need no site. */
    sitesPerCommodity: { ore: 4, water: 4, power: 4 } as Record<string, number>,
    /** Output multiplier, drawn lognormally per site and clamped. */
    yieldMean: 1.0,
    yieldSigma: 0.26,
    yieldMin: 0.55,
    yieldMax: 1.7,
    /**
     * Reserve, expressed as seconds of output at yield 1.0 and drawn
     * independently of yield. A rich site is not automatically a deep one.
     */
    reserveSecondsMean: 300,
    reserveSigma: 0.34,
    reserveSecondsMin: 120,
    reserveSecondsMax: 900,
    /**
     * Claim cost = base * yield^yieldExponent * (reserve/mean)^reserveExponent.
     * The yield exponent above 1 makes the best sites cost disproportionately
     * more, so taking the prize is a real commitment rather than a formality.
     */
    baseClaimCost: 700,
    claimYieldExponent: 1.5,
    claimReserveExponent: 0.5,
    /**
     * How much of a claim's cost stays on the balance sheet as the deposit
     * drains, as an exponent on the fraction of reserve remaining.
     *
     * 0 books the claim at full cost forever: spending on a deposit is
     * valuation-neutral, exactly as building is. 1 writes it down in step with
     * what is left, so a company running on worked-out ground is visibly worth
     * less and becomes easier to take over. That is the only mechanism in the
     * game that makes a company progressively MORE vulnerable, which is the
     * shape docs/FINDINGS.md finding 3 says the endgame has always lacked.
     */
    claimBookDepreciation: 1,
    /**
     * Each further deposit a company holds costs this multiple more than the
     * last, exactly as a further share in a rival does.
     *
     * Without it a finite field rewards grabbing capacity early and never
     * letting go: in batch runs the expansion-first archetype went to 75% and
     * the low-build archetype to 17.5%, widening the strategy spread the field
     * was meant to narrow. Escalation means the fourth deposit has to be worth
     * four deposits' worth of commitment, and it leaves the thin end of the
     * field affordable to a company that arrives late.
     */
    claimEscalation: 1.7,
  },

  /** SPEC §3. Rates are per simulated second. */
  buildings: {
    oreMine: {
      label: 'Ore Mine',
      buildCost: 500,
      inputs: {},
      outputs: { ore: 1.0 },
    },
    waterPump: {
      label: 'Water Pump',
      buildCost: 500,
      inputs: {},
      outputs: { water: 1.0 },
    },
    powerPlant: {
      label: 'Power Plant',
      buildCost: 500,
      inputs: {},
      outputs: { power: 1.0 },
    },
    metalWorks: {
      label: 'Metal Works',
      buildCost: 800,
      inputs: { ore: 1.0, power: 0.25 },
      outputs: { metal: 1.0 },
    },
    farm: {
      label: 'Farm',
      buildCost: 800,
      inputs: { water: 1.0, power: 0.25 },
      outputs: { food: 1.0 },
    },
  } as Record<BuildingType, BuildingDef>,

  hq: {
    /**
     * TUNED. SPEC §13 specifies "cash + Metal" for each step but leaves the
     * figures open. Sized so that L2 pays back in roughly two minutes of slot
     * output, which keeps it competing with shares rather than dominating them.
     */
    upgrades: {
      2: { cash: 3_000, metal: 50 },
      3: { cash: 9_000, metal: 140 },
    } as Record<number, { cash: number; metal: number }>,
  },

  stocks: {
    /** SPEC §15 */
    sharesPerCompany: 5,
    founderShares: 2,
    takeoverShares: 3,
    /** SPEC §14 */
    debtValuationMultiplier: 1.5,
    /**
     * TUNED. Floor under the share price, and the gate on the whole endgame.
     *
     * A company's cash equals its valuation at kick-off, so with a low floor a
     * takeover is exactly affordable in minute one and the match has to be held
     * open by a timer. At $3,000 a full takeover costs more than anyone starts
     * with, and the floor stops binding once a company is worth about $15,000,
     * so the endgame opens when the economy has actually produced something
     * rather than when the clock says so. A company that grows faster reaches
     * that point sooner, which is the intended pressure.
     *
     * It also still does its original job of stopping a bankrupt company from
     * being bought for nothing.
     */
    minSharePrice: 4_500,
    /**
     * TUNED, not in SPEC. Each further share in the same target costs
     * premium^(shares already held).
     *
     * At 1.65 a full takeover costs (1 + 1.65 + 2.72) = 5.37 base shares. Held
     * against the floor above, that is more than a company starts with, so the
     * ramp and the floor together do the job the opening timer used to do.
     *
     * Raising it further makes takeovers rarer rather than later: at 1.8 only
     * 35% of evenly matched games ended in one, against 60% here, and the
     * archetype win spread widened by 18 points.
     */
    hostilePremium: 1.65,
    selfPremium: 1.3,
    /**
     * TUNED, not in SPEC. SPEC §15 anticipates that self-buying can create a
     * hard lockout and defers a "premium final-buyout rule". This is it: once
     * the public float is empty, a share can be prised out of a holder at this
     * multiple, paid to that holder. Defence stays strong; immunity is
     * impossible.
     */
    forcedBuyoutPremium: 1.25,
    /**
     * TUNED, not in SPEC. Minimum gap between two share purchases by the same
     * company. Without it a takeover resolves inside a single second and the
     * defender never gets a turn, which would make Milestone E's "self-shares
     * can defend against aggression" untestable.
     */
    purchaseCooldownSeconds: 25,
    /**
     * Opening lock on hostile purchases. Retired, and kept only as a knob.
     *
     * This used to be 480 and it set match length almost one-for-one: batch
     * runs moved the median from 5.8 to 8.1 to 10.1 minutes as it went 180 to
     * 300 to 480. The endgame was on a clock rather than earned. The share
     * price floor plus the premium ramp now gate it economically instead, and
     * the final whistle ends matches nobody can win outright. Leave at 0.
     */
    hostileUnlockSeconds: 0,
  },

  ai: {
    /** SPEC §12 */
    decisionIntervalSeconds: 1.0,
    replacementImprovementThreshold: 0.25,
    /** 0 = pure economy, 1 = buys shares as early and often as it can afford. */
    aggression: 0.65,
    /** Cash the bot keeps back rather than committing to buildings. */
    cashReserve: 600,
    /** Bot sells inventory above this many seconds of its own throughput. */
    excessStockSeconds: 12,
    /** Bot batch trade size. */
    tradeSize: 10,
    /** Penalty per unit of input the candidate must buy on the open market. */
    riskPenaltyPerInput: 1.2,
    /**
     * How far ahead the bot prices its own supply. Longer horizons make it more
     * wary of saturating a commodity it already produces.
     */
    supplyHorizonSeconds: 30,
    /** Build cost is charged against a candidate's score over this many seconds. */
    capitalAmortizeSeconds: 120,
    /** A slot must be this old before the bot will consider tearing it out. */
    minBuildingAgeSeconds: 35,
    /** Absolute $/s gain a replacement must clear, on top of the relative threshold. */
    minReplacementGain: 4.5,
    /** Cash-to-share-price ratio the bot wants before spending on an attack. */
    shareHeadroom: 1.2,
    /** The bot starts holding metal back for an upgrade once cash covers this multiple of its cash cost. */
    hqSaveCashRatio: 1.4,
    /** Largest metal shortfall the bot will cover by buying rather than smelting. */
    maxMetalTopUp: 40,
  },

  log: {
    /** Entries retained per company for the UI. */
    maxEntries: 40,
  },
} as const;

/**
 * The neutral strategy. Numerically identical to the ai block above, so a
 * company left on this plays exactly as the bot always has.
 */
export function baselineStrategy(): BotStrategy {
  return {
    name: 'balanced',
    bias: {},
    riskPenaltyPerInput: GAME_CONFIG.ai.riskPenaltyPerInput,
    capitalAmortizeSeconds: GAME_CONFIG.ai.capitalAmortizeSeconds,
    cashReserve: GAME_CONFIG.ai.cashReserve,
    aggression: GAME_CONFIG.ai.aggression,
    hqSaveCashRatio: GAME_CONFIG.ai.hqSaveCashRatio,
    excessStockSeconds: GAME_CONFIG.ai.excessStockSeconds,
  };
}

/**
 * Recognisably different ways to play, expressed only as weights on the one bot.
 * No archetype gets rules the others do not have, so a win rate difference is a
 * statement about the game rather than about who got the better code.
 */
export const ARCHETYPES: Record<string, Partial<BotStrategy>> = {
  /** Digs and sells. Avoids anything with a supply chain. */
  extractor: {
    name: 'extractor',
    bias: { oreMine: 1.25, waterPump: 1.25, powerPlant: 1.2, metalWorks: 0.7, farm: 0.7 },
    riskPenaltyPerInput: 3.0,
  },
  /** Lives off the processing margin and accepts buying its inputs. */
  processor: {
    name: 'processor',
    bias: { metalWorks: 1.35, farm: 1.3, oreMine: 0.9, waterPump: 0.9 },
    riskPenaltyPerInput: 0.2,
  },
  /** Builds little, holds stock, sells into strength. */
  trader: {
    name: 'trader',
    cashReserve: 3_000,
    excessStockSeconds: 45,
    capitalAmortizeSeconds: 70,
  },
  /** Buys capacity as early as it can and worries about filling it later. */
  expander: {
    name: 'expander',
    hqSaveCashRatio: 1.0,
    capitalAmortizeSeconds: 220,
    cashReserve: 250,
  },
  /** Keeps its powder dry for the share market. */
  raider: {
    name: 'raider',
    aggression: 1.0,
    cashReserve: 2_500,
    capitalAmortizeSeconds: 80,
  },
};

export function makeStrategy(name: keyof typeof ARCHETYPES | 'balanced'): BotStrategy {
  const base = baselineStrategy();
  if (name === 'balanced') return base;
  return { ...base, ...ARCHETYPES[name] };
}

export type GameConfig = typeof GAME_CONFIG;

export const BUILDING_LIST = Object.keys(GAME_CONFIG.buildings) as BuildingType[];

export function commodityLabel(c: Commodity): string {
  return c.charAt(0).toUpperCase() + c.slice(1);
}
