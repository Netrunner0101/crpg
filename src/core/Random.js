/**
 * Seedable PRNG (mulberry32). Deterministic randomness makes saves,
 * replays and unit tests reproducible. The whole engine draws from one
 * instance, so `engine.rng.seed` together with the state reproduces a run.
 */
export class Random {
  constructor(seed = Date.now() >>> 0) {
    this.seed = seed >>> 0;
    this.state = this.seed;
  }

  /** Float in [0, 1). */
  next() {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Integer in [min, max] inclusive. */
  int(min, max) {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** Roll a single die with `sides` faces. */
  die(sides) {
    return this.int(1, sides);
  }

  pick(array) {
    return array[Math.floor(this.next() * array.length)];
  }

  /** Pick from [{weight, ...}] honouring weights (default weight 1). */
  weighted(array) {
    const total = array.reduce((s, x) => s + (x.weight ?? 1), 0);
    let r = this.next() * total;
    for (const x of array) {
      r -= x.weight ?? 1;
      if (r < 0) return x;
    }
    return array[array.length - 1];
  }

  toJSON() {
    return { seed: this.seed, state: this.state };
  }

  static fromJSON(data) {
    const r = new Random(data.seed);
    r.state = data.state >>> 0;
    return r;
  }
}
