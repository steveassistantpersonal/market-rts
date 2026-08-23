/**
 * Seeded randomness (BUILD_SPEC §19).
 *
 * The generator state is a single uint32 held on GameState, so a state snapshot
 * fully determines every future draw. Math.random() must never appear inside
 * simulation code.
 */

export interface RngHolder {
  rngState: number;
}

/** FNV-1a over the seed string. */
export function hashSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32. */
export function nextUint(holder: RngHolder): number {
  holder.rngState = (holder.rngState + 0x6d2b79f5) >>> 0;
  let t = holder.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

export function nextFloat(holder: RngHolder): number {
  return nextUint(holder) / 4294967296;
}

export function nextRange(holder: RngHolder, min: number, max: number): number {
  return min + (max - min) * nextFloat(holder);
}

/** Box-Muller. Draws two uniforms per call, so call counts stay deterministic. */
export function nextNormal(holder: RngHolder): number {
  let u = nextFloat(holder);
  let v = nextFloat(holder);
  if (u <= Number.EPSILON) u = Number.EPSILON;
  if (v <= Number.EPSILON) v = Number.EPSILON;
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Human-typable seed for the "new seed" control. */
export function randomSeedString(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  // Seed generation itself is outside the simulation, so Math.random is fine here.
  for (let i = 0; i < 6; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}
