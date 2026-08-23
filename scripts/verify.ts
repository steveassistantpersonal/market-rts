/**
 * Acceptance checks for Milestones A-E, taken from TASKS.md.
 *
 * AGENT_BRIEF rule 10: verify a milestone's acceptance criteria before moving
 * on. Criteria that are qualitative in TASKS.md are implemented here as an
 * explicitly named proxy, so a reader can argue with the proxy rather than
 * being told "passed".
 *
 *   npm run verify
 */
import { GAME_CONFIG, BUILDING_LIST } from '../src/game/config';
import { createGame, fingerprint } from '../src/game/state';
import { runSeconds, runTicks, SimulationClock, TICK } from '../src/game/simulation';
import { quoteBuy } from '../src/game/market';
import { buildingMargin, netFlow } from '../src/game/production';
import { companyBuy, getCompany } from '../src/game/company';
import { buyShare } from '../src/game/stocks';
import { COMMODITIES, type BuildingType, type GameState } from '../src/game/types';

let failures = 0;
let checks = 0;

function check(milestone: string, name: string, ok: boolean, detail: string, proxy = false): void {
  checks++;
  if (!ok) failures++;
  const mark = ok ? 'PASS' : 'FAIL';
  const tag = proxy ? ' [proxy]' : '';
  console.log(`${mark}  ${milestone}  ${name}${tag}\n        ${detail}`);
}

function botGame(seed: string): GameState {
  const state = createGame(seed);
  for (const c of state.companies) c.isBot = true;
  return state;
}

const seeds = Array.from({ length: 40 }, (_, i) => `V-${i.toString().padStart(3, '0')}`);

console.log('\n=== MILESTONE A — harden V0 ===\n');

{
  const a = botGame('DET-1');
  const b = botGame('DET-1');
  runTicks(a, 4000);
  runTicks(b, 4000);
  const fa = fingerprint(a);
  const fb = fingerprint(b);
  check(
    'A',
    'Same seed and no player input gives identical state after equal simulated time',
    fa === fb,
    fa === fb ? `identical after ${a.tick} ticks` : 'fingerprints diverged',
  );

  const c = botGame('DET-2');
  runTicks(c, 4000);
  check(
    'A',
    'Different seeds diverge',
    fingerprint(c) !== fa,
    'DET-1 and DET-2 produced different states',
  );
}

{
  const state = createGame('SLIP');
  const player = getCompany(state, 'player');
  const p0 = state.market.price.ore;
  const naive = 50 * p0;
  const quoted = quoteBuy(state, 'ore', 50);
  const result = companyBuy(state, player, 'ore', 50);
  const paid = -result.cash;
  check(
    'A',
    'Buy 50 costs more than 50 x initial price',
    quoted > naive && paid > naive,
    `naive $${naive.toFixed(2)}, quoted $${quoted.toFixed(2)}, paid $${paid.toFixed(2)} ` +
      `(+${(((paid - naive) / naive) * 100).toFixed(2)}% slippage)`,
  );
}

{
  // Same simulated time, very different frame sizes and speeds.
  const slow = new SimulationClock(botGame('SPEED'));
  const fast = new SimulationClock(botGame('SPEED'));
  const fastest = new SimulationClock(botGame('SPEED'));

  for (let i = 0; i < 2400; i++) slow.advance(1 / 60, 1, false); // 40s at 1x
  for (let i = 0; i < 120; i++) fast.advance(1 / 60, 20, false); // 40s at 20x
  for (let i = 0; i < 24; i++) fastest.advance(1 / 60, 100, false); // 40s at 100x

  const fs = fingerprint(slow.state);
  const ff = fingerprint(fast.state);
  const fx = fingerprint(fastest.state);
  check(
    'A',
    '1x, 20x and 100x produce the same state after equal simulated time',
    fs === ff && ff === fx,
    `ticks ${slow.state.tick} / ${fast.state.tick} / ${fastest.state.tick}, ` +
      (fs === ff && ff === fx ? 'fingerprints identical' : 'fingerprints differ'),
  );
}

{
  const state = botGame('HIST');
  runSeconds(state, 30);
  const lengths = COMMODITIES.map((c) => state.market.telemetry[c].history.length);
  const expected = Math.round(30 / TICK) + 1;
  check(
    'A',
    'Rolling price history is recorded for every commodity',
    lengths.every((l) => l === expected),
    `history length ${lengths[0]} after 30s (cap ${GAME_CONFIG.market.historyTicks})`,
  );
}

