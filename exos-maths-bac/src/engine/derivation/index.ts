import { makeRng, type Rng } from "../rng";
import type { Exo, Fiche } from "../types";
import {
  exo_derivee_monome,
  exo_derivee_polynome,
  exo_valeur_derivee,
  exo_tangente,
  exo_points_critiques,
} from "./polynomes";

export const GENERATEURS: Record<string, (rng: Rng) => Exo> = {
  derivee_monome: exo_derivee_monome,
  derivee_polynome: exo_derivee_polynome,
  valeur_derivee: exo_valeur_derivee,
  tangente: exo_tangente,
  points_critiques: exo_points_critiques,
};

export const TYPES = Object.keys(GENERATEURS);

export function genererExo(type: string, seed: number): Exo {
  const fn = GENERATEURS[type];
  if (!fn) throw new Error(`Type inconnu: ${type}. Disponibles: ${TYPES.join(", ")}`);
  return fn(makeRng(seed));
}

export function genererFiche({
  types = TYPES,
  n = 5,
  seed = 1,
}: { types?: string[]; n?: number; seed?: number } = {}): Fiche {
  const exos: Exo[] = [];
  for (let i = 0; i < n; i++) {
    const t = types[i % types.length]!;
    exos.push(genererExo(t, (seed + i * 1000) >>> 0));
  }
  return { seed, n, exos };
}
