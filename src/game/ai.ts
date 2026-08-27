import { GAME_CONFIG, BUILDING_LIST } from './config';
import { nextFloat } from './rng';
import { consumptionRates, productionRates } from './production';
import { externalDemandRate, quoteBuy } from './market';
import { claimCostFor, getSite, isExhausted, lifeSeconds, needsSite, openSites } from './field';
import { extractedBy } from './field';
import {
  build,
  canUpgradeHq,
  demolish,
  companyBuy,
  companySell,
  freeSlotIndex,
  getCompany,
  hqUpgradeCost,
  logAction,
  replace,
  upgradeHq,
} from './company';
import { buyShare, publicFloat, quoteShare, sharesHeld } from './stocks';
import type { BuildingType, Commodity, Company, GameState, Site } from './types';
import { COMMODITIES } from './types';

/**
 * Bot V1 (BUILD_SPEC §12). Deliberately shallow: no search, no learning, one
 * pass of arithmetic per decision. If the game is only interesting because the
 * bot is clever, the underlying system is not strong enough (AGENT_BRIEF).
 */

/**
 * Average price a commodity would fetch over the planning horizon, given how
 * much of it this company would be pushing onto the shared market.
 *
 * With continuous net supply r, price follows p0*exp(-k*r*t), so the mean over
 * a horizon H is p0 * (1 - exp(-k*r*H)) / (k*r*H). Negative net supply (the
 * company is a net buyer, or external demand outruns it) gives a factor above 1.
 *
 * This is the whole reason the bot does not stack three identical buildings:
 * the fourth unit of its own output is worth visibly less than the first.
 */
function horizonPrice(
  state: GameState,
  company: Company,
  commodity: Commodity,
  extraRate: number,
): number {
  const k = state.tunables.tradeImpact;
  const H = GAME_CONFIG.ai.supplyHorizonSeconds;
  const own = productionRates(company, state)[commodity] ?? 0;
  const used = consumptionRates(company)[commodity] ?? 0;
  const external = externalDemandRate(state, commodity);

  const net = own + extraRate - used - external;
  const p0 = state.market.price[commodity];

  let x = k * net * H;
  x = Math.max(-1.2, Math.min(1.2, x));
  if (Math.abs(x) < 1e-6) return p0;
  return (p0 * (1 - Math.exp(-x))) / x;
}

/** Capital cost of a slot, spread over the horizon the bot plans against. */
function amortizedCapital(company: Company, cost: number): number {
  return cost / company.strategy.capitalAmortizeSeconds;
}

/**
 * SPEC §12: score = expectedProfitPerSecond - switchingPenalty - riskPenalty.
 *
 * `existing` is set when scoring a building the company already owns, whose
 * output is therefore already counted in its production rates.
 */
function scoreCandidate(
  state: GameState,
  company: Company,
  type: BuildingType,
  opts: { existing?: boolean; replacing?: BuildingType; site?: Site | null } = {},
): number {
  const def = GAME_CONFIG.buildings[type];
  const strategy = company.strategy;
  const site = opts.site ?? null;
  const yieldRate = site ? site.yield : 1;
  let score = 0;

  for (const [c, rate] of Object.entries(def.outputs) as [Commodity, number][]) {
    const effective = rate * yieldRate;
    score += effective * horizonPrice(state, company, c, opts.existing ? 0 : effective);
  }
  for (const [c, rate] of Object.entries(def.inputs) as [Commodity, number][]) {
    score -= rate * state.market.price[c];
  }

  // Risk: inputs this company cannot cover itself have to be bought at whatever
  // the shared market decides, which is the usual way a plan comes apart.
  const own = productionRates(company, state);
  let exposedInput = 0;
  for (const [c, rate] of Object.entries(def.inputs) as [Commodity, number][]) {
    exposedInput += Math.max(0, rate - (own[c] ?? 0));
  }
  score -= exposedInput * strategy.riskPenaltyPerInput;

  if (!opts.existing) {
    // A deposit is bought outright and cannot be resold, so its claim is
    // capital like any other. A shallow site amortises over its own life rather
    // than the planning horizon, which is what stops the bot paying prize money
    // for two minutes of output.
    let capital = def.buildCost;
    if (site) capital += claimCostFor(state, site, company.id);
    const window = site
      ? Math.min(company.strategy.capitalAmortizeSeconds, Math.max(30, lifeSeconds(site)))
      : company.strategy.capitalAmortizeSeconds;
    score -= capital / window;
    if (opts.replacing) {
      // Tearing out a slot only returns the demolish refund; the rest is burned.
      const sunk =
        GAME_CONFIG.buildings[opts.replacing].buildCost *
        (1 - GAME_CONFIG.company.demolishRefund);
      score -= amortizedCapital(company, sunk);
    }
  }

  // Taste, applied last so it tilts a close call without overriding a clear
  // loss. A biased bot still refuses a building that is plainly unprofitable.
  const bias = strategy.bias[type];
  if (bias !== undefined && score > 0) score *= bias;

  return score;
}