console.log('\n=== MILESTONE B — production ===\n');

{
  // Two readings of the criterion, both worth checking.
  const combos: BuildingType[][] = [];
  for (const a of BUILDING_LIST)
    for (const b of BUILDING_LIST)
      for (const c of BUILDING_LIST) combos.push([a, b, c]);

  const fake = (combo: BuildingType[]) =>
    ({ slots: combo.map((type, id) => ({ id, type, builtAt: 0, starved: false })) }) as never;

  const producesAll = combos.filter((combo) => {
    const flow = netFlow(fake(combo));
    return COMMODITIES.every((c) => (flow[c] ?? 0) > 0);
  }).length;

  check(
    'B',
    'Three slots cannot produce all five commodities',
    producesAll === 0,
    `${combos.length} three-slot combinations examined, ${producesAll} produce all five`,
  );

  // The sharper reading: is standing alone ever the best-paying plan? Score every
  // combination on the cash its net surplus would fetch at baseline prices.
  const scored = combos.map((combo) => {
    const flow = netFlow(fake(combo));
    let revenue = 0;
    for (const c of COMMODITIES) {
      revenue += (flow[c] ?? 0) * GAME_CONFIG.market.baselines[c];
    }
    const autarkic = COMMODITIES.every((c) => (flow[c] ?? 0) >= 0);
    return { combo, revenue, autarkic };
  });
  scored.sort((a, b) => b.revenue - a.revenue);

  const bestOverall = scored[0];
  const bestAutarkic = scored.find((s) => s.autarkic)!;
  const autarkicCount = scored.filter((s) => s.autarkic).length;

  check(
    'B',
    'Player cannot efficiently self-produce everything with three slots',
    !bestOverall.autarkic && bestAutarkic.revenue < bestOverall.revenue,
    `best plan ${bestOverall.combo.join('+')} earns $${bestOverall.revenue.toFixed(1)}/s and ` +
      `must buy on the market; best self-sufficient plan ${bestAutarkic.combo.join('+')} earns ` +
      `$${bestAutarkic.revenue.toFixed(1)}/s ` +
      `(${(100 - (bestAutarkic.revenue / bestOverall.revenue) * 100).toFixed(0)}% less). ` +
      `${autarkicCount}/${combos.length} combinations are self-sufficient but none is optimal`,
  );
}

{
  let crossing = 0;
  const spreads: number[] = [];
  for (const seed of seeds) {
    const state = botGame(seed);
    let sawPositive = false;
    let sawNegative = false;
    let lo = Infinity;
    let hi = -Infinity;
    for (let t = 0; t < 600 && !state.over; t++) {
      runSeconds(state, 1);
      const m = buildingMargin(state, 'metalWorks');
      if (m > 0) sawPositive = true;
      if (m < 0) sawNegative = true;
      lo = Math.min(lo, m);
      hi = Math.max(hi, m);
    }
    spreads.push(hi - lo);
    if (sawPositive && sawNegative) crossing++;
  }
  check(
    'B',
    'Metal Works crosses between profitable and unprofitable as prices move',
    crossing > 0,
    `${crossing}/${seeds.length} seeds saw the margin change sign; ` +
      `mean margin swing $${(spreads.reduce((a, b) => a + b, 0) / spreads.length).toFixed(1)}/s`,
  );
}

{
  const pivots: number[] = [];
  for (const seed of seeds.slice(0, 20)) {
    const state = botGame(seed);
    runSeconds(state, 300);
    for (const c of state.companies) pivots.push(c.pivots);
  }
  const mean = pivots.reduce((a, b) => a + b, 0) / pivots.length;
  const withPivot = pivots.filter((p) => p > 0).length;
  check(
    'B',
    'At least one production pivot is rational during a short session',
    withPivot / pivots.length > 0.8,
    `${withPivot}/${pivots.length} companies pivoted within 5 minutes, mean ${mean.toFixed(1)} pivots`,
    true,
  );
}

console.log('\n=== MILESTONE C — bot ===\n');

