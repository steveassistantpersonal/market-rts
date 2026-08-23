/**
 * Balance workbench.
 *
 * Three subcommands, all read-only with respect to the committed config: they
 * mutate GAME_CONFIG in memory for the duration of a run and print what happens.
 *
 *   npm run balance diagnose            what the current numbers imply on paper
 *   npm run balance derive [roc]        derive baselines + demand from a target mix
 *   npm run balance compare             committed config vs the derived candidate
 *
 * The method behind `derive` is in docs/BALANCE.md.
 */
import { createGame } from '../src/game/state';
import { runSeconds } from '../src/game/simulation';
import { GAME_CONFIG } from '../src/game/config';
import { COMMODITIES, type BuildingType, type Commodity, type Ledger } from '../src/game/types';

const mut = GAME_CONFIG as unknown as {
  market: { baselines: Ledger; npcDemandPerSecond: Ledger; tradeImpact: number };
  buildings: Record<BuildingType, { inputs: Record<string, number>; buildCost: number }>;
};

const TYPES = Object.keys(GAME_CONFIG.buildings) as BuildingType[];
const producerOf = (c: Commodity) =>
  TYPES.find((t) => (GAME_CONFIG.buildings[t].outputs as never)[c])!;

function margin(t: BuildingType, price: Ledger): number {
  const def = GAME_CONFIG.buildings[t];
  let m = 0;
  for (const [c, r] of Object.entries(def.outputs) as [Commodity, number][]) m += r * price[c];
  for (const [c, r] of Object.entries(def.inputs) as [Commodity, number][]) m -= r * price[c];
  return m;
}

/** Capital needed to sustain one unit/s of a commodity, including its inputs' producers. */
function chainCapital(type: BuildingType): number {
  const def = GAME_CONFIG.buildings[type];
  let total = def.buildCost;
  for (const [c, rate] of Object.entries(def.inputs) as [Commodity, number][]) {
    total += rate * GAME_CONFIG.buildings[producerOf(c)].buildCost;
  }
  return total;
}

/* ------------------------------------------------------------------ probe */

interface Probe {
  shares: number[];
  openings: number;
  topOpening: number;
  finished: number;
  median: number;
  inBand: number;
  priceRatio: Record<Commodity, number>;
  crossings: Record<Commodity, number>;
}

function probe(seeds = 60): Probe {
  const mixCounts: Record<string, number> = {};
  const openings: Record<string, number> = {};
  const sums = {} as Record<Commodity, number>;
  const crossings = {} as Record<Commodity, number>;
  for (const c of COMMODITIES) {
    sums[c] = 0;
    crossings[c] = 0;
  }
  let slots = 0;
  let finished = 0;
  const durations: number[] = [];

  for (let i = 0; i < seeds; i++) {
    const state = createGame(`LAB-${i.toString().padStart(3, '0')}`);
    for (const co of state.companies) co.isBot = true;

    runSeconds(state, 25);
    for (const co of state.companies) {
      const key = co.slots.filter(Boolean).map((s) => s!.type).sort().join('+');
      openings[key] = (openings[key] ?? 0) + 1;
    }

    const above = {} as Record<Commodity, boolean>;
    for (const c of COMMODITIES) above[c] = state.market.price[c] > mut.market.baselines[c];
    for (let t = 0; t < GAME_CONFIG.simulation.maxMatchSeconds && !state.over; t += 5) {
      runSeconds(state, 5);
      for (const c of COMMODITIES) {
        const now = state.market.price[c] > mut.market.baselines[c];
        if (now !== above[c]) {
          crossings[c]++;
          above[c] = now;
        }
      }
    }

    if (state.result?.reason === 'takeover') {
      finished++;
      durations.push(state.time);
    }
    for (const c of COMMODITIES) sums[c] += state.market.price[c];
    for (const co of state.companies)
      for (const s of co.slots)
        if (s) {
          mixCounts[s.type] = (mixCounts[s.type] ?? 0) + 1;
          slots++;
        }
  }

  durations.sort((a, b) => a - b);
  const entries = Object.entries(openings).sort((a, b) => b[1] - a[1]);
  const priceRatio = {} as Record<Commodity, number>;
  const perMatch = {} as Record<Commodity, number>;
  for (const c of COMMODITIES) {
    priceRatio[c] = sums[c] / seeds / mut.market.baselines[c];
    perMatch[c] = crossings[c] / seeds;
  }

  return {
    shares: TYPES.map((t) => ((mixCounts[t] ?? 0) / slots) * 100),
    openings: entries.length,
    topOpening: (entries[0][1] / (seeds * 2)) * 100,
    finished,
    median: durations.length ? durations[Math.floor(durations.length / 2)] / 60 : NaN,
    inBand: durations.filter((d) => d >= 480 && d <= 900).length,
    priceRatio,
    crossings: perMatch,
  };
}

