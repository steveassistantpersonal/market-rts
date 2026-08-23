# TASKS — Implementation order

> Milestones A-E are implemented and their acceptance criteria are asserted by
> `npm run verify`. Criteria that this file states qualitatively are checked
> through an explicitly labelled proxy; see `docs/FINDINGS.md` for the two that
> only pass softly (Milestone D's "early upgrade is not always optimal", and
> Milestone E's match length, which currently tracks a timer rather than the
> economy).

## Milestone A — Harden V0
- [x] Centralize tunable values in `config.ts`.
- [x] Add seeded RNG.
- [x] Remove gameplay use of `Math.random()`.
- [x] Switch to fixed timestep.
- [x] Add slippage-aware batch trades.
- [x] Show seed.
- [x] Add reset-same-seed.
- [x] Add new-seed.
- [x] Store rolling price history.
- [x] Add a small sparkline per commodity.

Acceptance:
- [x] Same seed and no player input gives identical state after equal simulated time.
- [x] Buy 50 costs more than 50 × initial price.
- [x] 1× and 20× produce the same state after equal simulated time.

## Milestone B — Production
- [x] Add company with 3 production slots.
- [x] Add Ore Mine.
- [x] Add Water Pump.
- [x] Add Power Plant.
- [x] Add Metal Works.
- [x] Add Farm.
- [x] Add build cost.
- [x] Add demolish/replace.
- [x] Add continuous recipe processing.
- [x] Add Food/Power passive consumption.
- [x] Auto-buy missing inputs.
- [x] Show building profit/s.
- [x] Show total production and consumption.

Acceptance:
- [x] Metal Works can cross between profitable and unprofitable as market prices move.
- [x] Player cannot efficiently self-produce everything with three slots.
- [x] At least one production pivot is rational during a short play session.

## Milestone C — Bot
- [x] Add second company.
- [x] Give bot same production rules.
- [x] Evaluate margins every ~1 s.
- [x] Fill empty slots.
- [x] Replace only above threshold.
- [x] Sell excess stock.
- [x] Show bot production mix and recent action.

Acceptance:
- [x] Bot actions visibly affect the shared market.
- [x] Different seeds can create different bot openings.
- [x] Bot has no hardcoded “always build X first” sequence.

## Milestone D — HQ progression
- [x] Add HQ level 1–3.
- [x] Slots = 3/5/7.
- [x] Upgrades require cash + Metal.
- [x] Show upgrade cost.

Acceptance:
- [x] Early upgrade is not always optimal.
- [x] Upgrade competes with expansion/trading.

## Milestone E — Shares / victory
- [x] Add company valuation.
- [x] Add 5 shares.
- [x] Founder starts with 2.
- [x] 3 start public.
- [x] Buy own share.
- [x] Buy rival share.
- [x] Implement takeover.
- [x] End game cleanly.

Acceptance:
- [x] Cash has at least three valid uses: economy, upgrade, shares.
- [x] Self-shares can defend against aggression.
- [x] Rival shares punish excessive greed.
- [x] Typical tuned match lasts roughly 8–15 min.

## Milestone F — Debt
- [ ] Add credit auto-buy.
- [ ] Add debt.
- [ ] Add interest.
- [ ] Add valuation penalty.
- [ ] Show debt/assets and current tier.

Acceptance:
- [ ] Some winning lines can temporarily use debt.
- [ ] Excessive debt creates takeover vulnerability.
- [ ] Debt is not immediate loss.

## Milestone G — Economic attacks
- [ ] Add EMP.
- [ ] Add Hijack.
- [ ] Add Rumor/Shortage.
- [ ] Add Security.
- [ ] Add shared cooldown.
- [ ] Add escalating action price.
- [ ] Hide buyer identity where appropriate.

Acceptance:
- [ ] Timing matters.
- [ ] Counterplay exists.
- [ ] Economic play remains primary.

## Milestone H — Simulation lab
- [ ] Add 100× mode.
- [ ] Add bot-vs-bot headless mode.
- [ ] Export match JSON.
- [ ] Track duration.
- [ ] Track price volatility.
- [ ] Track building mix.
- [ ] Track pivots.
- [ ] Track debt.
- [ ] Track share timing.
- [ ] Run ≥100 seeds per major balance revision.

Acceptance:
- [ ] Dominant openings can be identified quantitatively.
- [ ] Dead commodities can be identified.
- [ ] Balance regressions are reproducible.

## Milestone I — Go / no-go
Play at least 20 human-vs-bot games.

Proceed to setting/art only if:
- [ ] market movement is understandable;
- [ ] opportunities are temporary;
- [ ] production pivots are common;
- [ ] opponent actions matter;
- [ ] takeover creates tension;
- [ ] several strategies are viable;
- [ ] the dashboard version is already enjoyable.

Otherwise iterate on mechanics, not presentation.
