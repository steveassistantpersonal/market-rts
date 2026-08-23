import { GAME_CONFIG } from '../game/config';
import { botScoreboard } from '../game/ai';
import { el, money, rate } from './dom';
import type { GameState, Tunables } from '../game/types';
import { COMMODITIES, PLAYER_ID } from '../game/types';

/**
 * Debug controls (BUILD_SPEC §21) and telemetry (§22).
 *
 * Sliders that only affect ongoing behaviour apply live. Anything that changes
 * how the match was generated needs a restart, and says so.
 */

interface SliderSpec {
  key: keyof Tunables;
  label: string;
  min: number;
  max: number;
  step: number;
  decimals: number;
  /** True when changing this only takes effect on a fresh match. */
  restart?: boolean;
  hint?: string;
}

const SLIDERS: SliderSpec[] = [
  {
    key: 'tradeImpact',
    label: 'Trade impact (k)',
    min: 0.001,
    max: 0.03,
    step: 0.0005,
    decimals: 4,
    hint: 'How far one unit moves the price. Raise for a jumpier market.',
  },
  {
    key: 'npcDemandMultiplier',
    label: 'External demand',
    min: 0,
    max: 3,
    step: 0.05,
    decimals: 2,
    hint: 'Scales the outside world’s appetite. At 0 only the companies trade.',
  },
  {
    key: 'startingPriceSigma',
    label: 'Starting price spread',
    min: 0,
    max: 0.8,
    step: 0.05,
    decimals: 2,
    restart: true,
    hint: 'Seeded variation in opening prices. This is what stops fixed openings.',
  },
  {
    key: 'botDecisionInterval',
    label: 'Bot decision interval',
    min: 0.25,
    max: 5,
    step: 0.25,
    decimals: 2,
    hint: 'Simulated seconds between bot decisions.',
  },
  {
    key: 'botAggression',
    label: 'Bot aggression',
    min: 0,
    max: 1,
    step: 0.05,
    decimals: 2,
    hint: '0 plays pure economy and never attacks. 1 buys shares whenever it can.',
  },
];

export class DebugPanel {
  readonly root = el('section', 'panel debug-panel');
  private outputs = new Map<keyof Tunables, HTMLElement>();
  private inputs = new Map<keyof Tunables, HTMLInputElement>();
  private scoreTable = el('div', 'scoreboard');
  private telemetry = el('div', 'telemetry');

  constructor(private state: GameState, private onRestartNeeded: () => void) {
    const head = el('div', 'panel-head');
    head.appendChild(el('h2', undefined, 'Debug'));
    head.appendChild(el('p', 'hint', 'Everything here is a knob from config.ts.'));
    this.root.appendChild(head);

    for (const spec of SLIDERS) {
      this.root.appendChild(this.buildSlider(spec));
    }

    this.root.appendChild(el('h3', undefined, 'What the bot would build now'));
    this.root.appendChild(
      el('p', 'hint', 'Its own scoring, evaluated against your company’s position.'),
    );
    this.root.appendChild(this.scoreTable);

    this.root.appendChild(el('h3', undefined, 'Market telemetry'));
    this.root.appendChild(this.telemetry);
  }

  private buildSlider(spec: SliderSpec): HTMLElement {
    const wrap = el('label', 'slider');
    const top = el('span', 'slider-top');
    top.appendChild(el('span', undefined, spec.label));
    const output = el('output', undefined, '');
    top.appendChild(output);
    wrap.appendChild(top);

    const input = el('input');
    input.type = 'range';
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);
    input.value = String(this.state.tunables[spec.key]);
    input.oninput = () => {
      const value = Number(input.value);
      this.state.tunables[spec.key] = value;
      output.textContent = value.toFixed(spec.decimals);
      if (spec.restart) this.onRestartNeeded();
    };
    wrap.appendChild(input);

    if (spec.hint) {
      const hint = el('span', 'hint', spec.hint + (spec.restart ? ' Applies on restart.' : ''));
      wrap.appendChild(hint);
    }

    this.outputs.set(spec.key, output);
    this.inputs.set(spec.key, input);
    return wrap;
  }

  setState(state: GameState): void {
    this.state = state;
    for (const spec of SLIDERS) {
      const input = this.inputs.get(spec.key)!;
      input.value = String(state.tunables[spec.key]);
    }
  }

  render(): void {
    for (const spec of SLIDERS) {
      this.outputs.get(spec.key)!.textContent = Number(this.state.tunables[spec.key]).toFixed(
        spec.decimals,
      );
    }

    const player = this.state.companies.find((c) => c.id === PLAYER_ID)!;
    this.scoreTable.textContent = '';
    for (const row of botScoreboard(this.state, player)) {
      const line = el('div', 'score-row');
      line.appendChild(el('span', undefined, GAME_CONFIG.buildings[row.type].label));
      const value = el('span', 'num', `${rate(row.score, 2)} /s`);
      value.dataset.dir = row.score >= 0 ? 'up' : 'down';
      line.appendChild(value);
      this.scoreTable.appendChild(line);
    }

    this.telemetry.textContent = '';
    for (const c of COMMODITIES) {
      const t = this.state.market.telemetry[c];
      const line = el('div', 'score-row');
      line.appendChild(el('span', undefined, c));
      line.appendChild(
        el(
          'span',
          'num small',
          `range ${money(t.minPrice, 1)}–${money(t.maxPrice, 1)} · ` +
            `bought ${t.buyRate.toFixed(2)}/s · sold ${t.sellRate.toFixed(2)}/s`,
        ),
      );
      this.telemetry.appendChild(line);
    }
  }
}