function report(label: string, p: Probe, seeds = 60): void {
  console.log(`\n=== ${label} ===`);
  console.log('  slot share   ' + TYPES.map((t, i) => `${t}=${p.shares[i].toFixed(1)}%`).join('  '));
  console.log(
    `  spread       ${Math.min(...p.shares).toFixed(1)}% to ${Math.max(...p.shares).toFixed(1)}%` +
      `   (a type under 10% is on its way to being a dead option)`,
  );
  console.log(`  openings     ${p.openings} distinct, most common covers ${p.topOpening.toFixed(1)}%`);
  console.log(
    `  match        ${p.finished}/${seeds} by takeover, median ${p.median.toFixed(1)} min, ` +
      `${p.inBand}/${seeds} inside 8-15`,
  );
  console.log(
    '  price/base   ' + COMMODITIES.map((c) => `${c}=${p.priceRatio[c].toFixed(2)}`).join('  '),
  );
  console.log(
    '  baseline crossings per match  ' +
      COMMODITIES.map((c) => `${c}=${p.crossings[c].toFixed(1)}`).join('  ') +
      '   (this is the "opportunities are temporary" measure)',
  );
}

/* --------------------------------------------------------------- diagnose */

function diagnose(): void {
  console.log('\n=== Return on capital at baseline prices ===');
  console.log('A spread much above ~1.3x means the cheap high-margin building wins by default.\n');
  const rows = TYPES.map((t) => {
    const m = margin(t, mut.market.baselines);
    const cost = GAME_CONFIG.buildings[t].buildCost;
    return { t, m, cost, roc: (m / cost) * 1000 };
  }).sort((a, b) => b.roc - a.roc);
  console.log('building       margin/s    cost   $/s per $1000 of capital');
  for (const r of rows) {
    console.log(
      `${r.t.padEnd(13)} ${r.m.toFixed(2).padStart(8)}  ${String(r.cost).padStart(6)}   ${r.roc
        .toFixed(2)
        .padStart(6)}`,
    );
  }
  console.log(`spread best/worst: ${(rows[0].roc / rows[rows.length - 1].roc).toFixed(2)}x`);

  console.log('\n=== Sinks per commodity ===');
  console.log('A commodity whose only sink is external demand cannot be squeezed by a rival.\n');
  for (const c of COMMODITIES) {
    const sinks = TYPES.filter((t) => (GAME_CONFIG.buildings[t].inputs as never)[c]);
    const passive = (GAME_CONFIG.company.passiveConsumptionPerSecond as never)[c];
    const list = [...sinks, ...(passive ? ['passive consumption'] : [])];
    if (c === 'metal') list.push('HQ upgrade (one-off)');
    console.log(
      `${c.padEnd(6)} baseline ${mut.market.baselines[c].toFixed(1).padStart(5)}  ` +
        `demand ${mut.market.npcDemandPerSecond[c].toFixed(2)}  sinks: ${list.join(', ') || 'NONE'}`,
    );
  }

  console.log('\n=== Equilibrium price at elasticity 1: P* = baseline * demand / netSupply ===');
  for (const c of COMMODITIES) {
    const line = [1, 2, 3]
      .map((n) => `${n}: $${((mut.market.baselines[c] * mut.market.npcDemandPerSecond[c]) / n).toFixed(1)}`)
      .join('   ');
    console.log(`${c.padEnd(6)} net suppliers ${line}`);
  }
}

