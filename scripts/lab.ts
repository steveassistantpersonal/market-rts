/**
 * Balance probe. Runs bot-vs-bot matches headlessly across many seeds and prints
 * the aggregate shape of the economy.
 *
 * This is a tuning instrument, not a game feature. Milestone H turns the same
 * machinery into a proper simulation lab with JSON export.
 *
 *   npm run lab -- [seeds] [seconds]
 */
import { createGame } from '../src/game/state';
import { runSeconds, TICK } from '../src/game/simulation';
import { companyValue } from '../src/game/company';
import { COMMODITIES, type Commodity, type GameState } from '../src/game/types';
import { GAME_CONFIG } from '../src/game/config';
import { fieldSummary } from '../src/game/field';
import type { BuildingType } from '../src/game/types';

const seedCount = Number(process.argv[2] ?? 60);
const seconds = Number(process.argv[3] ?? 600);

interface Sample {
  seed: string;
  duration: number;
  winner: string | null;
  reason: string;
  pivots: number[];
  finalPrice: Record<Commodity, number>;
  minPrice: Record<Commodity, number>;
  maxPrice: Record<Commodity, number>;
  openings: string[];
  buildingMix: Record<string, number>;
  value: number[];
  field: ReturnType<typeof fieldSummary>;
  cash: number[];
  hq: number[];
  hostileShares: number[];
  selfShares: number[];
  floored: Commodity[];
  ceilinged: Commodity[];
}

function makeBotVsBot(seed: string): GameState {
  const state = createGame(seed);
  // Both sides on the same rules, so the numbers describe the system rather
  // than any particular human.
  for (const c of state.companies) c.isBot = true;
  return state;
}

const samples: Sample[] = [];

for (let i = 0; i < seedCount; i++) {
  const seed = `LAB-${i.toString().padStart(3, '0')}`;
  const state = makeBotVsBot(seed);

  const openings: string[] = [];
  let recorded = false;

  const totalTicks = Math.round(seconds / TICK);
  for (let t = 0; t < totalTicks && !state.over; t++) {
    runSeconds(state, TICK);
    if (!recorded && state.time >= 20) {
      recorded = true;
      for (const c of state.companies) {
        openings.push(c.slots.filter(Boolean).map((s) => s!.type).sort().join('+') || 'none');
      }
    }
  }

  const mix: Record<string, number> = {};
  for (const c of state.companies) {
    for (const slot of c.slots) {
      if (slot) mix[slot.type] = (mix[slot.type] ?? 0) + 1;
    }
  }

  const finalPrice = {} as Record<Commodity, number>;
  const minPrice = {} as Record<Commodity, number>;
  const maxPrice = {} as Record<Commodity, number>;
  const floored: Commodity[] = [];
  const ceilinged: Commodity[] = [];
  for (const c of COMMODITIES) {
    finalPrice[c] = state.market.price[c];
    minPrice[c] = state.market.telemetry[c].minPrice;
    maxPrice[c] = state.market.telemetry[c].maxPrice;
    if (finalPrice[c] <= GAME_CONFIG.market.minPrice * 1.05) floored.push(c);
    if (finalPrice[c] >= GAME_CONFIG.market.maxPrice * 0.95) ceilinged.push(c);
  }

  samples.push({
    seed,
    duration: state.time,
    winner: state.result?.winnerId ?? null,
    reason: state.result?.reason ?? 'unfinished',
    pivots: state.companies.map((c) => c.pivots),
    finalPrice,
    minPrice,
    maxPrice,
    openings,
    buildingMix: mix,
    value: state.companies.map((c) => companyValue(state, c)),
    field: fieldSummary(state),
    cash: state.companies.map((c) => c.cash),
    hq: state.companies.map((c) => c.hqLevel),
    hostileShares: state.companies.map((c) =>
      state.companies
        .filter((o) => o.id !== c.id)
        .reduce((sum, o) => sum + (state.shares[o.id]?.[c.id] ?? 0), 0),
    ),
    selfShares: state.companies.map((c) => state.shares[c.id]?.[c.id] ?? 0),
    floored,
    ceilinged,
  });
}

/* ------------------------------------------------------------------ report */

const fmt = (n: number, d = 1) => n.toFixed(d).padStart(7);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);

console.log(`\n=== BALANCE PROBE — ${seedCount} seeds, ${seconds}s cap ===\n`);

