import { BUILDING_LIST, GAME_CONFIG, commodityLabel } from '../game/config';
import { buildingMargin, netFlow } from '../game/production';
import {
  build,
  canUpgradeHq,
  companyValue,
  demolish,
  getCompany,
  hqUpgradeCost,
  replace,
  upgradeHq,
} from '../game/company';
import { el, money, rate } from './dom';
import type { BuildingType, Commodity, GameState } from '../game/types';
import { COMMODITIES, PLAYER_ID } from '../game/types';

/** The player's own company: slots, margins, HQ, and what it is short of. */

interface SlotView {
  root: HTMLElement;
  title: HTMLElement;
  detail: HTMLElement;
  margin: HTMLElement;
  select: HTMLSelectElement;
  action: HTMLButtonElement;
  demolishBtn: HTMLButtonElement;
}

export class CompanyPanel {
  readonly root = el('section', 'panel company-panel');
  private cashEl = el('strong');
  private valueEl = el('strong');
  private flowEl = el('strong');
  private hqEl = el('span');
  private hqCostEl = el('span', 'hint');
  private hqButton = el('button', 'primary', 'Upgrade HQ');
  private slotGrid = el('div', 'slot-grid');
  private slotViews: SlotView[] = [];
  private shortageEl = el('p', 'shortage');
  private logList = el('ul', 'log');

  constructor(private state: GameState, private onChange: () => void) {
    const head = el('div', 'panel-head');
    head.appendChild(el('h2', undefined, 'Your company'));
    this.root.appendChild(head);

    const stats = el('div', 'stat-row');
    stats.appendChild(this.stat('Cash', this.cashEl));
    stats.appendChild(this.stat('Valuation', this.valueEl));
    stats.appendChild(this.stat('Net production', this.flowEl));
    this.root.appendChild(stats);

    const hqRow = el('div', 'hq-row');
    hqRow.appendChild(this.hqEl);
    this.hqButton.onclick = () => {
      const player = getCompany(this.state, PLAYER_ID);
      if (upgradeHq(this.state, player)) {
        this.rebuildSlots();
        this.onChange();
      }
    };
    hqRow.appendChild(this.hqButton);
    hqRow.appendChild(this.hqCostEl);
    this.root.appendChild(hqRow);

    this.root.appendChild(this.slotGrid);
    this.root.appendChild(this.shortageEl);

    const logHead = el('h3', undefined, 'Recent actions');
    this.root.appendChild(logHead);
    this.root.appendChild(this.logList);

    this.rebuildSlots();
  }

  private stat(label: string, value: HTMLElement): HTMLElement {
    const wrap = el('div', 'stat');
    wrap.appendChild(el('span', undefined, label));
    wrap.appendChild(value);
    return wrap;
  }

  setState(state: GameState): void {
    this.state = state;
    this.rebuildSlots();
  }

  private rebuildSlots(): void {
    const player = getCompany(this.state, PLAYER_ID);
    this.slotGrid.textContent = '';
    this.slotViews = [];

    player.slots.forEach((_, index) => {
      const root = el('div', 'slot');
      const title = el('div', 'slot-title');
      const detail = el('div', 'slot-detail');
      const margin = el('div', 'slot-margin');

      const controls = el('div', 'slot-controls');
      const select = el('select');
      for (const type of BUILDING_LIST) {
        const def = GAME_CONFIG.buildings[type];
        const option = el('option', undefined, `${def.label} · ${money(def.buildCost)}`);
        option.value = type;
        select.appendChild(option);
      }
      const action = el('button', 'primary', 'Build');
      action.onclick = () => {
        const company = getCompany(this.state, PLAYER_ID);
        const type = select.value as BuildingType;
        if (company.slots[index]) replace(this.state, company, index, type);
        else build(this.state, company, type, index);
        this.onChange();
      };
      const demolishBtn = el('button', 'ghost', 'Demolish');
      demolishBtn.onclick = () => {
        demolish(this.state, getCompany(this.state, PLAYER_ID), index);
        this.onChange();
      };

      controls.appendChild(select);
      controls.appendChild(action);
      controls.appendChild(demolishBtn);

      root.appendChild(title);
      root.appendChild(detail);
      root.appendChild(margin);
      root.appendChild(controls);
      this.slotGrid.appendChild(root);
      this.slotViews.push({ root, title, detail, margin, select, action, demolishBtn });
    });
  }