/* ----------------------------------------------------------------- derive */

/**
 * Two inputs, one config.
 *
 *  1. A target return on capital, in $/s per $1000 of build cost. This sets the
 *     whole price ladder: a commodity is worth what the capital chain behind one
 *     unit per second costs, times that rate.
 *  2. A reference slot mix — the distribution you want to see mid-game. With
 *     elasticity 1, setting each demand constant equal to the net supply that
 *     mix produces makes the baseline price its own equilibrium.
 */
function derive(roc: number, reference: Record<BuildingType, number>, companies = 2) {
  const baselines = {} as Ledger;
  for (const c of COMMODITIES) {
    baselines[c] = (roc * chainCapital(producerOf(c))) / 1000;
  }

  const demand = {} as Ledger;
  for (const c of COMMODITIES) {
    let net = 0;
    for (const [type, count] of Object.entries(reference) as [BuildingType, number][]) {
      const def = GAME_CONFIG.buildings[type];
      net += count * (((def.outputs as never)[c] ?? 0) - ((def.inputs as never)[c] ?? 0));
    }
    net -= companies * ((GAME_CONFIG.company.passiveConsumptionPerSecond as never)[c] ?? 0);
    demand[c] = Math.max(0.05, net);
  }
  return { baselines, demand };
}

function applyCandidate(): void {
  // The recipes have to allow the mix you are asking for. At 1.0 raw per unit of
  // output an even slot distribution is arithmetically impossible: the raw tier
  // must outnumber the processing tier. 0.6 is what makes flat reachable.
  mut.buildings.metalWorks.inputs.ore = 0.6;
  mut.buildings.farm.inputs.water = 0.6;

  const flat: Record<BuildingType, number> = {
    oreMine: 2,
    waterPump: 2,
    powerPlant: 2,
    metalWorks: 2,
    farm: 2,
  };
  const { baselines, demand } = derive(35, flat);

  // One correction step against measured prices. The analytic solve assumes
  // supply is fixed; it is not, so the first pass lands about 20% off.
  const correction: Ledger = { ore: 1.11, water: 1.05, power: 1.0, metal: 1.25, food: 1.29 };
  for (const c of COMMODITIES) {
    mut.market.baselines[c] = baselines[c];
    mut.market.npcDemandPerSecond[c] = demand[c] * correction[c];
  }
}

/* -------------------------------------------------------------------- cli */

const command = process.argv[2] ?? 'diagnose';

if (command === 'diagnose') {
  diagnose();
} else if (command === 'derive') {
  const roc = Number(process.argv[3] ?? 35);
  const flat: Record<BuildingType, number> = {
    oreMine: 2, waterPump: 2, powerPlant: 2, metalWorks: 2, farm: 2,
  };
  const { baselines, demand } = derive(roc, flat);
  console.log(`\ntarget return on capital: ${roc} $/s per $1000\n`);
  console.log('commodity  chain capital   baseline (committed)   demand (committed)');
  for (const c of COMMODITIES) {
    console.log(
      `${c.padEnd(9)} ${String(chainCapital(producerOf(c))).padStart(9)}   ` +
        `${baselines[c].toFixed(1).padStart(6)} (${mut.market.baselines[c].toFixed(1)})   ` +
        `${demand[c].toFixed(2).padStart(6)} (${mut.market.npcDemandPerSecond[c].toFixed(2)})`,
    );
  }
} else if (command === 'compare') {
  report('A. committed config', probe());
  applyCandidate();
  report('B. derived candidate (recipes at 0.6 raw, flat reference mix)', probe());
} else {
  console.log('usage: npm run balance [diagnose|derive|compare]');
}
