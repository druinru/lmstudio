// RNG déterministe seedée (mulberry32). Pas de dépendance externe.
// Tout exo paramétrique l'utilise pour rester reproductible.

export interface Rng {
  next: () => number;
  int: (min: number, max: number, opts?: { exclude?: number[] }) => number;
  pick: <T>(arr: readonly T[]) => T;
  seed: number;
}

export function makeRng(seed: number): Rng {
  let state = seed >>> 0;
  if (state === 0) state = 1;

  function next(): number {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function int(min: number, max: number, { exclude = [] }: { exclude?: number[] } = {}): number {
    if (min > max) throw new Error(`rng.int: min=${min} > max=${max}`);
    const set = new Set(exclude);
    for (let safety = 0; safety < 1000; safety++) {
      const v = Math.floor(next() * (max - min + 1)) + min;
      if (!set.has(v)) return v;
    }
    throw new Error(`rng.int: impossible de tirer dans [${min},${max}] hors ${exclude.join(",")}`);
  }

  function pick<T>(arr: readonly T[]): T {
    if (!arr.length) throw new Error("rng.pick: tableau vide");
    return arr[Math.floor(next() * arr.length)]!;
  }

  return { next, int, pick, seed };
}
