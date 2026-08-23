import './style.css';

import { GAME_CONFIG } from './game/config';
import { createGame } from './game/state';
import { SimulationClock } from './game/simulation';
import { randomSeedString } from './game/rng';
import { companyValue, getCompany } from './game/company';
import { MarketPanel } from './ui/market';
import { CompanyPanel } from './ui/company';
import { RivalPanel } from './ui/rivals';
import { SharesPanel } from './ui/shares';
import { DebugPanel } from './ui/debug';
import { clockTime, el, money, need } from './ui/dom';
import type { GameState, Tunables } from './game/types';
import { PLAYER_ID } from './game/types';

/**
 * Wiring only. All rules live in src/game; this file owns the clock, the DOM,
 * and nothing else (BUILD_SPEC §18).
 */

const params = new URLSearchParams(location.search);
let seed = params.get('seed') ?? randomSeedString();
let state: GameState = createGame(seed);
const clock = new SimulationClock(state);

let paused = false;
let speed = 1;

/* --------------------------------------------------------------- app shell */

const app = need<HTMLElement>('#app');

const header = el('header', 'topbar');
const titleBlock = el('div', 'title-block');
titleBlock.appendChild(el('p', 'eyebrow', 'Market RTS · proof of concept · milestones A–E'));
titleBlock.appendChild(el('h1', undefined, 'Shared Market'));
header.appendChild(titleBlock);

const readouts = el('div', 'readouts');
const timeEl = el('strong');
const cashEl = el('strong');
const valueEl = el('strong');
const seedEl = el('strong');
readouts.appendChild(readout('Match time', timeEl));
readouts.appendChild(readout('Cash', cashEl));
readouts.appendChild(readout('Valuation', valueEl));
readouts.appendChild(readout('Seed', seedEl));
header.appendChild(readouts);

const controls = el('div', 'controls');
const pauseButton = el('button', 'primary', 'Pause');
pauseButton.onclick = () => {
  paused = !paused;
  pauseButton.textContent = paused ? 'Resume' : 'Pause';
  pauseButton.dataset.active = String(paused);
};
controls.appendChild(pauseButton);

const speedGroup = el('div', 'speed-group');
for (const option of GAME_CONFIG.simulation.debugSpeeds) {
  const button = el('button', 'ghost', `${option}×`);
  button.onclick = () => {
    speed = option;
    for (const b of speedGroup.children) {
      (b as HTMLElement).dataset.active = String((b as HTMLElement).textContent === `${option}×`);
    }
  };
  button.dataset.active = String(option === 1);
  speedGroup.appendChild(button);
}
controls.appendChild(speedGroup);

const resetButton = el('button', 'ghost', 'Reset same seed');
resetButton.onclick = () => restart(seed);
controls.appendChild(resetButton);

const newSeedButton = el('button', 'ghost', 'New seed');
newSeedButton.onclick = () => restart(randomSeedString());
controls.appendChild(newSeedButton);

header.appendChild(controls);
app.appendChild(header);

const layout = el('div', 'layout');
app.appendChild(layout);

const overlay = el('div', 'overlay');
overlay.dataset.visible = 'false';
app.appendChild(overlay);

function readout(label: string, value: HTMLElement): HTMLElement {
  const wrap = el('div', 'readout');
  wrap.appendChild(el('span', undefined, label));
  wrap.appendChild(value);
  return wrap;
}

/* ------------------------------------------------------------------ panels */

const refresh = () => render(true);

const marketPanel = new MarketPanel(state, refresh);
const companyPanel = new CompanyPanel(state, refresh);
const sharesPanel = new SharesPanel(state, refresh);
const rivalPanel = new RivalPanel(state);
const debugPanel = new DebugPanel(state, () => {
  pendingRestartNotice.dataset.visible = 'true';
});

const pendingRestartNotice = el(
  'p',
  'restart-notice',
  'Starting-price spread changed. Reset the match to apply it.',
);
pendingRestartNotice.dataset.visible = 'false';

const left = el('div', 'column column-main');
left.appendChild(marketPanel.root);
left.appendChild(companyPanel.root);

