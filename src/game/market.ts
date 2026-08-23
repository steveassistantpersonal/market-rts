import { GAME_CONFIG } from './config';
import { nextNormal } from './rng';
import type { GameState, Commodity, Ledger, MarketState, CommodityTelemetry } from './types';
import { COMMODITIES } from './types';

/**
 * One shared price per commodity (BUILD_SPEC §5). Every actor moves the same
 * numbers; this is the central system of the game.
 */

function clampPrice(p: number): number {
  const { minPrice, maxPrice } = GAME_CONFIG.market;
  return Math.min(maxPrice, Math.max(minPrice, p));
}

export function emptyLedger(): Ledger {
  return { ore: 0, water: 0, power: 0, metal: 0, food: 0 };
}

function emptyTelemetry(price: number): CommodityTelemetry {
  return {
    history: [price],
    buyVolume: 0,
    sellVolume: 0,
    production: 0,
    consumption: 0,
    productionRate: 0,
    consumptionRate: 0,
    buyRate: 0,
    sellRate: 0,
    minPrice: price,
    maxPrice: price,
  };
}

/** SPEC §11: startPrice = baseline * exp(N(0, sigma)), clamped. */
export function createMarket(rng: { rngState: number }, sigma: number): MarketState {
  const price = emptyLedger();
  const startPrice = emptyLedger();
  const telemetry = {} as Record<Commodity, CommodityTelemetry>;
  const { baselines, startingPriceClamp } = GAME_CONFIG.market;

  for (const c of COMMODITIES) {
    const raw = baselines[c] * Math.exp(nextNormal(rng) * sigma);
    const bounded = Math.min(
      baselines[c] * startingPriceClamp.high,
      Math.max(baselines[c] * startingPriceClamp.low, raw),
    );
    const p = clampPrice(bounded);
    price[c] = p;
    startPrice[c] = p;
    telemetry[c] = emptyTelemetry(p);
  }

  return { price, startPrice, telemetry };
}

/**
 * SPEC §6. A trade is walked in unit substeps so a large order does not clear at
 * the pre-trade price. Returns the total cash moved.
 *
 * Buying q units costs strictly more than q * P_old whenever k > 0 and q > 1.
 */
function walkTrade(
  state: GameState,
  commodity: Commodity,
  quantity: number,
  direction: 1 | -1,
): number {
  if (quantity <= 0) return 0;
  const k = state.tunables.tradeImpact * direction;
  const market = state.market;
  let remaining = quantity;
  let total = 0;

  while (remaining > 1e-9) {
    const step = Math.min(1, remaining);
    total += market.price[commodity] * step;
    market.price[commodity] = clampPrice(market.price[commodity] * Math.exp(k * step));
    remaining -= step;
  }

  return total;
}

/** Quotes a buy without touching the market. */
export function quoteBuy(state: GameState, commodity: Commodity, quantity: number): number {
  if (quantity <= 0) return 0;
  const k = state.tunables.tradeImpact;
  const { minPrice, maxPrice } = GAME_CONFIG.market;
  let price = state.market.price[commodity];
  let remaining = quantity;
  let total = 0;
  while (remaining > 1e-9) {
    const step = Math.min(1, remaining);
    total += price * step;
    price = Math.min(maxPrice, Math.max(minPrice, price * Math.exp(k * step)));
    remaining -= step;
  }
  return total;
}

/** Executes a purchase against the shared market. Cost accrues slippage. */
export function marketBuy(state: GameState, commodity: Commodity, quantity: number): number {
  const cost = walkTrade(state, commodity, quantity, 1);
  state.market.telemetry[commodity].buyVolume += quantity;
  return cost;
}

/** Executes a sale against the shared market. Revenue decays with slippage. */
export function marketSell(state: GameState, commodity: Commodity, quantity: number): number {
  const revenue = walkTrade(state, commodity, quantity, -1);
  state.market.telemetry[commodity].sellVolume += quantity;
  return revenue;
}

/**
 * Current external appetite for a commodity, in units per second.
 *
 * SPEC §7 specifies a constant rate. This adds one elastic term:
 *   demand = base * multiplier * (baseline / price)^elasticity
 * so cheap goods attract buyers and expensive ones lose them. Without it,
 * supply grows with every HQ upgrade while demand does not, and every match
 * deflates to the price floor. Elasticity 0 recovers the spec's behaviour.
 */
export function externalDemandRate(state: GameState, commodity: Commodity): number {
  const base = GAME_CONFIG.market.npcDemandPerSecond[commodity] * state.tunables.npcDemandMultiplier;
  const e: number = GAME_CONFIG.market.npcDemandElasticity;
  if (e === 0) return base;
  const ratio = GAME_CONFIG.market.baselines[commodity] / state.market.price[commodity];
  return base * Math.pow(ratio, e);
}

/**
 * SPEC §7. Continuous external demand, applied as a buy that consumes the goods
 * rather than storing them. Keeps the market from stagnating and gives every
 * commodity a non-zero floor of interest.
 */
export function applyExternalDemand(state: GameState, dt: number): void {
  if (state.tunables.npcDemandMultiplier <= 0) return;
  for (const c of COMMODITIES) {
    const q = externalDemandRate(state, c) * dt;
    if (q <= 0) continue;
    marketBuy(state, c, q);
    state.market.telemetry[c].consumption += q;
  }
}

/** Rolls per-tick counters into smoothed rates and records price history. */
export function recordMarketTelemetry(state: GameState, dt: number): void {
  const a = GAME_CONFIG.market.rateSmoothing;
  const cap = GAME_CONFIG.market.historyTicks;

  for (const c of COMMODITIES) {
    const t = state.market.telemetry[c];
    const price = state.market.price[c];

    t.history.push(price);
    if (t.history.length > cap) t.history.splice(0, t.history.length - cap);
    if (price < t.minPrice) t.minPrice = price;
    if (price > t.maxPrice) t.maxPrice = price;

    t.productionRate += a * (t.production / dt - t.productionRate);
    t.consumptionRate += a * (t.consumption / dt - t.consumptionRate);
    t.buyRate += a * (t.buyVolume / dt - t.buyRate);
    t.sellRate += a * (t.sellVolume / dt - t.sellRate);

    t.production = 0;
    t.consumption = 0;
    t.buyVolume = 0;
    t.sellVolume = 0;
  }
}

/** Percentage change over the last `seconds` of simulated time. */
export function priceTrend(state: GameState, commodity: Commodity, seconds = 20): number {
  const history = state.market.telemetry[commodity].history;
  const ticks = Math.round(seconds / GAME_CONFIG.simulation.tickSeconds);
  const idx = Math.max(0, history.length - 1 - ticks);
  const then = history[idx];
  const now = history[history.length - 1];
  if (!then) return 0;
  return (now - then) / then;
}
