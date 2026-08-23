import { GAME_CONFIG } from './config';
import { companyValue, getCompany, logAction } from './company';
import type { Company, GameState, ShareLedger } from './types';
import { PUBLIC_HOLDER } from './types';

/**
 * Shares and the takeover victory (BUILD_SPEC §15).
 *
 * The point of this system is to give cash a third destination, so that
 * "economy vs defence vs attack" is a live decision every minute.
 */

export function createShareLedger(companies: Company[]): ShareLedger {
  const ledger: ShareLedger = {};
  const { sharesPerCompany, founderShares } = GAME_CONFIG.stocks;
  for (const c of companies) {
    ledger[c.id] = {
      [PUBLIC_HOLDER]: sharesPerCompany - founderShares,
      [c.id]: founderShares,
    };
  }
  return ledger;
}

export function sharesHeld(state: GameState, holderId: string, targetId: string): number {
  return state.shares[targetId]?.[holderId] ?? 0;
}

export function publicFloat(state: GameState, targetId: string): number {
  return state.shares[targetId]?.[PUBLIC_HOLDER] ?? 0;
}

/** SPEC §15: sharePrice ≈ companyValue / sharesPerCompany, with a floor. */
export function baseSharePrice(state: GameState, targetId: string): number {
  const target = getCompany(state, targetId);
  const value = companyValue(state, target);
  return Math.max(GAME_CONFIG.stocks.minSharePrice, value / GAME_CONFIG.stocks.sharesPerCompany);
}

export interface ShareQuote {
  price: number;
  /** True when the public float is empty and the share must be prised from a holder. */
  forced: boolean;
  /** Holder the share would come from, when forced. */
  fromHolderId: string | null;
  available: boolean;
  reason?: string;
}

function largestOtherHolder(state: GameState, targetId: string, buyerId: string): string | null {
  const book = state.shares[targetId] ?? {};
  let best: string | null = null;
  let bestCount = 0;
  for (const [holder, count] of Object.entries(book)) {
    if (holder === PUBLIC_HOLDER || holder === buyerId) continue;
    if (count > bestCount) {
      best = holder;
      bestCount = count;
    }
  }
  return bestCount > 0 ? best : null;
}

export function quoteShare(state: GameState, buyerId: string, targetId: string): ShareQuote {
  const self = buyerId === targetId;
  const held = sharesHeld(state, buyerId, targetId);
  const {
    sharesPerCompany,
    hostilePremium,
    selfPremium,
    forcedBuyoutPremium,
    hostileUnlockSeconds,
  } = GAME_CONFIG.stocks;

  const base = baseSharePrice(state, targetId);
  const premium = self ? selfPremium : hostilePremium;
  let price = base * Math.pow(premium, held);

  if (held >= sharesPerCompany) {
    return { price, forced: false, fromHolderId: null, available: false, reason: 'holds all shares' };
  }
  if (!self && state.time < hostileUnlockSeconds) {
    const wait = Math.ceil(hostileUnlockSeconds - state.time);
    return { price, forced: false, fromHolderId: null, available: false, reason: `locked ${wait}s` };
  }

  // Settlement delay, so a takeover cannot resolve inside one instant and the
  // target always gets a chance to answer it.
  const buyer = state.companies.find((c) => c.id === buyerId);
  if (buyer) {
    const ready = buyer.lastShareBuyAt + GAME_CONFIG.stocks.purchaseCooldownSeconds;
    if (state.time < ready) {
      const wait = Math.ceil(ready - state.time);
      return { price, forced: false, fromHolderId: null, available: false, reason: `settling ${wait}s` };
    }
  }

  const float = publicFloat(state, targetId);
  if (float > 0) {
    return { price, forced: false, fromHolderId: null, available: true };
  }

  // SPEC §15's deferred "premium final-buyout rule": no float left, so buy off a holder.
  const from = largestOtherHolder(state, targetId, buyerId);
  if (!from) {
    return { price, forced: true, fromHolderId: null, available: false, reason: 'no seller' };
  }
  price *= forcedBuyoutPremium;
  return { price, forced: true, fromHolderId: from, available: true };
}

export interface SharePurchase {
  ok: boolean;
  price: number;
  reason?: string;
  takeover?: boolean;
}

export function buyShare(state: GameState, buyerId: string, targetId: string): SharePurchase {
  const buyer = getCompany(state, buyerId);
  const quote = quoteShare(state, buyerId, targetId);

  if (!quote.available) return { ok: false, price: quote.price, reason: quote.reason };
  if (buyer.cash < quote.price) {
    return { ok: false, price: quote.price, reason: 'insufficient cash' };
  }

  const book = state.shares[targetId];
  buyer.cash -= quote.price;
  buyer.shareSpend += quote.price;
  buyer.lastShareBuyAt = state.time;

  if (quote.forced && quote.fromHolderId) {
    const sellerId = quote.fromHolderId;
    const heldBefore = book[sellerId];
    book[sellerId] -= 1;
    // The prised-out holder is paid; defence converts back into working capital.
    const seller = state.companies.find((c) => c.id === sellerId);
    if (seller) {
      seller.cash += quote.price;
      if (sellerId === targetId) {
        // A treasury share was surrendered, so release its book value.
        const treasuryShares = Math.max(1, heldBefore - GAME_CONFIG.stocks.founderShares);
        seller.treasury = Math.max(0, seller.treasury - seller.treasury / treasuryShares);
      }
    }
  } else {
    book[PUBLIC_HOLDER] -= 1;
  }
  book[buyerId] = (book[buyerId] ?? 0) + 1;
  if (buyerId === targetId) {
    // Buying your own share is a buyback: cash becomes treasury stock rather
    // than leaving the company, so defending does not make you cheaper to buy.
    buyer.treasury += quote.price;
  }

  const target = getCompany(state, targetId);
  const held = book[buyerId];
  const self = buyerId === targetId;

  logAction(
    state,
    buyer,
    self
      ? `Bought own share for $${Math.round(quote.price).toLocaleString('en-US')} (${held}/5)`
      : `Bought ${target.name} share for $${Math.round(quote.price).toLocaleString('en-US')}${
          quote.forced ? ' (forced)' : ''
        } (${held}/5)`,
  );

  if (!self && held >= GAME_CONFIG.stocks.takeoverShares) {
    target.takenOverBy = buyerId;
    state.over = true;
    state.result = {
      winnerId: buyerId,
      loserId: targetId,
      reason: 'takeover',
      time: state.time,
    };
    state.events.push({ time: state.time, text: `${buyer.name} took over ${target.name}` });
    return { ok: true, price: quote.price, takeover: true };
  }

  return { ok: true, price: quote.price };
}

/** How close `holderId` is to controlling `targetId`, as shares held vs shares needed. */
export function takeoverProgress(
  state: GameState,
  holderId: string,
  targetId: string,
): { held: number; needed: number } {
  return {
    held: sharesHeld(state, holderId, targetId),
    needed: GAME_CONFIG.stocks.takeoverShares,
  };
}
