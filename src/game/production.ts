import { GAME_CONFIG } from './config';
import { quoteBuy } from './market';
import { companyBuy } from './company';
import { getSite, isExhausted } from './field';
import type { BuildingType, Commodity, Company, GameState } from './types';

/**
 * Continuous recipe processing (BUILD_SPEC §3, §8, §10).
 *
 * Output goes to inventory, never straight to the market (SPEC §9), so holding
 * stock is a real position with real exposure.
 */

/**
 * SPEC §10: profit/s = output_rate * output_price - Σ(input_rate * input_price).
 * Informational only; realised profit still depends on actually selling.
 *
 * `yieldRate` scales the output for an extractor working a site; 1.0 is a site
 * of average richness, and the default keeps the placeless reading of the figure
 * for panels that compare recipes rather than buildings.
 */
export function buildingMargin(state: GameState, type: BuildingType, yieldRate = 1): number {
  const def = GAME_CONFIG.buildings[type];
  let margin = 0;
  for (const [c, rate] of Object.entries(def.outputs) as [Commodity, number][]) {
    margin += rate * yieldRate * state.market.price[c];
  }
  for (const [c, rate] of Object.entries(def.inputs) as [Commodity, number][]) {
    margin -= rate * state.market.price[c];
  }
  return margin;
}

/** True when a recipe currently costs more in inputs than its output fetches. */
export function isUnderwater(state: GameState, type: BuildingType): boolean {
  return buildingMargin(state, type) < 0;
}

function runBuilding(
  state: GameState,
  company: Company,
  slotIndex: number,
  dt: number,
): void {
  const building = company.slots[slotIndex];
  if (!building) return;
  const def = GAME_CONFIG.buildings[building.type];
  const inputs = Object.entries(def.inputs) as [Commodity, number][];

  // An extractor is only as good as the deposit under it, and stops dead when
  // that deposit runs out.
  const site = getSite(state, building.siteId);
  if (building.siteId !== null && (!site || isExhausted(site))) {
    building.starved = true;
    return;
  }
  const yieldRate = site ? site.yield : 1;

  // Work out what the recipe is short of this tick, and whether the shortfall
  // can be bought outright. All-or-nothing, so a stalled building does not
  // dribble cash into inputs it can never use.
  const shortfalls: [Commodity, number][] = [];
  let quotedCost = 0;
  for (const [c, rate] of inputs) {
    const need = rate * dt;
    const missing = need - company.inventory[c];
    if (missing > 1e-9) {
      shortfalls.push([c, missing]);
      quotedCost += quoteBuy(state, c, missing);
    }
  }

  if (quotedCost > company.cash) {
    building.starved = true;
    return;
  }

  for (const [c, missing] of shortfalls) {
    const result = companyBuy(state, company, c, missing);
    if (!result.ok || result.quantity < missing - 1e-6) {
      building.starved = true;
      return;
    }
  }

  building.starved = false;

  for (const [c, rate] of inputs) {
    const used = rate * dt;
    company.inventory[c] -= used;
    if (company.inventory[c] < 0) company.inventory[c] = 0;
    state.market.telemetry[c].consumption += used;
  }

  for (const [c, rate] of Object.entries(def.outputs) as [Commodity, number][]) {
    let made = rate * yieldRate * dt;
    if (site) {
      // Never take more than the deposit still holds.
      made = Math.min(made, site.reserve);
      site.reserve -= made;
    }
    company.inventory[c] += made;
    state.market.telemetry[c].production += made;
  }
}

/** SPEC §8: recurring company consumption, auto-bought from the market if short. */
function runPassiveConsumption(state: GameState, company: Company, dt: number): void {
  company.shortages = [];
  const table = Object.entries(GAME_CONFIG.company.passiveConsumptionPerSecond) as [
    Commodity,
    number,
  ][];

  for (const [c, rate] of table) {
    const need = rate * dt;
    if (company.inventory[c] < need) {
      const missing = need - company.inventory[c];
      companyBuy(state, company, c, missing);
    }
    const taken = Math.min(need, company.inventory[c]);
    company.inventory[c] -= taken;
    state.market.telemetry[c].consumption += taken;
    if (taken < need - 1e-6) company.shortages.push(c);
  }
}

export function runProduction(state: GameState, company: Company, dt: number): void {
  for (let i = 0; i < company.slots.length; i++) {
    runBuilding(state, company, i, dt);
  }
  runPassiveConsumption(state, company, dt);
}

/** Sum of per-second output across a company's slots, by commodity. */
export function productionRates(
  company: Company,
  state?: GameState,
): Partial<Record<Commodity, number>> {
  const out: Partial<Record<Commodity, number>> = {};
  for (const slot of company.slots) {
    if (!slot) continue;
    const site = state ? getSite(state, slot.siteId) : null;
    if (site && isExhausted(site)) continue;
    const yieldRate = site ? site.yield : 1;
    for (const [c, rate] of Object.entries(GAME_CONFIG.buildings[slot.type].outputs) as [
      Commodity,
      number,
    ][]) {
      out[c] = (out[c] ?? 0) + rate * yieldRate;
    }
  }
  return out;
}

/** Sum of per-second input draw across a company's slots, plus passive consumption. */
export function consumptionRates(company: Company): Partial<Record<Commodity, number>> {
  const out: Partial<Record<Commodity, number>> = {};
  for (const slot of company.slots) {
    if (!slot) continue;
    for (const [c, rate] of Object.entries(GAME_CONFIG.buildings[slot.type].inputs) as [
      Commodity,
      number,
    ][]) {
      out[c] = (out[c] ?? 0) + rate;
    }
  }
  for (const [c, rate] of Object.entries(GAME_CONFIG.company.passiveConsumptionPerSecond) as [
    Commodity,
    number,
  ][]) {
    out[c] = (out[c] ?? 0) + rate;
  }
  return out;
}

/** Net per-second surplus (positive) or deficit (negative) by commodity. */
export function netFlow(company: Company, state?: GameState): Partial<Record<Commodity, number>> {
  const prod = productionRates(company, state);
  const cons = consumptionRates(company);
  const keys = new Set([...Object.keys(prod), ...Object.keys(cons)]) as Set<Commodity>;
  const out: Partial<Record<Commodity, number>> = {};
  for (const c of keys) out[c] = (prod[c] ?? 0) - (cons[c] ?? 0);
  return out;
}