function affordableCash(company: Company): number {
  return company.cash - company.strategy.cashReserve;
}

/**
 * Metal the bot is deliberately holding back for its next HQ upgrade. Without
 * this it sells every ingot the moment it is made and can never afford the
 * upgrade, which quietly removes Milestone D from the game.
 */
function metalReserve(company: Company): number {
  const cost = hqUpgradeCost(company);
  if (!cost) return 0;
  if (company.cash < cost.cash * company.strategy.hqSaveCashRatio) return 0;
  return cost.metal;
}

/** SPEC §12 step 5. Sells roughly what it makes, rather than dumping in blocks. */
function sellExcess(state: GameState, company: Company): void {
  const cons = consumptionRates(company);
  const keep = company.strategy.excessStockSeconds;
  const batch = GAME_CONFIG.ai.tradeSize;
  const holdMetal = metalReserve(company);

  for (const c of COMMODITIES) {
    const reserve = (cons[c] ?? 0) * keep + (c === 'metal' ? holdMetal : 0);
    const excess = company.inventory[c] - reserve;
    if (excess <= 0.5) continue;
    const result = companySell(state, company, c, Math.min(excess, batch));
    if (result.ok && result.quantity >= 5) {
      logAction(state, company, `Sold ${result.quantity.toFixed(0)} ${c}`);
    }
  }
}

/**
 * Best score available for a building type right now, together with the site
 * that produces it. For a processor there is no site and the pairing is trivial;
 * for an extractor every open deposit is a different proposition and the bot has
 * to shop.
 */
function bestPairing(
  state: GameState,
  company: Company,
  type: BuildingType,
  opts: { replacing?: BuildingType; budget?: number } = {},
): { score: number; site: Site | null } | null {
  const def = GAME_CONFIG.buildings[type];
  const budget = opts.budget ?? Infinity;

  if (!needsSite(type)) {
    if (def.buildCost > budget) return null;
    return { score: scoreCandidate(state, company, type, { replacing: opts.replacing }), site: null };
  }

  const commodity = extractedBy(type)!;
  let best: { score: number; site: Site | null } | null = null;
  for (const site of openSites(state, commodity)) {
    if (def.buildCost + claimCostFor(state, site, company.id) > budget) continue;
    const score = scoreCandidate(state, company, type, { replacing: opts.replacing, site });
    if (!best || score > best.score) best = { score, site };
  }
  return best;
}

function bestCandidate(
  state: GameState,
  company: Company,
  replacing?: BuildingType,
): { type: BuildingType; score: number; site: Site | null } {
  let best: { type: BuildingType; score: number; site: Site | null } | null = null;
  for (const type of BUILDING_LIST) {
    const pairing = bestPairing(state, company, type, { replacing });
    if (!pairing) continue;
    if (!best || pairing.score > best.score) best = { type, score: pairing.score, site: pairing.site };
  }
  return best ?? { type: BUILDING_LIST[0], score: -Infinity, site: null };
}

function manageSlots(state: GameState, company: Company): void {
  // 0. A worked-out deposit is dead weight. Clear it before anything else and
  //    without waiting on the churn gate, which exists to stop thrashing rather
  //    than to protect a building that cannot produce.
  for (let i = 0; i < company.slots.length; i++) {
    const slot = company.slots[i];
    if (!slot || slot.siteId === null) continue;
    const site = getSite(state, slot.siteId);
    if (site && isExhausted(site)) {
      const candidate = bestCandidate(state, company, slot.type);
      if (candidate.score > 0) replace(state, company, i, candidate.type, candidate.site?.id ?? null);
      else demolish(state, company, i);
    }
  }

  // 1. Fill empty slots, re-scoring after each placement so the bot sees both
  //    its own supply pushing the price down and the field thinning out before
  //    it commits the next slot.
  let free = freeSlotIndex(company);
  while (free >= 0) {
    let picked: { type: BuildingType; site: Site | null } | null = null;
    let pickedScore = 0;
    for (const type of BUILDING_LIST) {
      const pairing = bestPairing(state, company, type, { budget: affordableCash(company) });
      if (!pairing || pairing.score <= pickedScore) continue;
      pickedScore = pairing.score;
      picked = { type, site: pairing.site };
    }
    if (!picked || !build(state, company, picked.type, free, picked.site?.id ?? null)) break;
    free = freeSlotIndex(company);
  }

  // 2. Replace the worst standing building, but only for a real improvement.
  const standing = company.slots
    .map((slot, index) => ({ slot, index }))
    .filter((s) => s.slot !== null);
  if (standing.length === 0) return;

  let worst = standing[0];
  let worstScore = Infinity;
  for (const entry of standing) {
    const s = scoreCandidate(state, company, entry.slot!.type, {
      existing: true,
      site: getSite(state, entry.slot!.siteId),
    });
    if (s < worstScore) {
      worstScore = s;
      worst = entry;
    }
  }

  // Do not churn a slot that has barely had time to earn anything back.
  if (state.time - worst.slot!.builtAt < GAME_CONFIG.ai.minBuildingAgeSeconds) return;

  const candidate = bestCandidate(state, company, worst.slot!.type);
  if (candidate.type === worst.slot!.type) return;

  const gain = candidate.score - worstScore;
  const relative = gain / Math.max(1, Math.abs(worstScore));
  if (
    gain >= GAME_CONFIG.ai.minReplacementGain &&
    relative > GAME_CONFIG.ai.replacementImprovementThreshold
  ) {
    replace(state, company, worst.index, candidate.type, candidate.site?.id ?? null);
  }
}

