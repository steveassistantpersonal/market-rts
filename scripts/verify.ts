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
import { ARCHETYPES, GAME_CONFIG, BUILDING_LIST, makeStrategy } from '../src/game/config';
import { createGame, fingerprint } from '../src/game/state';
import { runSeconds, runTicks, SimulationClock, TICK } from '../src/game/simulation';
import { quoteBuy } from '../src/game/market';
import { buildingMargin, netFlow } from '../src/game/production';
import { companyBuy, companySell, companyValue, getCompany } from '../src/game/company';
import { setStandingOrder, standingSellRate } from '../src/game/orders';
import { buyShare } from '../src/game/stocks';
import { COMMODITIES, PLAYER_ID, type BuildingType, type GameState } from '../src/game/types';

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

console.log('\n=== Standing sell orders (SPEC §9 "optional automation") ===\n');

{
  // Control run: same seed, same 240 seconds, order off. Any difference in the
  // final metal price is the standing order's own footprint, separated from the
  // market drift that happens anyway.
  function run(withOrder: boolean) {
    const state = createGame('ORDERS');
    state.companies[1].isBot = false;
    const player = getCompany(state, PLAYER_ID);
    player.inventory.metal = 120;
    if (withOrder) setStandingOrder(state, player, 'metal', { enabled: true, keep: 40 });
    return { state, player };
  }

  const live = run(true);
  const rateCap = standingSellRate(live.player, 'metal');
  runSeconds(live.state, 1);
  const afterOneSecond = live.player.inventory.metal;
  check(
    'Orders',
    'An order drains at a bounded rate rather than dumping the position',
    afterOneSecond > 120 - rateCap * 1.05 && afterOneSecond < 120,
    `120 metal, rate cap ${rateCap.toFixed(1)}/s, ${afterOneSecond.toFixed(1)} left after one second`,
  );

  runSeconds(live.state, 240);
  check(
    'Orders',
    'An order stops at the keep threshold and holds there',
    Math.abs(live.player.inventory.metal - 40) < 0.05,
    `settled at ${live.player.inventory.metal.toFixed(2)} against a keep of 40`,
  );

  const control = run(false);
  runSeconds(control.state, 241);
  const withOrder = live.state.market.price.metal;
  const without = control.state.market.price.metal;
  check(
    'Orders',
    'Automated sales are real market sales, not free cash',
    live.player.autoSold.metal > 0 && withOrder < without,
    `raised $${Math.round(live.player.autoSold.metal).toLocaleString('en-US')}; metal ended at ` +
      `$${withOrder.toFixed(2)} against $${without.toFixed(2)} on an identical run with the order off`,
  );
}

{
  // Trickling should beat dumping, otherwise automation is strictly better than
  // playing and the "when do I sell" decision disappears.
  function sellHundred(mode: 'dump' | 'trickle'): number {
    const state = createGame('DRIP');
    state.companies[1].isBot = false;
    const player = getCompany(state, PLAYER_ID);
    player.inventory.food = 100;
    const before = player.cash;

    if (mode === 'dump') {
      companySell(state, player, 'food', 100);
      runSeconds(state, 120);
    } else {
      setStandingOrder(state, player, 'food', { enabled: true, keep: 0 });
      runSeconds(state, 120);
    }
    return player.cash - before;
  }

  const dumped = sellHundred('dump');
  const trickled = sellHundred('trickle');
  check(
    'Orders',
    'Trickling out beats dumping, so automation does not remove the timing decision',
    trickled > dumped,
    `dumping 100 food raised $${Math.round(dumped).toLocaleString('en-US')}, ` +
      `a standing order raised $${Math.round(trickled).toLocaleString('en-US')} ` +
      `(+${(((trickled - dumped) / dumped) * 100).toFixed(0)}%)`,
  );
}

