import * as suites from "./suites";
import * as derivation from "./derivation";
import * as proba from "./proba";
import * as integrales from "./integrales";
import type { Fiche, Chapitre } from "./types";

export const CHAPITRES: Record<Chapitre, {
  genererFiche: (opts: { n?: number; seed?: number; types?: string[] }) => Fiche;
  TYPES: string[];
}> = {
  suites,
  derivation,
  binomiale: proba,
  integrales,
};

export { curateFiche, type CurateOpts, type CurateFicheResult } from "./curateur/curate";
export type { Exo, Fiche, Chapitre } from "./types";
