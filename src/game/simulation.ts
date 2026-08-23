import { GAME_CONFIG } from './config';
import { applyExternalDemand, recordMarketTelemetry } from './market';
import { runProduction } from './production';
import { runBot } from './ai';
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

  // Order is fixed and part of the contract: production first, so the goods a
  // building makes this tick are on the books before anyone trades them.
  for (const company of state.companies) {
    if (company.takenOverBy) continue;
    runProduction(state, company, dt);
  }

  applyExternalDemand(state, dt);

  for (const company of state.companies) {
    if (company.isBot && !company.takenOverBy) runBot(state, company.id);
  }

  recordMarketTelemetry(state, dt);

  state.time += dt;
  state.tick += 1;

  if (!state.over && state.time >= GAME_CONFIG.simulation.maxMatchSeconds) {
    endOnTime(state);
  }
}

function endOnTime(state: GameState): void {
  // Safety net only. A match reaching this is a balance failure, not a design.
  const alive = state.companies.filter((c) => !c.takenOverBy);
  state.over = true;
  state.result = {
    winnerId: alive.length ? alive[0].id : null,
    loserId: null,
    reason: 'timeLimit',
    time: state.time,
  };
  state.events.push({ time: state.time, text: 'Match hit the time limit' });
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