const finished = samples.filter((s) => s.reason === 'takeover');
console.log(`Matches ended by takeover : ${finished.length}/${samples.length}`);
if (finished.length) {
  const durations = finished.map((s) => s.duration).sort((a, b) => a - b);
  console.log(
    `Takeover time (min/med/max): ${fmt(durations[0] / 60, 2)} / ` +
      `${fmt(durations[Math.floor(durations.length / 2)] / 60, 2)} / ` +
      `${fmt(durations[durations.length - 1] / 60, 2)} min`,
  );
  const inBand = durations.filter((d) => d >= 8 * 60 && d <= 15 * 60).length;
  console.log(`Inside the 8-15 min target : ${inBand}/${finished.length}`);
  const buckets = [2, 4, 6, 8, 10, 12, 15, 20, 99];
  let prev = 0;
  for (const b of buckets) {
    const n = durations.filter((d) => d / 60 > prev && d / 60 <= b).length;
    if (n) console.log(`   ${String(prev).padStart(2)}-${String(b).padStart(2)} min : ${'#'.repeat(n)} ${n}`);
    prev = b;
  }
  console.log(`  fastest seed: ${finished.find((f) => f.duration === durations[0])?.seed}`);
}

console.log('\nPrices at end of match (mean across seeds):');
for (const c of COMMODITIES) {
  const finals = samples.map((s) => s.finalPrice[c]);
  const mins = samples.map((s) => s.minPrice[c]);
  const maxs = samples.map((s) => s.maxPrice[c]);
  const flooredCount = samples.filter((s) => s.floored.includes(c)).length;
  const cappedCount = samples.filter((s) => s.ceilinged.includes(c)).length;
  console.log(
    `  ${c.padEnd(6)} base ${fmt(GAME_CONFIG.market.baselines[c], 0)}  ` +
      `final ${fmt(mean(finals))}  range ${fmt(mean(mins))} - ${fmt(mean(maxs))}  ` +
      `floored ${String(flooredCount).padStart(3)}  capped ${String(cappedCount).padStart(3)}`,
  );
}

console.log('\nBuilding mix at end of match (share of all slots):');
const mixTotals: Record<string, number> = {};
let mixCount = 0;
for (const s of samples) {
  for (const [k, v] of Object.entries(s.buildingMix)) {
    mixTotals[k] = (mixTotals[k] ?? 0) + v;
    mixCount += v;
  }
}
for (const t of Object.keys(GAME_CONFIG.buildings) as BuildingType[]) {
  const share = ((mixTotals[t] ?? 0) / (mixCount || 1)) * 100;
  console.log(`  ${t.padEnd(11)} ${fmt(share)}%`);
}

console.log('\nOpening at t=20s (distinct combinations):');
const openingCounts: Record<string, number> = {};
for (const s of samples) for (const o of s.openings) openingCounts[o] = (openingCounts[o] ?? 0) + 1;
const openingEntries = Object.entries(openingCounts).sort((a, b) => b[1] - a[1]);
for (const [k, v] of openingEntries.slice(0, 8)) {
  console.log(`  ${String(v).padStart(4)}x  ${k}`);
}
console.log(`  distinct openings: ${openingEntries.length}`);
const topShare = ((openingEntries[0]?.[1] ?? 0) / (samples.length * 2)) * 100;
console.log(`  most common opening covers ${topShare.toFixed(1)}% of companies`);

console.log('\nExtraction field at end of match:');
console.log(`  deposits worked out   : ${mean(samples.map((s) => s.field.exhausted)).toFixed(1)} of ${samples[0].field.total}`);
console.log(`  still open to claim   : ${mean(samples.map((s) => s.field.open)).toFixed(1)}`);
console.log(`  reserves remaining    : ${(mean(samples.map((s) => s.field.remainingFraction)) * 100).toFixed(0)}%`);

console.log(`\nMean pivots per company : ${mean(samples.flatMap((s) => s.pivots)).toFixed(2)}`);
console.log(`Mean end cash           : $${Math.round(mean(samples.flatMap((s) => s.cash))).toLocaleString('en-US')}`);
console.log(`Mean end HQ level       : ${mean(samples.flatMap((s) => s.hq)).toFixed(2)}`);
console.log(`Mean hostile shares held: ${mean(samples.flatMap((s) => s.hostileShares)).toFixed(2)}`);
console.log(`Mean self shares held   : ${mean(samples.flatMap((s) => s.selfShares)).toFixed(2)}`);
console.log(`Mean end valuation      : $${Math.round(mean(samples.flatMap((s) => s.value))).toLocaleString('en-US')}`);
console.log('');
