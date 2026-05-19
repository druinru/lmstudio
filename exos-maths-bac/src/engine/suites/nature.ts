import type { Rng } from "../rng";
import type { Exo } from "../types";

export function exo_nature_suite(rng: Rng): Exo {
  const estArith = rng.next() < 0.5;
  let termes: number[];
  let raison: number;
  let type: "arithmetique" | "geometrique";
  let justification: string;

  if (estArith) {
    const u0 = rng.int(-5, 15);
    const r = rng.int(-4, 4, { exclude: [0] });
    termes = [u0, u0 + r, u0 + 2 * r, u0 + 3 * r];
    raison = r;
    type = "arithmetique";
    justification =
      `La différence entre termes consécutifs est constante : ` +
      `$u_1 - u_0 = ${termes[1]! - termes[0]!}$, $u_2 - u_1 = ${termes[2]! - termes[1]!}$, ` +
      `$u_3 - u_2 = ${termes[3]! - termes[2]!}$.`;
  } else {
    const u0 = rng.int(1, 4);
    const q = rng.int(2, 4);
    termes = [u0, u0 * q, u0 * q * q, u0 * q * q * q];
    raison = q;
    type = "geometrique";
    justification =
      `Le quotient entre termes consécutifs est constant : ` +
      `$u_1 / u_0 = ${termes[1]! / termes[0]!}$, $u_2 / u_1 = ${termes[2]! / termes[1]!}$, ` +
      `$u_3 / u_2 = ${termes[3]! / termes[2]!}$.`;
  }

  return {
    type: "suite_nature",
    chapitre: "suites_nature",
    niveau: "premiere_terminale",
    parametres: { termes, naturePrevue: type, raison },
    enonce:
      `On considère la suite $(u_n)$ définie par ses premiers termes :\n\n` +
      `$u_0 = ${termes[0]}$, $u_1 = ${termes[1]}$, $u_2 = ${termes[2]}$, $u_3 = ${termes[3]}$.\n\n` +
      `1. Cette suite est-elle arithmétique ? Géométrique ? Justifier.\n` +
      `2. Donner sa raison.`,
    corrige: {
      formule_cle: type === "arithmetique" ? "u_{n+1} - u_n = r" : "u_{n+1} / u_n = q",
      etapes: [
        justification,
        `La suite est donc ${type === "arithmetique" ? "arithmétique" : "géométrique"} de raison ${type === "arithmetique" ? `$r = ${raison}$` : `$q = ${raison}$`}.`,
      ],
      reponse_latex:
        type === "arithmetique"
          ? `\\text{arithmétique},\\ r = ${raison}`
          : `\\text{géométrique},\\ q = ${raison}`,
    },
    reponse: { nature: type, raison },
  };
}
