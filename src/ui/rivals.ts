import { GAME_CONFIG } from '../game/config';
import { companyValue } from '../game/company';
import { netFlow } from '../game/production';
import { el, money, rate } from './dom';
import type { Company, GameState } from '../game/types';
import { COMMODITIES, PLAYER_ID } from '../game/types';

/** What the opponent is doing, at the level a player can actually act on. */

export class RivalPanel {
  readonly root = el('section', 'panel rival-panel');
  private stats = el('div', 'stat-row');
  private cashEl = el('strong');
  private valueEl = el('strong');
  private hqEl = el('strong');
  private mix = el('div', 'mix');
  private flowLine = el('p', 'hint');
  private logList = el('ul', 'log');

  constructor(private state: GameState) {
    const head = el('div', 'panel-head');
    head.appendChild(el('h2', undefined, 'Rival'));
    head.appendChild(el('p', 'hint', 'Same rules, same market. What it builds changes what you can sell.'));
    this.root.appendChild(head);

    this.stats.appendChild(this.stat('Cash', this.cashEl));
    this.stats.appendChild(this.stat('Valuation', this.valueEl));
    this.stats.appendChild(this.stat('HQ', this.hqEl));
    this.root.appendChild(this.stats);

    this.root.appendChild(el('h3', undefined, 'Production mix'));
    this.root.appendChild(this.mix);
    this.root.appendChild(this.flowLine);
    this.root.appendChild(el('h3', undefined, 'Recent actions'));
    this.root.appendChild(this.logList);
  }

  private stat(label: string, value: HTMLElement): HTMLElement {
    const wrap = el('div', 'stat');
    wrap.appendChild(el('span', undefined, label));
    wrap.appendChild(value);
    return wrap;
  }

  setState(state: GameState): void {
    this.state = state;
  }

  private rival(): Company {
    return this.state.companies.find((c) => c.id !== PLAYER_ID)!;
  }

  render(): void {
    const rival = this.rival();

    this.cashEl.textContent = money(rival.cash);
    this.valueEl.textContent = money(companyValue(this.state, rival));
    this.hqEl.textContent = `L${rival.hqLevel} · ${rival.slots.filter(Boolean).length}/${
      rival.slots.length
    }`;

    const counts = new Map<string, number>();
    for (const slot of rival.slots) {
      if (!slot) continue;
      const label = GAME_CONFIG.buildings[slot.type].label;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }

    this.mix.textContent = '';
    if (counts.size === 0) {
      this.mix.appendChild(el('span', 'hint', 'Nothing built yet.'));
    } else {
      for (const [label, count] of [...counts].sort((a, b) => b[1] - a[1])) {
        const chip = el('span', 'chip');
        chip.textContent = count > 1 ? `${label} ×${count}` : label;
        this.mix.appendChild(chip);
      }
    }

    const flow = netFlow(rival);
    const flooding = COMMODITIES.filter((c) => (flow[c] ?? 0) > 0.4);
    const buying = COMMODITIES.filter((c) => (flow[c] ?? 0) < -0.4);
    const parts: string[] = [];
    if (flooding.length) parts.push(`selling into ${flooding.join(', ')}`);
    if (buying.length) parts.push(`buying ${buying.join(', ')}`);
    this.flowLine.textContent = parts.length
      ? `Net effect on the market: ${parts.join('; ')}.`
      : 'Roughly balanced against its own consumption.';

    let cashFlow = 0;
    for (const c of COMMODITIES) cashFlow += (flow[c] ?? 0) * this.state.market.price[c];
    this.flowLine.title = `Net production worth ${rate(cashFlow, 1)}/s at current prices.`;

    this.logList.textContent = '';
    for (const entry of rival.log.slice(0, 8)) {
      const li = el('li');
      li.appendChild(el('span', 'log-time', `${Math.floor(entry.time)}s`));
      li.appendChild(el('span', undefined, entry.text));
      this.logList.appendChild(li);
    }
  }
}
