import { GAME_CONFIG } from './config';
import { applyExternalDemand, recordMarketTelemetry } from './market';
import { runProduction } from './production';
import { runStandingOrders } from './orders';
import { runBot } from './ai';
import { companyValue } from './company';
import { shuffledIndices } from './rng';
import type { GameState } from './types';

/**
 * Fixed-timestep simulation (BUILD_SPEC §20).
 *
 * Every gameplay system runs inside `step`, so nothing depends on display
 * framerate and every debug speed produces the same state after the same amount
 * of simulated time (AGENT_BRIEF rule 7).
 */

export const TICK = GAME_CONFIG.simulation.tickSeconds;

export function step(state: GameState): void {
  if (state.over) return;

  const dt = TICK;

  // Which company acts first is redrawn every tick. Going first means buying
  // inputs before anyone has moved the price; going last means deciding on
  // fresher numbers. Either way a fixed order is a standing advantage, so it is
  // shuffled from the seeded stream: deterministic, and fair in expectation.
  const order = shuffledIndices(state, state.companies.length);
  const acting = order.map((i) => state.companies[i]).filter((c) => !c.takenOverBy);

  // Phase order within a tick is fixed and part of the contract: production
  // first, so the goods a building makes this tick are on the books before
  // anyone trades them.
  for (const company of acting) runProduction(state, company, dt);

  // Standing orders next, so goods made this tick can leave on the same tick and
  // a player who has automated their selling is not a tick behind the bot.
  // A company with every order switched off does no work here.
  for (const company of acting) runStandingOrders(state, company, dt);

  applyExternalDemand(state, dt);

  for (const company of acting) {
    if (company.isBot) runBot(state, company.id);
  }

  recordMarketTelemetry(state, dt);

  state.time += dt;
  state.tick += 1;

  if (!state.over && state.time >= GAME_CONFIG.simulation.maxMatchSeconds) {
    endOnTime(state);
  }
}

/**
 * The whistle. Two evenly matched companies can legitimately reach the end
 * without either being able to afford a takeover, so the match is decided on
 * valuation instead of running forever.
 *
 * This replaces the opening lock on hostile purchases. That lock set match
 * length almost exactly, which meant the endgame was on a clock rather than
 * earned; a scoreline finish ends the match without deciding when it ends.
 */
function endOnTime(state: GameState): void {
  const alive = state.companies.filter((c) => !c.takenOverBy);
  let winner = alive[0] ?? null;
  for (const company of alive) {
    if (!winner || companyValue(state, company) > companyValue(state, winner)) winner = company;
  }
  state.over = true;
  state.result = {
    winnerId: winner?.id ?? null,
    loserId: null,
    reason: 'timeLimit',
    time: state.time,
  };
  state.events.push({
    time: state.time,
    text: winner ? `${winner.name} led on valuation at the final whistle` : 'Match ended',
  });
}

export function runTicks(state: GameState, ticks: number): void {
  for (let i = 0; i < ticks && !state.over; i++) step(state);
}

export function runSeconds(state: GameState, seconds: number): void {
  runTicks(state, Math.round(seconds / TICK));
}

/**
 * Wall-clock driver. Holds the accumulator so a 20x run performs exactly the
 * same ticks a 1x run does, only sooner.
 */
export class SimulationClock {
  private accumulator = 0;
  /** Guard against a huge dt after a tab stall turning into a freeze. */
  private readonly maxTicksPerFrame = 4000;

  constructor(public state: GameState) {}

  reset(state: GameState): void {
    this.state = state;
    this.accumulator = 0;
  }

  advance(realSeconds: number, speed: number, paused: boolean): number {
    if (paused || this.state.over) return 0;
    this.accumulator += realSeconds * speed;

    let ticks = 0;
    while (this.accumulator >= TICK && ticks < this.maxTicksPerFrame) {
      step(this.state);
      this.accumulator -= TICK;
      ticks++;
      if (this.state.over) {
        this.accumulator = 0;
        break;
      }
    }
    if (ticks >= this.maxTicksPerFrame) this.accumulator = 0;
    return ticks;
  }
}
