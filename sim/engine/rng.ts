/**
 * Seeded randomness. Math.random can't be seeded, so a run couldn't be replayed; this can.
 *
 * Generator: sfc32 (Chris Doty-Humphrey's Small Fast Chaotic PRNG, 128-bit state, passes
 * PractRand). Seeds are spread into the state with splitmix32.
 * Each hand gets its own stream: handSeed(runSeed, i). That keeps hand i identical no matter which
 * worker plays it or in what order, which duplicate dealing and parallel runs both rely on.
 */

/** splitmix32 step: a strong 32-bit mixer, used for seeding and hashing. */
export function mix32(x: number): number {
  x = (x + 0x9e3779b9) | 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

/** The seed for hand i of a run. Different (runSeed, i) pairs give unrelated streams. */
export function handSeed(runSeed: number, i: number): number {
  return mix32(mix32(runSeed >>> 0) ^ mix32((i >>> 0) ^ 0x5bd1e995)) >>> 0;
}

const TWO_32 = 0x100000000;
const MAX_INT_RANGE = 1 << 21;

export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: number) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error(`Seed must be a uint32, got ${seed}`);
    this.a = mix32(seed);
    this.b = mix32(this.a);
    this.c = mix32(this.b);
    this.d = 1; // sfc32's counter; any start works
    for (let i = 0; i < 12; i++) this.next(); // warm up so similar seeds diverge
  }

  /** Next uint32. */
  next(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  /**
   * Uniform whole number in [0, n), with no modulo bias. Lemire's multiply-shift method: x·n < 2^53
   * stays exact in a double for n ≤ 2^21, and the slow `%` only runs on the rare rejection path.
   * (A plain `2^32 % n` on every call made shuffling ~15× slower.)
   */
  int(n: number): number {
    if (!(n >= 1 && n <= MAX_INT_RANGE && Number.isInteger(n))) throw new Error(`int(n) needs 1 ≤ n ≤ 2^21, got ${n}`);
    // m = hi·2^32 + lo; dividing by a power of two is exact and much cheaper than a float `%`.
    let m = this.next() * n;
    let hi = Math.floor(m / TWO_32);
    let lo = m - hi * TWO_32;
    if (lo < n) {
      const threshold = (TWO_32 - n) % n; // = 2^32 mod n
      while (lo < threshold) {
        m = this.next() * n;
        hi = Math.floor(m / TWO_32);
        lo = m - hi * TWO_32;
      }
    }
    return hi;
  }

  /** Uniform float in [0, 1). */
  float(): number {
    return this.next() / 0x100000000;
  }

  /**
   * In-place Fisher–Yates shuffle of a deck. Every permutation is equally likely.
   * Typed to Uint8Array on purpose: a generic version was ~20× slower (V8 couldn't specialize it).
   */
  shuffle(deck: Uint8Array): Uint8Array {
    for (let i = deck.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      const t = deck[i];
      deck[i] = deck[j];
      deck[j] = t;
    }
    return deck;
  }
}
