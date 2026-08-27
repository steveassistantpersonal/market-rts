import { GAME_CONFIG, baselineStrategy } from './config';
import { emptyLedger, marketBuy, marketSell, quoteBuy } from './market';
import { emptyStandingOrders } from './orders';
import { claimCost, claimCostFor, extractedBy, getSite, needsSite, openSites, releaseSite } from './field';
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

/**
 * What this company's deposits are still worth.
 *
 * A claim is bought outright, so leaving it out of valuation would repeat the
 * bookValueFraction mistake: the company that secures good ground would become
 * cheaper to buy than the company that sat on its cash. It is written down as
 * the deposit drains, because a half-worked site genuinely is worth less than a
 * full one.
 */
export function siteBookValue(state: GameState, company: Company): number {
  let total = 0;
  for (const site of state.sites) {
    if (site.claimedBy !== company.id) continue;
    const left = site.initialReserve > 0 ? site.reserve / site.initialReserve : 0;
    total += claimCost(site) * Math.pow(left, GAME_CONFIG.field.claimBookDepreciation);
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
    siteBookValue(state, company) +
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

/**
 * Total cost of putting a building down: its own cost, plus the claim on a site
 * when it is an extractor. `siteId` picks a specific site; otherwise the
 * cheapest open one of the right kind is assumed.
 */
export function placementCost(
  state: GameState,
  type: BuildingType,
  siteId?: number | null,
  companyId?: string,
): number | null {
  const base = GAME_CONFIG.buildings[type].buildCost;
  if (!needsSite(type)) return base;

  const site = siteId != null ? getSite(state, siteId) : bestOpenSite(state, type);
  if (!site || site.claimedBy !== null) return null;
  return base + (companyId ? claimCostFor(state, site, companyId) : claimCost(site));
}

/** Open site of the right kind with the most output left in it. */
export function bestOpenSite(state: GameState, type: BuildingType) {
  const commodity = extractedBy(type);
  if (!commodity) return null;
  const open = openSites(state, commodity);
  if (open.length === 0) return null;
  return open.reduce((a, b) => (b.reserve * b.yield > a.reserve * a.yield ? b : a));
}

export function canBuild(state: GameState, company: Company, type: BuildingType): boolean {
  if (freeSlotIndex(company) < 0) return false;
  const cost = placementCost(state, type);
  return cost !== null && company.cash >= cost;
}

export function build(
  state: GameState,
  company: Company,
  type: BuildingType,
  slotIndex?: number,
  siteId?: number | null,
): boolean {
  const index = slotIndex ?? freeSlotIndex(company);
  if (index < 0 || index >= company.slots.length || company.slots[index] !== null) return false;

  const def = GAME_CONFIG.buildings[type];
  let claimedSiteId: number | null = null;

  if (needsSite(type)) {
    const site = siteId != null ? getSite(state, siteId) : bestOpenSite(state, type);
    if (!site || site.claimedBy !== null) return false;
    const claim = claimCostFor(state, site, company.id);
    const total = def.buildCost + claim;
    if (company.cash < total) return false;
    company.cash -= total;
    site.claimedBy = company.id;
    claimedSiteId = site.id;
    logAction(
      state,
      company,
      `Built ${def.label} on a ${site.yield.toFixed(2)}x ${site.commodity} site ` +
        `(${Math.round(site.reserve)} left, claim ${money(claim)})`,
    );
  } else {
    if (company.cash < def.buildCost) return false;
    company.cash -= def.buildCost;
    logAction(state, company, `Built ${def.label}`);
  }

  company.slots[index] = {
    id: buildingIdCounter++,
    type,
    builtAt: state.time,
    starved: false,
    siteId: claimedSiteId,
  };
  return true;
}

function money(n: number): string {
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

export function demolish(state: GameState, company: Company, slotIndex: number): boolean {
  const building = company.slots[slotIndex];
  if (!building) return false;
  const def = GAME_CONFIG.buildings[building.type];
  company.cash += def.buildCost * GAME_CONFIG.company.demolishRefund;
  // Whatever is left in the deposit stays in it and returns to the field, so a
  // partly drained site is something the rival can pick up.
  releaseSite(state, building.siteId);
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
  siteId?: number | null,
): boolean {
  const existing = company.slots[slotIndex];
  if (!existing) return build(state, company, type, slotIndex, siteId);

  const refund = GAME_CONFIG.buildings[existing.type].buildCost * GAME_CONFIG.company.demolishRefund;
  const fromLabel = GAME_CONFIG.buildings[existing.type].label;

  // The old site is handed back before the new one is costed, so a company can
  // move an extractor onto a better deposit and put its own back on the market.
  const previousSite = existing.siteId;
  releaseSite(state, previousSite);

  const cost = placementCost(state, type, siteId, company.id);
  if (cost === null || company.cash + refund < cost) {
    // Nothing available or nothing affordable: put the old claim back.
    if (previousSite !== null) claimSiteFor(state, previousSite, company.id);
    return false;
  }

  company.cash += refund;
  company.slots[slotIndex] = null;
  const ok = build(state, company, type, slotIndex, siteId);
  if (!ok) {
    company.cash -= refund;
    company.slots[slotIndex] = existing;
    if (previousSite !== null) claimSiteFor(state, previousSite, company.id);
    return false;
  }

  company.pivots += 1;
  logAction(state, company, `Replaced ${fromLabel} with ${GAME_CONFIG.buildings[type].label}`);
  return true;
}

function claimSiteFor(state: GameState, siteId: number, companyId: string): void {
  const site = getSite(state, siteId);
  if (site && site.claimedBy === null) site.claimedBy = companyId;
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
