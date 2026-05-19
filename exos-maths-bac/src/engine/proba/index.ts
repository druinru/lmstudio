import { makeRng, type Rng } from "../rng";
import type { Exo, Fiche } from "../types";
import {
  exo_proba_exact,
  exo_proba_au_moins,
  exo_esperance_variance,
  exo_seuil,
} from "./binomiale";

export const GENERATEURS: Record<string, (rng: Rng) => Exo> = {
  proba_exact: exo_proba_exact,
  proba_au_moins: exo_proba_au_moins,
  esperance_variance: exo_esperance_variance,
  seuil: exo_seuil,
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
