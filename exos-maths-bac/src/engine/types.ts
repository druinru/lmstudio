// Type commun pour tous les exercices produits par les générateurs.
// La rigueur du typage s'arrête à `parametres` et `reponse` qui restent
// libres par exo — chaque générateur garantit la cohérence de ses champs.

export interface Corrige {
  formule_cle: string;
  etapes: string[];
  reponse_latex: string;
  /** Valeurs LaTeX load-bearing à vérifier dans la sortie du LLM curateur. */
  checks?: string[];
}

export interface Exo {
  type: string;
  chapitre: string;
  niveau: string;
  parametres: Record<string, unknown>;
  enonce: string;
  corrige: Corrige;
  reponse: unknown;
}

export interface Fiche {
  seed: number;
  n: number;
  exos: Exo[];
}

export type Chapitre = "suites" | "derivation" | "binomiale" | "integrales";
