import { GAME_CONFIG, commodityLabel } from '../game/config';
import { externalDemandRate, priceTrend } from '../game/market';
import { companyBuy, companySell, getCompany, logAction } from '../game/company';
import { el, money, percent, rate, sparkline } from './dom';
import type { Commodity, GameState } from '../game/types';
import { COMMODITIES, PLAYER_ID } from '../game/types';

/**
 * The market table: the one panel the player is supposed to be reading.
 * Everything here is display; the buttons call straight into the simulation.
 */

interface Row {
  root: HTMLElement;
  price: HTMLElement;
  trend: HTMLElement;
  spark: SVGSVGElement;
  flow: HTMLElement;
  stock: HTMLElement;
  value: HTMLElement;
}

export class MarketPanel {
  readonly root = el('section', 'panel market-panel');
  private rows = new Map<Commodity, Row>();
  private onChange: () => void;

  constructor(private state: GameState, onChange: () => void) {
    this.onChange = onChange;

    const head = el('div', 'panel-head');
    head.appendChild(el('h2', undefined, 'Shared market'));
    head.appendChild(
      el(
        'p',
        'hint',
        'One price per commodity, moved by every trade anyone makes. Supply below demand pushes it up.',
      ),
    );
    this.root.appendChild(head);

    const table = el('div', 'market-table');
    const header = el('div', 'market-row market-head');
    for (const label of ['Commodity', 'Price', '20s', 'History', 'Supply / demand', 'Held', 'Trade']) {
      header.appendChild(el('span', undefined, label));
    }
    table.appendChild(header);

    for (const c of COMMODITIES) {
      table.appendChild(this.buildRow(c));
    }
    this.root.appendChild(table);
  }

  private buildRow(c: Commodity): HTMLElement {
    const root = el('div', 'market-row');
    root.dataset.commodity = c;

    const name = el('span', 'commodity');
    name.appendChild(el('i', `dot dot-${c}`));
    name.appendChild(el('span', undefined, commodityLabel(c)));
    root.appendChild(name);

    const price = el('span', 'num price');
    const trend = el('span', 'num trend');
    const sparkWrap = el('span', 'spark-wrap');
    const spark = sparkline(null, []);
    sparkWrap.appendChild(spark);
    const flow = el('span', 'num flow');
    const stockWrap = el('span', 'num stock-wrap');
    const stock = el('span', 'stock');
    const value = el('span', 'stock-value');
    stockWrap.appendChild(stock);
    stockWrap.appendChild(value);

    root.appendChild(price);
    root.appendChild(trend);
    root.appendChild(sparkWrap);
    root.appendChild(flow);
    root.appendChild(stockWrap);

    const actions = el('span', 'trade-actions');
    for (const size of GAME_CONFIG.company.tradeSizes) {
      const buy = el('button', 'buy', `Buy ${size}`);
      buy.onclick = () => this.trade(c, size, 'buy');
      actions.appendChild(buy);
    }
    for (const size of GAME_CONFIG.company.tradeSizes) {
      const sell = el('button', 'sell', `Sell ${size}`);
      sell.onclick = () => this.trade(c, size, 'sell');
      actions.appendChild(sell);
    }
    const sellAll = el('button', 'sell', 'Sell all');
    sellAll.onclick = () => this.trade(c, Number.POSITIVE_INFINITY, 'sell');
    actions.appendChild(sellAll);
    root.appendChild(actions);

    this.rows.set(c, { root, price, trend, spark, flow, stock, value });
    return root;
  }

  private trade(c: Commodity, quantity: number, side: 'buy' | 'sell'): void {
    const player = getCompany(this.state, PLAYER_ID);
    if (this.state.over) return;

    const amount =
      quantity === Number.POSITIVE_INFINITY ? player.inventory[c] : quantity;
    const result =
      side === 'buy'
        ? companyBuy(this.state, player, c, amount)
        : companySell(this.state, player, c, amount);

    if (result.ok) {
      const verb = side === 'buy' ? 'Bought' : 'Sold';
      logAction(
        this.state,
        player,
        `${verb} ${result.quantity.toFixed(1)} ${c} for ${money(Math.abs(result.cash))}`,
      );
    } else if (result.reason) {
      logAction(this.state, player, `Could not ${side} ${c}: ${result.reason}`);
    }
    this.onChange();
  }

  setState(state: GameState): void {
    this.state = state;
  }

  render(): void {
    const player = getCompany(this.state, PLAYER_ID);

    for (const c of COMMODITIES) {
      const row = this.rows.get(c)!;
      const t = this.state.market.telemetry[c];
      const price = this.state.market.price[c];

      row.price.textContent = money(price, 2);
      const trend = priceTrend(this.state, c, 20);
      row.trend.textContent = percent(trend);
      row.trend.dataset.dir = trend > 0.002 ? 'up' : trend < -0.002 ? 'down' : 'flat';

      sparkline(row.spark, t.history);

      // Everything the market wants per second, against everything being made.
      const demand = externalDemandRate(this.state, c) + t.consumptionRate;
      const supply = t.productionRate;
      row.flow.textContent = `${supply.toFixed(2)} / ${demand.toFixed(2)}`;
      row.flow.dataset.dir = supply > demand * 1.02 ? 'down' : supply < demand * 0.98 ? 'up' : 'flat';
      row.flow.title = `Made ${supply.toFixed(2)}/s across all companies, wanted ${demand.toFixed(
        2,
      )}/s by external buyers and company consumption.`;

      const held = player.inventory[c];
      row.stock.textContent = held.toFixed(1);
      row.value.textContent = held > 0.05 ? money(held * price) : '';
      row.root.dataset.empty = held < 0.05 ? 'true' : 'false';
    }
  }

  /** Small readout used by the header. */
  static netWorthLine(state: GameState): string {
    const player = getCompany(state, PLAYER_ID);
    let held = 0;
    for (const c of COMMODITIES) held += player.inventory[c] * state.market.price[c];
    return `${rate(held, 0)}`;
  }
}