{
  // Same seed, same starting market: one run with the bot active, one with it
  // idle. Any divergence in prices is the bot's doing.
  const withBot = createGame('AFFECT');
  withBot.companies[0].isBot = true;
  const withoutBot = createGame('AFFECT');
  withoutBot.companies[0].isBot = true;
  withoutBot.companies[1].isBot = false;

  runSeconds(withBot, 180);
  runSeconds(withoutBot, 180);

  const diffs = COMMODITIES.map((c) =>
    Math.abs(withBot.market.price[c] - withoutBot.market.price[c]) / withoutBot.market.price[c],
  );
  const maxDiff = Math.max(...diffs);
  check(
    'C',
    'Bot actions visibly affect the shared market',
    maxDiff > 0.1,
    `largest price divergence after 3 minutes: ${(maxDiff * 100).toFixed(1)}%`,
  );
}

{
  const firstBuilds: Record<string, number> = {};
  const openings: Record<string, number> = {};
  for (const seed of seeds) {
    const state = botGame(seed);
    runSeconds(state, 25);
    for (const company of state.companies) {
      const built = company.slots.filter(Boolean).map((s) => s!.type);
      const first = built[0] ?? 'none';
      firstBuilds[first] = (firstBuilds[first] ?? 0) + 1;
      const key = [...built].sort().join('+');
      openings[key] = (openings[key] ?? 0) + 1;
    }
  }
  const distinctFirst = Object.keys(firstBuilds).length;
  const total = seeds.length * 2;
  const topShare = Math.max(...Object.values(firstBuilds)) / total;

  check(
    'C',
    'Different seeds can create different bot openings',
    Object.keys(openings).length >= 4,
    `${Object.keys(openings).length} distinct opening build sets across ${total} companies`,
  );
  check(
    'C',
    'Bot has no hardcoded "always build X first" sequence',
    distinctFirst >= 3 && topShare < 0.7,
    `${distinctFirst} distinct first builds; most common covers ${(topShare * 100).toFixed(0)}%`,
  );
}

console.log('\n=== MILESTONE D — HQ progression ===\n');

{
  const times: number[] = [];
  let never = 0;
  let reachedThree = 0;
  for (const seed of seeds) {
    const state = botGame(seed);
    const upgradedAt = new Map<string, number>();
    for (let t = 0; t < 900 && !state.over; t++) {
      runSeconds(state, 1);
      for (const c of state.companies) {
        if (c.hqLevel >= 2 && !upgradedAt.has(c.id)) upgradedAt.set(c.id, state.time);
      }
    }
    for (const c of state.companies) {
      if (upgradedAt.has(c.id)) times.push(upgradedAt.get(c.id)!);
      else never++;
      if (c.hqLevel >= 3) reachedThree++;
    }
  }
  const mean = times.reduce((a, b) => a + b, 0) / (times.length || 1);
  const sd = Math.sqrt(times.reduce((a, b) => a + (b - mean) ** 2, 0) / (times.length || 1));
  check(
    'D',
    'Early upgrade is not always optimal',
    sd > 30 || never > 0,
    `HQ2 reached at mean ${mean.toFixed(0)}s (sd ${sd.toFixed(0)}s); ` +
      `${never} companies never upgraded; ${reachedThree} reached HQ3`,
    true,
  );

  const cost = GAME_CONFIG.hq.upgrades[2];
  const twoSlots = 2 * GAME_CONFIG.buildings.oreMine.buildCost;
  const metalCost = cost.metal * GAME_CONFIG.market.baselines.metal;
  check(
    'D',
    'Upgrade competes with expansion and trading',
    cost.cash + metalCost > twoSlots * 2,
    `HQ2 costs $${cost.cash.toLocaleString('en-US')} + ${cost.metal} metal ` +
      `(~$${(cost.cash + metalCost).toLocaleString('en-US')} at baseline) versus ` +
      `$${twoSlots.toLocaleString('en-US')} to fill the two slots it unlocks`,
    true,
  );
}

console.log('\n=== MILESTONE E — shares and victory ===\n');

{
  let buildSpend = 0;
  let hqSpend = 0;
  let shareSpend = 0;
  for (const seed of seeds.slice(0, 20)) {
    const state = botGame(seed);
    runSeconds(state, 900);
    for (const c of state.companies) {
      if (c.pivots > 0 || c.slots.some(Boolean)) buildSpend++;
      if (c.hqBookValue > 0) hqSpend++;
      if (c.shareSpend > 0) shareSpend++;
    }
  }
  check(
    'E',
    'Cash has at least three valid uses: economy, upgrade, shares',
    buildSpend > 0 && hqSpend > 0 && shareSpend > 0,
    `across 40 companies: ${buildSpend} built, ${hqSpend} upgraded HQ, ${shareSpend} bought shares`,
  );
}

