import { GAME_CONFIG } from '../game/config';
import { getCompany, logAction } from '../game/company';
import { baseSharePrice, buyShare, publicFloat, quoteShare, sharesHeld } from '../game/stocks';
import { el, money } from './dom';
import type { Company, GameState } from '../game/types';
import { PLAYER_ID, PUBLIC_HOLDER } from '../game/types';

/**
 * Shares: the third destination for cash, and the only way the match ends.
 * The panel is built to make the trade-off explicit — what a share costs right
 * now, who holds what, and how close anyone is to a takeover.
 */

interface TargetView {
  root: HTMLElement;
  heading: HTMLElement;
  price: HTMLElement;
  ledger: HTMLElement;
  progress: HTMLElement;
  bar: HTMLElement;
  button: HTMLButtonElement;
  note: HTMLElement;
}

export class SharesPanel {
  readonly root = el('section', 'panel shares-panel');
  private views = new Map<string, TargetView>();

  constructor(private state: GameState, private onChange: () => void) {
    const head = el('div', 'panel-head');
    head.appendChild(el('h2', undefined, 'Shares'));
    head.appendChild(
      el(
        'p',
        'hint',
        `${GAME_CONFIG.stocks.sharesPerCompany} shares each. Control ` +
          `${GAME_CONFIG.stocks.takeoverShares} of a rival's and you win. Buying your own is a defence.`,
      ),
    );
    this.root.appendChild(head);

    for (const company of this.state.companies) {
      this.root.appendChild(this.buildTarget(company));
    }
  }

  private buildTarget(company: Company): HTMLElement {
    const root = el('div', 'share-target');
    const heading = el('div', 'share-heading');
    const price = el('div', 'share-price');
    const ledger = el('div', 'share-ledger');
    const progress = el('div', 'share-progress');
    const barWrap = el('div', 'bar');
    const bar = el('i');
    barWrap.appendChild(bar);
    const button = el('button', 'primary', 'Buy share');
    const note = el('div', 'hint');

    button.onclick = () => {
      const result = buyShare(this.state, PLAYER_ID, company.id);
      if (!result.ok && result.reason) {
        logAction(
          this.state,
          getCompany(this.state, PLAYER_ID),
          `Share purchase blocked: ${result.reason}`,
        );
      }
      this.onChange();
    };

    root.appendChild(heading);
    root.appendChild(price);
    root.appendChild(ledger);
    root.appendChild(progress);
    root.appendChild(barWrap);
    root.appendChild(button);
    root.appendChild(note);

    this.views.set(company.id, { root, heading, price, ledger, progress, bar, button, note });
    return root;
  }

  setState(state: GameState): void {
    this.state = state;
  }

  render(): void {
    const player = getCompany(this.state, PLAYER_ID);

    for (const company of this.state.companies) {
      const view = this.views.get(company.id);
      if (!view) continue;
      const self = company.id === PLAYER_ID;

      view.heading.textContent = self ? `${company.name} (defence)` : `${company.name} (attack)`;
      view.root.dataset.self = String(self);

      const quote = quoteShare(this.state, PLAYER_ID, company.id);
      const base = baseSharePrice(this.state, company.id);
      view.price.textContent = money(quote.price);
      view.price.title =
        `Base ${money(base)} = valuation / ${GAME_CONFIG.stocks.sharesPerCompany}, ` +
        `times ${(self ? GAME_CONFIG.stocks.selfPremium : GAME_CONFIG.stocks.hostilePremium).toFixed(
          2,
        )} for each share already held` +
        (quote.forced ? `, times ${GAME_CONFIG.stocks.forcedBuyoutPremium} to prise it off a holder` : '');

      const book = this.state.shares[company.id];
      view.ledger.textContent = '';
      for (const [holder, count] of Object.entries(book)) {
        if (count <= 0) continue;
        const label =
          holder === PUBLIC_HOLDER
            ? 'Float'
            : this.state.companies.find((c) => c.id === holder)?.name ?? holder;
        const chip = el('span', 'chip');
        chip.textContent = `${label} ${count}`;
        chip.dataset.holder = holder;
        view.ledger.appendChild(chip);
      }

      const held = sharesHeld(this.state, PLAYER_ID, company.id);
      const rivalHeld = Math.max(
        0,
        ...this.state.companies
          .filter((c) => c.id !== company.id)
          .map((c) => (c.id === PLAYER_ID ? 0 : sharesHeld(this.state, c.id, company.id))),
      );
      const needed = GAME_CONFIG.stocks.takeoverShares;

      view.progress.textContent = self
        ? `You hold ${held}/${GAME_CONFIG.stocks.sharesPerCompany} · rival holds ${rivalHeld}/${needed} of you`
        : `You hold ${held}/${needed} needed · float ${publicFloat(this.state, company.id)}`;

      const fraction = self ? rivalHeld / needed : held / needed;
      view.bar.style.width = `${Math.min(100, fraction * 100)}%`;
      view.bar.dataset.danger = String(self && rivalHeld >= needed - 1);

      view.button.textContent = self
        ? `Buy back a share · ${money(quote.price)}`
        : `Buy a share · ${money(quote.price)}`;
      view.button.disabled = !quote.available || player.cash < quote.price || this.state.over;

      const reasons: string[] = [];
      if (quote.reason) reasons.push(quote.reason);
      if (quote.available && player.cash < quote.price) reasons.push('not enough cash');
      if (quote.forced && quote.fromHolderId) {
        const from = this.state.companies.find((c) => c.id === quote.fromHolderId);
        reasons.push(`float empty — prised from ${from?.name ?? quote.fromHolderId} at a premium`);
      }
      view.note.textContent = reasons.join(' · ');
    }
  }
}