  render(): void {
    const player = getCompany(this.state, PLAYER_ID);

    if (this.slotViews.length !== player.slots.length) this.rebuildSlots();

    this.cashEl.textContent = money(player.cash);
    this.valueEl.textContent = money(companyValue(this.state, player));

    const flow = netFlow(player);
    let cashFlow = 0;
    for (const c of COMMODITIES) cashFlow += (flow[c] ?? 0) * this.state.market.price[c];
    this.flowEl.textContent = `${rate(cashFlow, 1)} /s`;
    this.flowEl.dataset.dir = cashFlow >= 0 ? 'up' : 'down';
    this.flowEl.title =
      'Value of everything your slots net produce each second, at current prices. ' +
      'It is not realised until you sell.';

    const capacity = GAME_CONFIG.company.slotsByHqLevel[player.hqLevel];
    this.hqEl.textContent = `HQ level ${player.hqLevel} · ${capacity} slots`;

    const cost = hqUpgradeCost(player);
    if (!cost) {
      this.hqButton.style.display = 'none';
      this.hqCostEl.textContent = 'Fully upgraded';
    } else {
      this.hqButton.style.display = '';
      this.hqButton.disabled = !canUpgradeHq(player);
      const shortMetal = Math.max(0, cost.metal - player.inventory.metal);
      this.hqCostEl.textContent =
        `${money(cost.cash)} + ${cost.metal} metal` +
        (shortMetal > 0 ? ` · ${shortMetal.toFixed(0)} metal short` : '');
    }

    player.slots.forEach((slot, index) => {
      const view = this.slotViews[index];
      if (!view) return;

      if (!slot) {
        view.root.dataset.state = 'empty';
        view.title.textContent = `Slot ${index + 1} · empty`;
        view.detail.textContent = '';
        view.margin.textContent = '';
        view.action.textContent = 'Build';
        view.action.disabled =
          GAME_CONFIG.buildings[view.select.value as BuildingType].buildCost > player.cash;
        view.demolishBtn.style.display = 'none';
        return;
      }

      const def = GAME_CONFIG.buildings[slot.type];
      const margin = buildingMargin(this.state, slot.type);
      view.root.dataset.state = slot.starved ? 'starved' : margin >= 0 ? 'ok' : 'loss';
      view.title.textContent = def.label;

      const inputs = Object.entries(def.inputs) as [Commodity, number][];
      const outputs = Object.entries(def.outputs) as [Commodity, number][];
      const fmt = (list: [Commodity, number][]) =>
        list.map(([c, r]) => `${r} ${commodityLabel(c)}`).join(' + ');
      view.detail.textContent = inputs.length
        ? `${fmt(inputs)} → ${fmt(outputs)}`
        : `→ ${fmt(outputs)}`;

      view.margin.textContent = slot.starved
        ? 'Stalled: cannot source inputs'
        : `${rate(margin, 2)} /s at current prices`;
      view.margin.dataset.dir = margin >= 0 ? 'up' : 'down';

      view.action.textContent = 'Replace';
      const refund = def.buildCost * GAME_CONFIG.company.demolishRefund;
      const wanted = GAME_CONFIG.buildings[view.select.value as BuildingType].buildCost;
      view.action.disabled =
        view.select.value === slot.type || player.cash + refund < wanted;
      view.demolishBtn.style.display = '';
      view.demolishBtn.textContent = `Demolish (+${money(refund)})`;
    });

    this.shortageEl.textContent = player.shortages.length
      ? `Short of ${player.shortages.map(commodityLabel).join(' and ')} — not enough cash to cover consumption.`
      : '';

    this.logList.textContent = '';
    for (const entry of player.log.slice(0, 8)) {
      const li = el('li');
      li.appendChild(el('span', 'log-time', `${Math.floor(entry.time)}s`));
      li.appendChild(el('span', undefined, entry.text));
      this.logList.appendChild(li);
    }
  }
}
