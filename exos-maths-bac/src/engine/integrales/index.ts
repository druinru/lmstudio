import { makeRng, type Rng } from "../rng";
import type { Exo, Fiche } from "../types";
import {
  exo_primitive_monome,
  exo_primitive_polynome,
  exo_integrale_definie,
  exo_primitive_condition_initiale,
} from "./polynomes";

export const GENERATEURS: Record<string, (rng: Rng) => Exo> = {
  primitive_monome: exo_primitive_monome,
  primitive_polynome: exo_primitive_polynome,
  integrale_definie: exo_integrale_definie,
  primitive_condition_initiale: exo_primitive_condition_initiale,
};

export const TYPES = Object.keys(GENERATEURS);

export function genererExo(type: string, seed: number): Exo {
  const fn = GENERATEURS[type];
  if (!fn) throw new Error(`Type inconnu: ${type}. Disponibles: ${TYPES.join(", ")}`);
  return fn(makeRng(seed));
}

export function genererFiche({
  types = TYPES,
  n = 4,
  seed = 1,
}: { types?: string[]; n?: number; seed?: number } = {}): Fiche {
  const exos: Exo[] = [];
  for (let i = 0; i < n; i++) {
    const t = types[i % types.length]!;
    exos.push(genererExo(t, (seed + i * 1000) >>> 0));
  }
  return { seed, n, exos };
}