{
  const a = createGame('ORDER-DET');
  const b = createGame('ORDER-DET');
  for (const state of [a, b]) {
    state.companies[1].isBot = true;
    const player = getCompany(state, PLAYER_ID);
    player.inventory.ore = 60;
    setStandingOrder(state, player, 'ore', { enabled: true, keep: 5 });
    setStandingOrder(state, player, 'food', { enabled: true, keep: 12 });
  }
  runTicks(a, 3000);
  runTicks(b, 3000);
  check(
    'Orders',
    'Determinism survives automation',
    fingerprint(a) === fingerprint(b),
    `identical after ${a.tick} ticks with orders running`,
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
    runSeconds(state, 120);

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
    runSeconds(state, 120);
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
  // Match length is no longer set by a clock, so the criterion is checked as a
  // set of properties rather than as one band. See docs/FINDINGS.md.
  const durations: number[] = [];
  const runs = 120;
  let finished = 0;
  let ended = 0;
  for (let i = 0; i < runs; i++) {
    const state = botGame(`BAND-${i}`);
    runSeconds(state, GAME_CONFIG.simulation.maxMatchSeconds + 60);
    if (state.result) ended++;
    if (state.result?.reason === 'takeover') {
      finished++;
      durations.push(state.time);
    }
  }
  durations.sort((a, b) => a - b);
  const median = durations.length ? durations[Math.floor(durations.length / 2)] : NaN;

  check(
    'E',
    'Every match reaches a result',
    ended === runs,
    `${ended}/${runs} ended: ${finished} by takeover, the rest on valuation at the whistle`,
  );

  check(
    'E',
    'No takeover resolves before the economy has run',
    durations.length > 0 && durations[0] >= 180,
    `earliest takeover ${(durations[0] / 60).toFixed(1)} min across ${durations.length}; ` +
      `the opening timer used to enforce this and it now falls out of the share price floor`,
  );

  check(
    'E',
    'Typical tuned match lasts roughly 8-15 minutes',
    median >= 7 * 60 && median <= 15 * 60,
    `median takeover at ${(median / 60).toFixed(1)} min, ` +
      `${durations.filter((d) => d >= 480 && d <= 900).length}/${durations.length} inside 8-15, ` +
      `whistle at ${GAME_CONFIG.simulation.maxMatchSeconds / 60} min`,
  );
}

console.log('\n=== Fairness and conversion ===\n');

{
  // A fixed processing order is a standing advantage: acting first buys inputs
  // before anyone moves the price, acting last decides on fresher numbers.
  let firstSeat = 0;
  let secondSeat = 0;
  // 400 rather than 200: at 200 the standard error is 3.5 points, so a plus or
  // minus 6 point band is under two standard errors and fails by chance about
  // one run in eleven. At 400 the same band is nearly three.
  const runs = 400;
  for (let i = 0; i < runs; i++) {
    const state = botGame(`SEAT-${i}`);
    runSeconds(state, GAME_CONFIG.simulation.maxMatchSeconds + 60);
    if (state.result?.winnerId === PLAYER_ID) firstSeat++;
    else if (state.result?.winnerId) secondSeat++;
  }
  const decided = firstSeat + secondSeat;
  const share = firstSeat / (decided || 1);
  check(
    'Fair',
    'Neither seat wins more often than the other',
    Math.abs(share - 0.5) < 0.06,
    `seat one ${firstSeat}, seat two ${secondSeat} of ${decided} decided (${(share * 100).toFixed(1)}%); ` +
      `before the per-tick order shuffle this sat at 40.3 / 59.2 over 400 matches, p = 0.0001`,
  );
}

{
  // Two identical bots stay level at 1.05x, so conversion has to be measured
  // against opponents that play differently.
  const names = ['balanced', ...Object.keys(ARCHETYPES)];
  let leaderWon = 0;
  let decided = 0;
  const leads: number[] = [];

  for (const a of names) {
    for (const b of names) {
      if (a === b) continue;
      for (let i = 0; i < 3; i++) {
        const state = createGame(`CONV-${i}`);
        const [A, B] = state.companies;
        A.isBot = true;
        B.isBot = true;
        A.strategy = makeStrategy(a as never);
        B.strategy = makeStrategy(b as never);
        let lead = NaN;
        for (let t = 0; t < GAME_CONFIG.simulation.maxMatchSeconds + 60 && !state.over; t += 5) {
          runSeconds(state, 5);
          if (Number.isNaN(lead) && state.time >= 240) {
            lead = companyValue(state, A) / Math.max(1, companyValue(state, B));
          }
        }
        if (state.result?.winnerId && !Number.isNaN(lead)) {
          decided++;
          leads.push(Math.max(lead, 1 / lead));
          if ((state.result.winnerId === A.id) === (lead > 1)) leaderWon++;
        }
      }
    }
  }

  const rate = leaderWon / (decided || 1);
  const meanLead = leads.reduce((x, y) => x + y, 0) / (leads.length || 1);
  check(
    'Fair',
    'The company ahead at four minutes goes on to win',
    rate > 0.62,
    `${(rate * 100).toFixed(1)}% of ${decided} matches between differing strategies, ` +
      `mean gap at four minutes ${meanLead.toFixed(2)}x`,
  );
}

console.log('\n=== MILESTONE I — go / no-go ===\n');

{
  // "Several strategies are viable". Kept small so verify stays runnable: 8
  // seeds per ordered pairing is 80 matches per archetype, where the standard
  // error is 5.6 points, so the bar is deliberately loose. Use
  // `npm run archetypes` for a real reading. It would still have caught both
  // states this has been in: 40.5 points before the extraction field, and 57.5
  // with the field but no escalation on claims.
  const names = ['balanced', ...Object.keys(ARCHETYPES)];
  const wins: Record<string, number> = {};
  const played: Record<string, number> = {};

  for (const a of names) {
    for (const b of names) {
      if (a === b) continue;
      for (let i = 0; i < 8; i++) {
        const state = createGame(`VIABLE-${i}`);
        const [A, B] = state.companies;
        A.isBot = true;
        B.isBot = true;
        A.strategy = makeStrategy(a as never);
        B.strategy = makeStrategy(b as never);
        runSeconds(state, GAME_CONFIG.simulation.maxMatchSeconds + 60);
        const w = state.result?.winnerId;
        if (!w) continue;
        played[a] = (played[a] ?? 0) + 1;
        played[b] = (played[b] ?? 0) + 1;
        const name = w === A.id ? a : b;
        wins[name] = (wins[name] ?? 0) + 1;
      }
    }
  }

  const rates = names
    .map((n) => ({ n, r: played[n] ? (wins[n] ?? 0) / played[n] : 0 }))
    .sort((x, y) => y.r - x.r);
  const spread = rates[0].r - rates[rates.length - 1].r;

  check(
    'I',
    'Several strategies are viable',
    spread < 0.3,
    `${(spread * 100).toFixed(1)} point spread: ` +
      rates.map((x) => `${x.n.slice(0, 4)} ${(x.r * 100).toFixed(0)}%`).join(', '),
    true,
  );
}

console.log(`\n${checks - failures}/${checks} checks passed.\n`);
process.exit(failures > 0 ? 1 : 0);
