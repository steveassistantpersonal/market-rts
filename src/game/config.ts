import type { BuildingDef, BuildingType, Commodity, Ledger } from './types';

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
    /** Safety net so headless batches terminate. Not a designed victory path. */
    maxMatchSeconds: 1500,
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
    /** Floor so a bankrupt company cannot be bought for nothing. */
    minSharePrice: 250,
    /**
     * TUNED, not in SPEC. Each further share in the same target costs
     * premium^(shares already held).
     *
     * At 2.0 a full hostile takeover costs (1 + 2 + 4) = 7 base shares, i.e.
     * about 1.4x the target's entire valuation in ready cash. That is the whole
     * point: early on both companies are all-cash and equal, so without a steep
     * ramp anyone can buy anyone out at minute one. The ramp means a takeover
     * has to be paid for out of a real economic lead.
     */
    hostilePremium: 1.5,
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
     * Opening lock on hostile purchases.
     *
     * Read the note in docs/FINDINGS.md before touching this. Batch runs show
     * match length tracks this number almost exactly, because a company's
     * cash-to-value ratio peaks at t=0 and only falls: the cheapest moment to
     * buy a rival is the first second of the match, and nothing in Milestones
     * A-E ever makes a company progressively more vulnerable again. Debt
     * (Milestone F) is the system the spec intends for that job. Until it
     * lands, this lock is what holds the match in the 8-15 minute band.
     */
    hostileUnlockSeconds: 480,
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

export type GameConfig = typeof GAME_CONFIG;

export const BUILDING_LIST = Object.keys(GAME_CONFIG.buildings) as BuildingType[];

export function commodityLabel(c: Commodity): string {
  return c.charAt(0).toUpperCase() + c.slice(1);
}
