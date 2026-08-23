import { GAME_CONFIG, baselineStrategy } from './config';
import { emptyLedger, marketBuy, marketSell, quoteBuy } from './market';
import { emptyStandingOrders } from './orders';
import type { BuildingType, Commodity, Company, GameState } from './types';
import { COMMODITIES } from './types';

let buildingIdCounter = 1;

export function resetBuildingIds(): void {
  buildingIdCounter = 1;
}

export function createCompany(id: string, name: string, isBot: boolean): Company {
  return {
    id,
    name,
    isBot,
    cash: GAME_CONFIG.company.startingCash,
    inventory: emptyLedger(),
    hqLevel: 1,
    hqBookValue: 0,
    slots: new Array(GAME_CONFIG.company.slotsByHqLevel[1]).fill(null),
    pivots: 0,
    shareSpend: 0,
    treasury: 0,
    log: [],
    shortages: [],
    standingOrders: emptyStandingOrders(),
    autoSold: emptyLedger(),
    nextDecisionAt: 0,
    strategy: baselineStrategy(),
    lastShareBuyAt: Number.NEGATIVE_INFINITY,
    takenOverBy: null,
  };
}

export function getCompany(state: GameState, id: string): Company {
  const c = state.companies.find((x) => x.id === id);
  if (!c) throw new Error(`unknown company ${id}`);
  return c;
}

export function logAction(state: GameState, company: Company, text: string): void {
  company.log.unshift({ time: state.time, text });
  if (company.log.length > GAME_CONFIG.log.maxEntries) company.log.length = GAME_CONFIG.log.maxEntries;
}

/* ------------------------------------------------------------------ trading */

export interface TradeResult {
  ok: boolean;
  quantity: number;
  cash: number;
  reason?: string;
}

/** Buys up to `quantity`, truncating to what the company can afford. */
export function companyBuy(
  state: GameState,
  company: Company,
  commodity: Commodity,
  quantity: number,
): TradeResult {
  if (quantity <= 0) return { ok: false, quantity: 0, cash: 0, reason: 'zero quantity' };

  let affordable = quantity;
  if (quoteBuy(state, commodity, quantity) > company.cash) {
    // Bisect on quantity rather than refusing outright, so partial fills work.
    let lo = 0;
    let hi = quantity;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (quoteBuy(state, commodity, mid) <= company.cash) lo = mid;
      else hi = mid;
    }
    affordable = lo;
  }

  if (affordable <= 1e-6) {
    return { ok: false, quantity: 0, cash: 0, reason: 'insufficient cash' };
  }

  const cost = marketBuy(state, commodity, affordable);
  company.cash -= cost;
  company.inventory[commodity] += affordable;
  return { ok: true, quantity: affordable, cash: -cost };
}

/** Sells up to `quantity`, truncating to inventory on hand. */
export function companySell(
  state: GameState,
  company: Company,
  commodity: Commodity,
  quantity: number,
): TradeResult {
  const available = Math.min(quantity, company.inventory[commodity]);
  if (available <= 1e-6) {
    return { ok: false, quantity: 0, cash: 0, reason: 'no inventory' };
  }
  const revenue = marketSell(state, commodity, available);
  company.cash += revenue;
  company.inventory[commodity] -= available;
  return { ok: true, quantity: available, cash: revenue };
}

/* --------------------------------------------------------------- valuation */

export function inventoryValue(state: GameState, company: Company): number {
  let total = 0;
  for (const c of COMMODITIES) total += company.inventory[c] * state.market.price[c];
  return total;
}

export function buildingBookValue(company: Company): number {
  let total = 0;
  for (const slot of company.slots) {
    if (!slot) continue;
    total += GAME_CONFIG.buildings[slot.type].buildCost * GAME_CONFIG.company.bookValueFraction;
  }
  return total;
}