const right = el('div', 'column column-side');
right.appendChild(sharesPanel.root);
right.appendChild(rivalPanel.root);
right.appendChild(pendingRestartNotice);
right.appendChild(debugPanel.root);

layout.appendChild(left);
layout.appendChild(right);

/* ----------------------------------------------------------------- restart */

function restart(nextSeed: string): void {
  const carried: Partial<Tunables> = { ...state.tunables };
  seed = nextSeed;
  state = createGame(seed, carried);
  clock.reset(state);

  marketPanel.setState(state);
  companyPanel.setState(state);
  sharesPanel.setState(state);
  rivalPanel.setState(state);
  debugPanel.setState(state);

  overlay.dataset.visible = 'false';
  pendingRestartNotice.dataset.visible = 'false';
  paused = false;
  pauseButton.textContent = 'Pause';
  pauseButton.dataset.active = 'false';

  const url = new URL(location.href);
  url.searchParams.set('seed', seed);
  history.replaceState(null, '', url);

  render(true);
}

/* -------------------------------------------------------------- match end */

function showResult(): void {
  if (!state.result) return;
  overlay.textContent = '';

  const card = el('div', 'result-card');
  const won = state.result.winnerId === PLAYER_ID;
  card.dataset.won = String(won);

  card.appendChild(el('p', 'eyebrow', `Seed ${state.seed}`));
  card.appendChild(
    el(
      'h2',
      undefined,
      state.result.reason === 'takeover'
        ? won
          ? 'You took over the rival'
          : 'Your company was taken over'
        : won
          ? 'You led on valuation at the whistle'
          : 'The rival led on valuation at the whistle',
    ),
  );
  card.appendChild(
    el(
      'p',
      undefined,
      state.result.reason === 'takeover'
        ? `Takeover at ${clockTime(state.result.time)}.`
        : 'Neither company could afford a takeover, so the match was decided on valuation.',
    ),
  );

  const table = el('div', 'result-table');
  for (const company of state.companies) {
    const row = el('div', 'score-row');
    row.appendChild(el('span', undefined, company.name));
    row.appendChild(
      el(
        'span',
        'num small',
        `${money(companyValue(state, company))} · HQ ${company.hqLevel} · ` +
          `${company.pivots} pivots · ${money(company.shareSpend)} on shares`,
      ),
    );
    table.appendChild(row);
  }
  card.appendChild(table);

  const again = el('button', 'primary', 'New seed');
  again.onclick = () => restart(randomSeedString());
  card.appendChild(again);

  const same = el('button', 'ghost', 'Replay this seed');
  same.onclick = () => restart(state.seed);
  card.appendChild(same);

  overlay.appendChild(card);
  overlay.dataset.visible = 'true';
}

/* -------------------------------------------------------------- main loop */

let lastFrame = performance.now();
let renderAccumulator = 0;
const RENDER_INTERVAL = 1 / 15;

function render(force = false): void {
  const player = getCompany(state, PLAYER_ID);
  timeEl.textContent = clockTime(state.time);
  cashEl.textContent = money(player.cash);
  valueEl.textContent = money(companyValue(state, player));
  seedEl.textContent = state.seed;

  marketPanel.render();
  companyPanel.render();
  sharesPanel.render();
  rivalPanel.render();
  debugPanel.render();

  if (state.over && overlay.dataset.visible !== 'true') showResult();
  if (force) renderAccumulator = 0;
}

function frame(now: number): void {
  const realDelta = Math.min(0.25, (now - lastFrame) / 1000);
  lastFrame = now;

  clock.advance(realDelta, speed, paused);

  renderAccumulator += realDelta;
  if (renderAccumulator >= RENDER_INTERVAL) {
    renderAccumulator = 0;
    render();
  }

  requestAnimationFrame(frame);
}

document.addEventListener('keydown', (event) => {
  if (event.key === ' ' && !(event.target instanceof HTMLInputElement)) {
    event.preventDefault();
    pauseButton.click();
  }
});

render(true);
requestAnimationFrame(frame);
