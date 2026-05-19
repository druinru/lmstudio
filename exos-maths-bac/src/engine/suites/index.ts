import { makeRng, type Rng } from "../rng";
import type { Exo, Fiche } from "../types";
import {
  exo_terme_general_arith,
  exo_raison_arith,
  exo_somme_arith,
} from "./arithmetique";
import { exo_terme_general_geom, exo_somme_geom } from "./geometrique";
import { exo_nature_suite } from "./nature";

export const GENERATEURS: Record<string, (rng: Rng) => Exo> = {
  terme_general_arith: exo_terme_general_arith,
  raison_arith: exo_raison_arith,
  somme_arith: exo_somme_arith,
  terme_general_geom: exo_terme_general_geom,
  somme_geom: exo_somme_geom,
  nature: exo_nature_suite,
};

export const TYPES = Object.keys(GENERATEURS);

export function genererExo(type: string, seed: number): Exo {
  const fn = GENERATEURS[type];
  if (!fn) throw new Error(`Type inconnu: ${type}. Disponibles: ${TYPES.join(", ")}`);
  return fn(makeRng(seed));
}

export function genererFiche({
  types = TYPES,
  n = 6,
  seed = 1,
}: { types?: string[]; n?: number; seed?: number } = {}): Fiche {
  const exos: Exo[] = [];
  for (let i = 0; i < n; i++) {
    const t = types[i % types.length]!;
    const exoSeed = (seed + i * 1000) >>> 0;
    exos.push(genererExo(t, exoSeed));
  }
  return { seed, n, exos };
}