/** SPEC §14: value = cash + inventory + book value - 1.5 * debt. Debt lands in Milestone F. */
export function companyValue(state: GameState, company: Company): number {
  const debt = 0;
  return (
    company.cash +
    inventoryValue(state, company) +
    buildingBookValue(company) +
    company.hqBookValue +
    company.treasury -
    GAME_CONFIG.stocks.debtValuationMultiplier * debt
  );
}

/* ------------------------------------------------------------------- slots */

export function slotCapacity(company: Company): number {
  return GAME_CONFIG.company.slotsByHqLevel[company.hqLevel] ?? company.slots.length;
}

export function freeSlotIndex(company: Company): number {
  return company.slots.findIndex((s) => s === null);
}

export function canBuild(company: Company, type: BuildingType): boolean {
  return freeSlotIndex(company) >= 0 && company.cash >= GAME_CONFIG.buildings[type].buildCost;
}

export function build(
  state: GameState,
  company: Company,
  type: BuildingType,
  slotIndex?: number,
): boolean {
  const index = slotIndex ?? freeSlotIndex(company);
  if (index < 0 || index >= company.slots.length || company.slots[index] !== null) return false;
  const def = GAME_CONFIG.buildings[type];
  if (company.cash < def.buildCost) return false;

  company.cash -= def.buildCost;
  company.slots[index] = { id: buildingIdCounter++, type, builtAt: state.time, starved: false };
  logAction(state, company, `Built ${def.label}`);
  return true;
}

export function demolish(state: GameState, company: Company, slotIndex: number): boolean {
  const building = company.slots[slotIndex];
  if (!building) return false;
  const def = GAME_CONFIG.buildings[building.type];
  company.cash += def.buildCost * GAME_CONFIG.company.demolishRefund;
  company.slots[slotIndex] = null;
  company.pivots += 1;
  logAction(state, company, `Demolished ${def.label}`);
  return true;
}

export function replace(
  state: GameState,
  company: Company,
  slotIndex: number,
  type: BuildingType,
): boolean {
  const existing = company.slots[slotIndex];
  if (!existing) return build(state, company, type, slotIndex);

  const refund = GAME_CONFIG.buildings[existing.type].buildCost * GAME_CONFIG.company.demolishRefund;
  const cost = GAME_CONFIG.buildings[type].buildCost;
  if (company.cash + refund < cost) return false;

  const fromLabel = GAME_CONFIG.buildings[existing.type].label;
  company.cash += refund - cost;
  company.slots[slotIndex] = { id: buildingIdCounter++, type, builtAt: state.time, starved: false };
  company.pivots += 1;
  logAction(state, company, `Replaced ${fromLabel} with ${GAME_CONFIG.buildings[type].label}`);
  return true;
}

/* -------------------------------------------------------------- HQ upgrades */

export function nextHqLevel(company: Company): number | null {
  const next = company.hqLevel + 1;
  return GAME_CONFIG.hq.upgrades[next] ? next : null;
}

export function hqUpgradeCost(company: Company): { cash: number; metal: number } | null {
  const next = nextHqLevel(company);
  return next ? GAME_CONFIG.hq.upgrades[next] : null;
}

export function canUpgradeHq(company: Company): boolean {
  const cost = hqUpgradeCost(company);
  if (!cost) return false;
  return company.cash >= cost.cash && company.inventory.metal >= cost.metal;
}

export function upgradeHq(state: GameState, company: Company): boolean {
  const next = nextHqLevel(company);
  const cost = hqUpgradeCost(company);
  if (!next || !cost || !canUpgradeHq(company)) return false;

  company.cash -= cost.cash;
  company.inventory.metal -= cost.metal;
  company.hqBookValue += cost.cash;
  company.hqLevel = next;

  const capacity = GAME_CONFIG.company.slotsByHqLevel[next];
  while (company.slots.length < capacity) company.slots.push(null);

  logAction(state, company, `Upgraded HQ to level ${next} (${capacity} slots)`);
  return true;
}