{
  // Scripted: what does it cost an attacker with unlimited funds to take three
  // shares off a target, with and without a single defensive buyback first?
  function takeoverCost(defend: boolean): number {
    const state = createGame('DEFEND');
    state.companies[0].isBot = false;
    state.companies[1].isBot = false;
    runSeconds(state, GAME_CONFIG.stocks.hostileUnlockSeconds + 1);

    const attacker = getCompany(state, 'rival');
    const target = getCompany(state, 'player');
    target.cash = 20_000;

    if (defend) {
      buyShare(state, target.id, target.id);
      target.lastShareBuyAt = Number.NEGATIVE_INFINITY;
    }

    attacker.cash = 1e9;
    let spent = 0;
    for (let i = 0; i < GAME_CONFIG.stocks.takeoverShares; i++) {
      const before = attacker.cash;
      const r = buyShare(state, attacker.id, target.id);
      if (!r.ok) return Number.NaN;
      spent += before - attacker.cash;
      attacker.lastShareBuyAt = Number.NEGATIVE_INFINITY;
    }
    return spent;
  }

  const plain = takeoverCost(false);
  const defended = takeoverCost(true);
  check(
    'E',
    'Self-shares can defend against aggression',
    defended > plain * 1.05,
    `undefended takeover $${Math.round(plain).toLocaleString('en-US')}, ` +
      `after one buyback $${Math.round(defended).toLocaleString('en-US')} ` +
      `(+${(((defended - plain) / plain) * 100).toFixed(0)}%)`,
  );
}

{
  // "Rival shares punish excessive greed": the same dollar buys more protection
  // as a buyback than it does sitting in the bank, so hoarding is punished.
  function attackCost(prepare: (state: GameState) => void): number {
    const state = createGame('GREED');
    state.companies[0].isBot = false;
    state.companies[1].isBot = false;
    runSeconds(state, GAME_CONFIG.stocks.hostileUnlockSeconds + 1);
    const attacker = getCompany(state, 'rival');
    const target = getCompany(state, 'player');
    target.cash = 20_000;
    prepare(state);
    attacker.cash = 100_000_000;

    let spent = 0;
    for (let i = 0; i < 3; i++) {
      const before = attacker.cash;
      const r = buyShare(state, attacker.id, target.id);
      if (!r.ok) break;
      spent += before - attacker.cash;
      attacker.lastShareBuyAt = Number.NEGATIVE_INFINITY;
    }
    return spent;
  }

  const budget = 12_000;
  const hoarded = attackCost((state) => {
    getCompany(state, 'player').cash += budget;
  });
  const defended = attackCost((state) => {
    const target = getCompany(state, 'player');
    target.cash += budget;
    const start = target.cash;
    while (target.cash > start - budget) {
      const r = buyShare(state, target.id, target.id);
      target.lastShareBuyAt = Number.NEGATIVE_INFINITY;
      if (!r.ok) break;
    }
  });

  check(
    'E',
    'Rival shares punish excessive greed',
    defended > hoarded,
    `with $${budget.toLocaleString('en-US')} left in the bank a takeover costs ` +
      `$${Math.round(hoarded).toLocaleString('en-US')}; with the same money spent on buybacks it ` +
      `costs $${Math.round(defended).toLocaleString('en-US')} ` +
      `(+${(((defended - hoarded) / hoarded) * 100).toFixed(0)}%)`,
  );
}

{
  const durations: number[] = [];
  let finished = 0;
  const runs = 60;
  for (let i = 0; i < runs; i++) {
    const state = botGame(`BAND-${i}`);
    runSeconds(state, GAME_CONFIG.simulation.maxMatchSeconds);
    if (state.result?.reason === 'takeover') {
      finished++;
      durations.push(state.time);
    }
  }
  durations.sort((a, b) => a - b);
  const inBand = durations.filter((d) => d >= 8 * 60 && d <= 15 * 60).length;
  const median = durations.length ? durations[Math.floor(durations.length / 2)] : NaN;
  check(
    'E',
    'Typical tuned match lasts roughly 8-15 minutes',
    finished / runs > 0.8 && inBand / (durations.length || 1) > 0.8,
    `${finished}/${runs} bot-vs-bot matches ended in takeover, median ` +
      `${(median / 60).toFixed(1)} min, ${inBand}/${durations.length} inside 8-15 min`,
  );
}

console.log(`\n${checks - failures}/${checks} checks passed.\n`);
process.exit(failures > 0 ? 1 : 0);
