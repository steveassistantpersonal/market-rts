/**
 * Archetype round-robin.
 *
 * Two bots on identical weights converge on identical play: across 300 matches
 * the median valuation gap at five minutes was 1.05x. That hides everything the
 * batch runs are supposed to reveal. A game where nobody can get ahead cannot
 * show whether getting ahead wins, and a symmetric pool cannot show whether a
 * line is dominant.
 *
 * This pairs recognisably different strategies against each other and reports
 * the win matrix, the size of the leads they open, and whether those leads
 * convert into victory. It is the restricted-play idea from docs/BALANCE.md,
 * with archetypes standing in for handicaps.
 *
 *   npm run archetypes -- [seedsPerPairing] [unlockSecondsOverride]
 */
import { createGame } from '../src/game/state';
import { runSeconds } from '../src/game/simulation';
import { companyValue } from '../src/game/company';
import { ARCHETYPES, GAME_CONFIG, makeStrategy } from '../src/game/config';

const seedsPerPairing = Number(process.argv[2] ?? 40);
const unlockOverride = process.argv[3];

if (unlockOverride !== undefined) {
  (GAME_CONFIG as unknown as { stocks: { hostileUnlockSeconds: number } }).stocks
    .hostileUnlockSeconds = Number(unlockOverride);
}

const NAMES = ['balanced', ...Object.keys(ARCHETYPES)] as const;
type Name = (typeof NAMES)[number];

interface Outcome {
  winner: Name | null;
  leadAtHalf: number; // strategy A's valuation over B's, sampled at 4 minutes
  leaderWon: boolean | null;
  duration: number;
  finished: boolean;
}

function play(a: Name, b: Name, seed: string): Outcome {
  const state = createGame(seed);
  const [A, B] = state.companies;
  A.isBot = true;
  B.isBot = true;
  A.strategy = makeStrategy(a);
  B.strategy = makeStrategy(b);

  let leadAtHalf = NaN;
  for (let t = 0; t < GAME_CONFIG.simulation.maxMatchSeconds && !state.over; t += 5) {
    runSeconds(state, 5);
    if (Number.isNaN(leadAtHalf) && state.time >= 240) {
      leadAtHalf = companyValue(state, A) / Math.max(1, companyValue(state, B));
    }
  }

  const winnerId = state.result?.winnerId ?? null;
  const winner: Name | null = winnerId === A.id ? a : winnerId === B.id ? b : null;
  const leaderWon =
    winnerId && !Number.isNaN(leadAtHalf) ? (winnerId === A.id) === (leadAtHalf > 1) : null;

  return {
    winner,
    leadAtHalf,
    leaderWon,
    duration: state.time,
    finished: state.result?.reason === 'takeover',
  };
}

/* ------------------------------------------------------------------- run */

const wins: Record<string, number> = {};
const played: Record<string, number> = {};
const pairCell: Record<string, string> = {};
const allLeads: number[] = [];
const leaderWins: boolean[] = [];
const durations: number[] = [];
let finished = 0;
let total = 0;

for (const a of NAMES) {
  for (const b of NAMES) {
    if (a === b) continue;
    let aWins = 0;
    let decided = 0;
    for (let i = 0; i < seedsPerPairing; i++) {
      // Each pairing is played on its own seed set; the reverse pairing runs as
      // its own cell, so side assignment cancels out across the matrix.
      const o = play(a, b, `RR-${i.toString().padStart(3, '0')}`);
      total++;
      if (o.finished) {
        finished++;
        durations.push(o.duration);
      }
      if (!Number.isNaN(o.leadAtHalf)) allLeads.push(Math.max(o.leadAtHalf, 1 / o.leadAtHalf));
      if (o.leaderWon !== null) leaderWins.push(o.leaderWon);
      if (o.winner) {
        decided++;
        played[a] = (played[a] ?? 0) + 1;
        played[b] = (played[b] ?? 0) + 1;
        wins[o.winner] = (wins[o.winner] ?? 0) + 1;
        if (o.winner === a) aWins++;
      }
    }
    pairCell[`${a}|${b}`] = decided ? `${((aWins / decided) * 100).toFixed(0)}` : '-';
  }
}

/* ---------------------------------------------------------------- report */

const pad = (s: string, n: number) => s.padStart(n);
const mean = (x: number[]) => x.reduce((p, c) => p + c, 0) / (x.length || 1);
const median = (x: number[]) => [...x].sort((p, c) => p - c)[Math.floor(x.length / 2)];

console.log(
  `\n=== ARCHETYPE ROUND-ROBIN — ${seedsPerPairing} seeds per ordered pairing, ${total} matches ===`,
);
console.log(
  `unlock ${GAME_CONFIG.stocks.hostileUnlockSeconds}s, hostile premium ${GAME_CONFIG.stocks.hostilePremium}\n`,
);

console.log('row win % against column');
console.log(pad('', 11) + NAMES.map((n) => pad(n.slice(0, 9), 10)).join(''));
for (const a of NAMES) {
  const cells = NAMES.map((b) => pad(a === b ? '.' : pairCell[`${a}|${b}`], 10)).join('');
  console.log(pad(a, 11) + cells);
}

console.log('\noverall win rate (a healthy pool sits inside roughly 40-60%)');
const table = NAMES.map((n) => ({
  n,
  rate: played[n] ? (wins[n] ?? 0) / played[n] : NaN,
  games: played[n] ?? 0,
})).sort((x, y) => y.rate - x.rate);
for (const row of table) {
  const pct = (row.rate * 100).toFixed(1);
  const flag = row.rate > 0.6 ? '  <- dominant' : row.rate < 0.4 ? '  <- weak' : '';
  console.log(`  ${row.n.padEnd(11)} ${pad(pct + '%', 7)}  of ${row.games} decided${flag}`);
}

const spread = Math.max(...table.map((t) => t.rate)) - Math.min(...table.map((t) => t.rate));
console.log(`  spread best to worst: ${(spread * 100).toFixed(1)} points`);

console.log('\ndoes money buy victory?');
console.log(`  median valuation gap at 4 min : ${median(allLeads).toFixed(2)}x`);
console.log(`  mean valuation gap at 4 min   : ${mean(allLeads).toFixed(2)}x`);
console.log(
  `  the 4-minute leader goes on to win : ${((leaderWins.filter(Boolean).length / (leaderWins.length || 1)) * 100).toFixed(1)}%  (n=${leaderWins.length})`,
);

durations.sort((a, b) => a - b);
console.log('\nmatch length');
console.log(`  ${finished}/${total} ended in takeover`);
if (durations.length) {
  console.log(
    `  median ${(median(durations) / 60).toFixed(1)} min, ` +
      `${durations.filter((d) => d >= 480 && d <= 900).length}/${durations.length} inside 8-15, ` +
      `${durations.filter((d) => d < 180).length} under 3 min`,
  );
}
console.log('');
