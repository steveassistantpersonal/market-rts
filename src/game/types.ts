/**
 * Shared type vocabulary for the simulation.
 * Nothing in src/game may import a DOM API (BUILD_SPEC §18).
 */

export const COMMODITIES = ['ore', 'water', 'power', 'metal', 'food'] as const;
export type Commodity = (typeof COMMODITIES)[number];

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
  /** Bot-only scheduling state. */
  nextDecisionAt: number;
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
