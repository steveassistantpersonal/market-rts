import { GAME_CONFIG } from './config';
import { companySell, logAction } from './company';
import { consumptionRates, productionRates } from './production';
import type { Commodity, Company, GameState, StandingOrder } from './types';
import { COMMODITIES } from './types';

/**
 * Standing sell orders (BUILD_SPEC §9, which lists "optional automation" as a
 * later addition to manual buy/sell).
 *
 * The reason this exists: production is continuous but a manual sale is a
 * click, so without automation a player with seven slots spends the match
 * clicking Sell instead of reading the market. The bot has always had the
 * equivalent in its own `sellExcess`; this gives the same tool to a human.
 *
 * What it deliberately does NOT do is remove the decision. You still choose the
 * keep threshold per commodity, which is the same choice as "hold this position
 * or realise it", and an order drains at a bounded rate so switching one on over
 * a large stockpile is a commitment rather than an instant exit.
 */

export function emptyStandingOrders(): Record<Commodity, StandingOrder> {
  const orders = {} as Record<Commodity, StandingOrder>;
  for (const c of COMMODITIES) orders[c] = { enabled: false, keep: 0 };
  return orders;
}

/**
 * Units per second a standing order may liquidate. Tracks the company's own
 * output so an order can always keep up with what its buildings make, with a
 * floor so a company that produces nothing can still unwind a position.
 */
export function standingSellRate(company: Company, commodity: Commodity): number {
  const own = productionRates(company)[commodity] ?? 0;
  return Math.max(
    GAME_CONFIG.trading.standingOrderMinRate,
    own * GAME_CONFIG.trading.standingOrderOvershoot,
  );
}

/** Seconds it would take to drain down to the keep threshold at the current rate. */
export function standingDrainSeconds(company: Company, commodity: Commodity): number {
  const order = company.standingOrders[commodity];
  const excess = company.inventory[commodity] - order.keep;
  if (excess <= 0) return 0;
  return excess / standingSellRate(company, commodity);
}

/**
 * A keep threshold that covers the company's own draw on the commodity.
 * Zero for anything it does not consume.
 */
export function suggestedKeep(company: Company, commodity: Commodity): number {
  const used = consumptionRates(company)[commodity] ?? 0;
  return used * GAME_CONFIG.trading.standingOrderKeepSeconds;
}

/** True when the order would sell stock the company is about to buy back. */
export function keepIsTooLow(company: Company, commodity: Commodity): boolean {
  const order = company.standingOrders[commodity];
  if (!order.enabled) return false;
  const used = consumptionRates(company)[commodity] ?? 0;
  if (used <= 0) return false;
  return order.keep < used * 5;
}

export function setStandingOrder(
  state: GameState,
  company: Company,
  commodity: Commodity,
  patch: Partial<StandingOrder>,
): void {
  const order = company.standingOrders[commodity];
  const wasEnabled = order.enabled;

  if (patch.keep !== undefined) order.keep = Math.max(0, patch.keep);
  if (patch.enabled !== undefined) order.enabled = patch.enabled;

  // Seed a sensible buffer rather than letting a fresh order dump the inputs
  // the company's own recipes are about to re-buy at a worse price.
  if (patch.enabled === true && patch.keep === undefined && order.keep === 0) {
    order.keep = Math.round(suggestedKeep(company, commodity));
  }

  if (patch.enabled !== undefined && patch.enabled !== wasEnabled) {
    logAction(
      state,
      company,
      order.enabled
        ? `Standing sell order on ${commodity}, keeping ${order.keep.toFixed(0)}`
        : `Cancelled standing sell order on ${commodity}`,
    );
  }
}

/** Runs every tick, for every company that has an order switched on. */
export function runStandingOrders(state: GameState, company: Company, dt: number): void {
  for (const c of COMMODITIES) {
    const order = company.standingOrders[c];
    if (!order.enabled) continue;

    const excess = company.inventory[c] - order.keep;
    if (excess <= 1e-6) continue;

    const quantity = Math.min(excess, standingSellRate(company, c) * dt);
    if (quantity <= 1e-9) continue;

    const result = companySell(state, company, c, quantity);
    // No log entry per tick; at ten ticks a second it would bury everything
    // else. The running total below is what the UI shows instead.
    if (result.ok) company.autoSold[c] += result.cash;
  }
}

/** True when any order is switched on. Used to skip work and to label the UI. */
export function hasStandingOrders(company: Company): boolean {
  return COMMODITIES.some((c) => company.standingOrders[c].enabled);
}