function manageHq(state: GameState, company: Company): void {
  const cost = hqUpgradeCost(company);
  if (!cost) return;
  // Only buy capacity when every current slot is working and cash survives it.
  if (freeSlotIndex(company) >= 0) return;
  if (company.cash - cost.cash < company.strategy.cashReserve * 2) return;

  // Top up the metal from the market if the bot cannot smelt enough itself.
  // Buying it is meant to be an option, not a trap, so it only does so when the
  // shortfall is small enough that slippage will not eat the upgrade.
  if (company.inventory.metal < cost.metal) {
    const missing = cost.metal - company.inventory.metal;
    if (missing > GAME_CONFIG.ai.maxMetalTopUp) return;
    const quoted = quoteBuy(state, 'metal', missing);
    if (quoted > company.cash - cost.cash - company.strategy.cashReserve * 2) return;
    companyBuy(state, company, 'metal', missing);
    logAction(state, company, `Bought ${missing.toFixed(0)} metal for the HQ upgrade`);
  }

  if (!canUpgradeHq(company)) return;
  upgradeHq(state, company);
}

function manageShares(state: GameState, company: Company): void {
  // The session slider scales every bot; an archetype shifts one of them
  // relative to the others.
  const aggression = Math.min(
    1,
    state.tunables.botAggression * (company.strategy.aggression / GAME_CONFIG.ai.aggression),
  );
  const rivals = state.companies.filter((c) => c.id !== company.id && !c.takenOverBy);

  // Defence first: if someone is closing in, take a share off the float.
  for (const rival of rivals) {
    const threat = sharesHeld(state, rival.id, company.id);
    if (threat >= 1 && publicFloat(state, company.id) > 0) {
      const quote = quoteShare(state, company.id, company.id);
      const urgency = threat / GAME_CONFIG.stocks.takeoverShares;
      if (quote.available && company.cash > quote.price * 1.5 && nextFloat(state) < urgency) {
        buyShare(state, company.id, company.id);
        return;
      }
    }
  }

  if (aggression <= 0) return;

  for (const rival of rivals) {
    const quote = quoteShare(state, company.id, rival.id);
    if (!quote.available) continue;
    // Only attack out of genuine surplus, scaled by aggression, so the slider
    // changes behaviour rather than just timing. A position already opened is
    // worth finishing, so the bar drops once the bot holds a share.
    let required = 1 + GAME_CONFIG.ai.shareHeadroom * (1 - aggression);
    if (sharesHeld(state, company.id, rival.id) > 0) required *= 0.7;
    if (company.cash > quote.price * required && nextFloat(state) < aggression) {
      buyShare(state, company.id, rival.id);
      return;
    }
  }
}

/** Called once per tick; the bot only acts on its own decision cadence. */
export function runBot(state: GameState, companyId: string): void {
  const company = getCompany(state, companyId);
  if (company.takenOverBy || state.over) return;
  if (state.time < company.nextDecisionAt) return;

  company.nextDecisionAt = state.time + state.tunables.botDecisionInterval;

  sellExcess(state, company);
  manageSlots(state, company);
  manageHq(state, company);
  manageShares(state, company);
}

/** Exposed for the debug panel: what the bot currently thinks each option is worth. */
export function botScoreboard(
  state: GameState,
  company: Company,
): { type: BuildingType; score: number; site: Site | null }[] {
  return BUILDING_LIST.map((type) => {
    const pairing = bestPairing(state, company, type);
    return { type, score: pairing?.score ?? Number.NEGATIVE_INFINITY, site: pairing?.site ?? null };
  }).sort((a, b) => b.score - a.score);
}
