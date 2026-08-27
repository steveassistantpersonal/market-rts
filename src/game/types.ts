/**
 * Shared type vocabulary for the simulation.
 * Nothing in src/game may import a DOM API (BUILD_SPEC §18).
 */

export const COMMODITIES = ['ore', 'water', 'power', 'metal', 'food'] as const;
export type Commodity = (typeof COMMODITIES)[number];

/** Commodities that come out of the ground and therefore need a site. */
export const EXTRACTABLE = ['ore', 'water', 'power'] as const;
export type Extractable = (typeof EXTRACTABLE)[number];

export const BUILDING_TYPES = [
  'oreMine',
  'waterPump',
  'powerPlant',
  'metalWorks',
  'farm',
] as const;
export type BuildingType = (typeof BUILDING_TYPES)[number];

export type Bag = Partial<Record<Commodity, number>>;
export type Ledger = Record<Commodity, number>;

export interface BuildingDef {
  label: string;
  buildCost: number;
  inputs: Bag;
  outputs: Bag;
}

export interface Building {
  id: number;
  type: BuildingType;
  /** Simulated time at which this building was placed; used for switching cost display. */
  builtAt: number;
  /** True when the last tick could not source or afford its inputs. */
  starved: boolean;
  /** Extraction site this building works, for extractors. Null for processors. */
  siteId: number | null;
}

/**
 * One place a raw commodity can be taken out of the ground.
 *
 * `yield` scales the extractor's output rate; `reserve` is how many units are
 * left in it. The two are drawn independently, so a site can be rich and
 * shallow, poor and deep, or either extreme of both — which is the decision the
 * field is there to create.
 */
export interface Site {
  id: number;
  commodity: Extractable;
  yield: number;
  reserve: number;
  initialReserve: number;
  claimedBy: string | null;
}

export type Slot = Building | null;

export interface CommodityTelemetry {
  /** Rolling price samples, newest last. */
  history: number[];
  /** Units bought from the market this tick (players + bots + external demand). */
  buyVolume: number;
  sellVolume: number;
  /** Units created by buildings this tick. */
  production: number;
  /** Units destroyed by recipes and passive consumption this tick. */
  consumption: number;
  /** Smoothed per-second rates, for display. */
  productionRate: number;
  consumptionRate: number;
  buyRate: number;
  sellRate: number;
  minPrice: number;
  maxPrice: number;
}

export interface MarketState {
  price: Ledger;
  startPrice: Ledger;
  telemetry: Record<Commodity, CommodityTelemetry>;
}

/**
 * Per-company strategy weights for the bot.
 *
 * Two bots on identical weights converge on identical play, which hides whether
 * any line is dominant and stops a valuation lead from ever forming. These are
 * the dials that let one company play a recognisably different game from
 * another, so a round-robin can measure what beats what.
 */
export interface BotStrategy {
  name: string;
  /** Multiplier on a candidate building's score, by type. 1 is neutral. */
  bias: Partial<Record<BuildingType, number>>;
  /** Penalty per unit of input the candidate must buy on the open market. */
  riskPenaltyPerInput: number;
  /** Build cost is charged against a candidate over this many seconds. */
  capitalAmortizeSeconds: number;
  /** Cash held back rather than committed to buildings. */
  cashReserve: number;
  /** 0 pure economy, 1 buys shares whenever it can. */
  aggression: number;
  /** Multiple of an upgrade's cash cost the bot wants before saving metal for it. */
  hqSaveCashRatio: number;
  /** Seconds of its own consumption the bot keeps before selling the surplus. */
  excessStockSeconds: number;
}

/**
 * A standing instruction to keep `keep` units of a commodity and sell anything
 * above that as it arrives (BUILD_SPEC §9, "optional automation").
 */
export interface StandingOrder {
  enabled: boolean;
  keep: number;
}

export interface ActionLogEntry {
  time: number;
  text: string;
}

export interface Company {
  id: string;
  name: string;
  isBot: boolean;
  cash: number;
  inventory: Ledger;
  hqLevel: number;
  /** Cash sunk into HQ upgrades, carried as an asset so upgrading is value-neutral. */
  hqBookValue: number;
  slots: Slot[];
  /** Cumulative count of demolish-or-replace events; a proxy for strategic pivots. */
  pivots: number;
  /** Cumulative cash spent on shares. */
  shareSpend: number;
  /**
   * Cash held as treasury stock: shares the company has bought back in itself.
   * Carried as an asset so that a buyback converts liquidity into defence
   * without lowering the valuation the share price is derived from.
   */
  treasury: number;
  log: ActionLogEntry[];
  /** Commodities the company failed to source this tick (passive consumption). */
  shortages: Commodity[];
  /** Per-commodity automation. Disabled by default, so a company that never
   *  touches it behaves exactly as it did before standing orders existed. */
  standingOrders: Record<Commodity, StandingOrder>;
  /** Cumulative cash raised by standing orders, per commodity. Display only. */
  autoSold: Ledger;
  /** Bot-only scheduling state. */
  nextDecisionAt: number;
  /** Bot-only strategy weights. */
  strategy: BotStrategy;
  /** Simulated time of this company's last share purchase; -Infinity if none. */
  lastShareBuyAt: number;
  /** Set when this company has been taken over. */
  takenOverBy: string | null;
}

/** shareLedger[targetCompanyId][holderId] — 'public' is the unowned float. */
export type ShareLedger = Record<string, Record<string, number>>;

export interface MatchResult {
  winnerId: string | null;
  loserId: string | null;
  reason: 'takeover' | 'timeLimit';
  time: number;
}

export interface Tunables {
  tradeImpact: number;
  npcDemandMultiplier: number;
  startingPriceSigma: number;
  botDecisionInterval: number;
  botAggression: number;
}

export interface GameState {
  seed: string;
  /** Mutable RNG cursor. Serializable so a state snapshot fully determines the future. */
  rngState: number;
  time: number;
  tick: number;
  market: MarketState;
  /** The extraction field. Sites are claimed, worked and exhausted; never restored. */
  sites: Site[];
  companies: Company[];
  shares: ShareLedger;
  tunables: Tunables;
  over: boolean;
  result: MatchResult | null;
  /** Match-level telemetry. */
  events: ActionLogEntry[];
}

export const PLAYER_ID = 'player';
export const BOT_ID = 'rival';
export const PUBLIC_HOLDER = 'public';
