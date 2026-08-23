/** Single-seed timeline, for eyeballing what the bots actually do. */
import { createGame } from '../src/game/state';
import { runSeconds } from '../src/game/simulation';
import { companyValue } from '../src/game/company';
import { botScoreboard } from '../src/game/ai';
import { COMMODITIES } from '../src/game/types';

const seed = process.argv[2] ?? 'LAB-000';
const seconds = Number(process.argv[3] ?? 900);
const state = createGame(seed);
for (const c of state.companies) c.isBot = true;

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

for (let t = 0; t < seconds && !state.over; t += 60) {
  runSeconds(state, 60);
  const prices = COMMODITIES.map((c) => `${c[0]}${state.market.price[c].toFixed(0)}`).join(' ');
  const lines = state.companies.map((co) => {
    const slots = co.slots.map((s) => (s ? s.type.slice(0, 4) : '--')).join(',');
    return `${co.id[0].toUpperCase()} hq${co.hqLevel} ${money(co.cash).padStart(9)} v${money(
      companyValue(state, co),
    ).padStart(9)} m${co.inventory.metal.toFixed(0).padStart(4)} [${slots}]`;
  });
  const shares = state.companies
    .map((co) => `${co.id[0]}:${Object.entries(state.shares[co.id]).map(([h, n]) => `${h[0]}${n}`).join('')}`)
    .join(' ');
  console.log(`t=${(state.time / 60).toFixed(0)}m ${prices} | ${lines.join(' | ')} | ${shares}`);
}

console.log('\nresult:', state.result);
console.log('\nplayer scoreboard now:');
for (const row of botScoreboard(state, state.companies[0])) {
  console.log(`  ${row.type.padEnd(11)} ${row.score.toFixed(2)}`);
}
console.log('\nrecent rival actions:');
for (const entry of state.companies[1].log.slice(0, 12)) {
  console.log(`  ${entry.time.toFixed(0)}s ${entry.text}`);
}
