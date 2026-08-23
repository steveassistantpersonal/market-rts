/** Coarse grid search over endgame tunables. Tuning instrument, not a feature. */
import { createGame } from '../src/game/state';
import { runSeconds } from '../src/game/simulation';
import { GAME_CONFIG } from '../src/game/config';

const seeds = Number(process.argv[2] ?? 30);
const cap = Number(process.argv[3] ?? 1500);

const mutable = GAME_CONFIG as unknown as {
  stocks: {
    hostilePremium: number;
    selfPremium: number;
    purchaseCooldownSeconds: number;
    hostileUnlockSeconds: number;
  };
  ai: { shareHeadroom: number };
};

function trial(): { finished: number; median: number; inBand: number } {
  const durations: number[] = [];
  let finished = 0;
  for (let i = 0; i < seeds; i++) {
    const state = createGame(`LAB-${i.toString().padStart(3, '0')}`);
    for (const c of state.companies) c.isBot = true;
    runSeconds(state, cap);
    if (state.result?.reason === 'takeover') {
      finished++;
      durations.push(state.time);
    }
  }
  durations.sort((a, b) => a - b);
  return {
    finished,
    median: durations.length ? durations[Math.floor(durations.length / 2)] / 60 : NaN,
    inBand: durations.filter((d) => d >= 480 && d <= 900).length,
  };
}

console.log('premium  headroom   unlock | finished  median(min)  in 8-15');
mutable.stocks.purchaseCooldownSeconds = 25;
for (const premium of [1.35, 1.5, 1.7]) {
  for (const headroom of [0.8, 1.2, 1.8]) {
    for (const unlock of [300, 420, 540]) {
      mutable.stocks.hostilePremium = premium;
      mutable.ai.shareHeadroom = headroom;
      mutable.stocks.hostileUnlockSeconds = unlock;
      const r = trial();
      console.log(
        `${premium.toFixed(2).padStart(7)}  ${headroom.toFixed(1).padStart(8)}  ` +
          `${String(unlock).padStart(8)} | ${String(r.finished).padStart(2)}/${seeds}   ` +
          `${(isNaN(r.median) ? '   -' : r.median.toFixed(2)).padStart(10)}   ${r.inBand}`,
      );
    }
  }
}
