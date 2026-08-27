import { GAME_CONFIG } from './config';
import { nextNormal } from './rng';
import type { BuildingType, Extractable, GameState, Site } from './types';
import { EXTRACTABLE } from './types';

/**
 * The extraction field.
 *
 * A site is a claim on a finite deposit. It has no position and nothing is
 * adjacent to anything, so this is not the spatial system BUILD_SPEC §4 defers;
 * the only spatial fact modelled is scarcity. There are a fixed number of ore
 * deposits in a match, some are better than others, and they run out.
 *
 * Three things follow, and each is something the design wanted and did not have:
 *
 *  - Autarky becomes impossible rather than merely unwise. A seed that deals no
 *    water sites makes Food unbuildable, which is SPEC's "missing inputs are
 *    usually expensive, not impossible" enforced by the field instead of by a
 *    margin calculation.
 *  - The seed gets a real job. Seeded variation used to be starting prices
 *    alone, which is why openings clustered; now what is even available differs
 *    match to match.
 *  - Depletion gives the match an arc. Rich sites drain first, so the marginal
 *    cost of extraction rises as the match runs and the price floor rises with
 *    it. Profitable strategies partly destroy their own advantage at the field
 *    layer, not only through price impact.
 */

let siteIdCounter = 1;

export function resetSiteIds(): void {
  siteIdCounter = 1;
}

/** Which commodity, if any, a building takes out of the ground. */
export function extractedBy(type: BuildingType): Extractable | null {
  const outputs = GAME_CONFIG.buildings[type].outputs as Record<string, number>;
  const inputs = Object.keys(GAME_CONFIG.buildings[type].inputs);
  if (inputs.length > 0) return null;
  for (const c of EXTRACTABLE) if (outputs[c]) return c;
  return null;
}

export function needsSite(type: BuildingType): boolean {
  return extractedBy(type) !== null;
}

function draw(rng: { rngState: number }, mean: number, sigma: number, lo: number, hi: number): number {
  const value = mean * Math.exp(nextNormal(rng) * sigma);
  return Math.min(hi, Math.max(lo, value));
}

export function generateField(rng: { rngState: number }): Site[] {
  resetSiteIds();
  const cfg = GAME_CONFIG.field;
  const sites: Site[] = [];

  for (const commodity of EXTRACTABLE) {
    const count = cfg.sitesPerCommodity[commodity] ?? 0;
    for (let i = 0; i < count; i++) {
      const yieldRate = draw(rng, cfg.yieldMean, cfg.yieldSigma, cfg.yieldMin, cfg.yieldMax);
      // Reserve is drawn independently of yield, so richness and depth are two
      // separate facts about a site rather than one.
      const reserve = draw(
        rng,
        cfg.reserveSecondsMean,
        cfg.reserveSigma,
        cfg.reserveSecondsMin,
        cfg.reserveSecondsMax,
      );
      sites.push({
        id: siteIdCounter++,
        commodity,
        yield: yieldRate,
        reserve,
        initialReserve: reserve,
        claimedBy: null,
      });
    }
  }

  return sites;
}

export function getSite(state: GameState, id: number | null): Site | null {
  if (id === null) return null;
  return state.sites.find((s) => s.id === id) ?? null;
}

export function isExhausted(site: Site): boolean {
  return site.reserve <= 1e-6;
}

/** Sites nobody holds that still have something in them. */
export function openSites(state: GameState, commodity?: Extractable): Site[] {
  return state.sites.filter(
    (s) => s.claimedBy === null && !isExhausted(s) && (!commodity || s.commodity === commodity),
  );
}

/**
 * What it costs to take a site.
 *
 * The yield exponent above 1 makes the best deposits cost disproportionately
 * more, so claiming the prize is a commitment rather than a formality.
 */
export function claimCost(site: Site, heldAlready = 0): number {
  const cfg = GAME_CONFIG.field;
  const depth = site.reserve / cfg.reserveSecondsMean;
  return (
    cfg.baseClaimCost *
    Math.pow(site.yield, cfg.claimYieldExponent) *
    Math.pow(Math.max(0.05, depth), cfg.claimReserveExponent) *
    Math.pow(cfg.claimEscalation, heldAlready)
  );
}

/** How many live deposits a company is already working. */
export function sitesHeld(state: GameState, companyId: string): number {
  return state.sites.filter((s) => s.claimedBy === companyId && !isExhausted(s)).length;
}

/** Claim cost for this company specifically, with its escalation applied. */
export function claimCostFor(state: GameState, site: Site, companyId: string): number {
  return claimCost(site, sitesHeld(state, companyId));
}

/** Seconds this site would last at its own yield, if worked continuously. */
export function lifeSeconds(site: Site): number {
  if (site.yield <= 0) return 0;
  return site.reserve / site.yield;
}

export function claimSite(state: GameState, siteId: number, companyId: string): boolean {
  const site = getSite(state, siteId);
  if (!site || site.claimedBy !== null || isExhausted(site)) return false;
  site.claimedBy = companyId;
  return true;
}

/**
 * Hand a site back. Whatever is left in it stays in it, so a partly drained
 * deposit returns to the field and the rival can take what remains.
 */
export function releaseSite(state: GameState, siteId: number | null): void {
  const site = getSite(state, siteId);
  if (site) site.claimedBy = null;
}

/** Summary used by the batch scripts and, later, the board. */
export function fieldSummary(state: GameState): {
  total: number;
  claimed: number;
  open: number;
  exhausted: number;
  remainingFraction: number;
} {
  let claimed = 0;
  let exhausted = 0;
  let reserve = 0;
  let initial = 0;
  for (const s of state.sites) {
    if (isExhausted(s)) exhausted++;
    else if (s.claimedBy) claimed++;
    reserve += s.reserve;
    initial += s.initialReserve;
  }
  return {
    total: state.sites.length,
    claimed,
    open: state.sites.filter((s) => s.claimedBy === null && !isExhausted(s)).length,
    exhausted,
    remainingFraction: initial > 0 ? reserve / initial : 1,
  };
}
