import { GAME_CONFIG } from './config';
import { createMarket } from './market';
import { generateField } from './field';
import { createCompany, resetBuildingIds } from './company';
import { createShareLedger } from './stocks';
import { hashSeed } from './rng';
import type { GameState, Tunables } from './types';
import { BOT_ID, COMMODITIES, PLAYER_ID } from './types';

export function defaultTunables(): Tunables {
  return {
    tradeImpact: GAME_CONFIG.market.tradeImpact,
    npcDemandMultiplier: 1,
    startingPriceSigma: GAME_CONFIG.market.startingPriceSigma,
    botDecisionInterval: GAME_CONFIG.ai.decisionIntervalSeconds,
    botAggression: GAME_CONFIG.ai.aggression,
  };
}

/**
 * Builds a fresh match. Same seed + same tunables + same inputs must reproduce
 * the same match (BUILD_SPEC §19), so nothing here may read the clock or
 * Math.random.
 */
export function createGame(seed: string, tunables: Partial<Tunables> = {}): GameState {
  resetBuildingIds();

  const merged: Tunables = { ...defaultTunables(), ...tunables };
  const rngHolder = { rngState: hashSeed(seed) };
  const market = createMarket(rngHolder, merged.startingPriceSigma);
  const sites = generateField(rngHolder);

  const companies = [
    createCompany(PLAYER_ID, 'Your company', false),
    createCompany(BOT_ID, 'Rival', true),
  ];

  // Note: bots deliberately share one decision cadence. They are kept from
  // acting as a single mind by the per-tick order shuffle in simulation.ts,
  // which is fair in expectation, rather than by a fixed phase offset, which
  // permanently hands one of them the later and better-informed slot.

  return {
    seed,
    rngState: rngHolder.rngState,
    time: 0,
    tick: 0,
    market,
    sites,
    companies,
    shares: createShareLedger(companies),
    tunables: merged,
    over: false,
    result: null,
    events: [],
  };
}

/**
 * Compact fingerprint of everything the simulation owns. Used by the acceptance
 * tests to compare two runs; float formatting is fixed so 1x and 20x runs
 * compare exactly.
 */
export function fingerprint(state: GameState): string {
  const parts: string[] = [
    state.seed,
    state.tick.toFixed(0),
    state.time.toFixed(4),
    state.rngState.toFixed(0),
  ];

  for (const c of [...COMMODITIES].sort()) {
    parts.push(`p:${c}=${state.market.price[c].toFixed(6)}`);
  }

  for (const company of state.companies) {
    parts.push(`${company.id}:cash=${company.cash.toFixed(6)}`);
    parts.push(`${company.id}:hq=${company.hqLevel}`);
    parts.push(`${company.id}:pivots=${company.pivots}`);
    for (const c of [...COMMODITIES].sort()) {
      parts.push(`${company.id}:${c}=${company.inventory[c].toFixed(6)}`);
    }
    parts.push(
      `${company.id}:slots=${company.slots
        .map((s) => (s ? `${s.type}@${s.siteId ?? '-'}` : '-'))
        .join(',')}`,
    );
    for (const c of [...COMMODITIES].sort()) {
      const order = company.standingOrders[c];
      parts.push(`${company.id}:order:${c}=${order.enabled ? order.keep.toFixed(2) : 'off'}`);
    }
  }

  for (const [target, book] of Object.entries(state.shares).sort()) {
    for (const [holder, count] of Object.entries(book).sort()) {
      parts.push(`s:${target}/${holder}=${count}`);
    }
  }

  for (const site of state.sites) {
    parts.push(`f:${site.id}=${site.reserve.toFixed(4)}/${site.claimedBy ?? '-'}`);
  }

  parts.push(`over=${state.over}`, `winner=${state.result?.winnerId ?? '-'}`);
  return parts.join('|');
}
