import type { Rng } from "../rng";
import type { Exo } from "../types";

function signedTerm(coeff: number, varName = ""): string {
  if (coeff === 0) return "";
  const abs = Math.abs(coeff);
  const sign = coeff > 0 ? " + " : " - ";
  if (varName && abs === 1) return `${sign}${varName}`;
  return `${sign}${abs}${varName}`;
}

function paren(n: number): string {
  return n < 0 ? `(${n})` : String(n);
}

function idx(n: number): string {
  return `u_{${n}}`;
}

export function exo_terme_general_arith(rng: Rng): Exo {
  const u0 = rng.int(-5, 20);
  const r = rng.int(-5, 5, { exclude: [0] });
  const n = rng.int(8, 30);
  const un = u0 + n * r;

  return {
    type: "suite_arith_terme_general",
    chapitre: "suites_arithmetiques",
    niveau: "premiere_terminale",
    parametres: { u0, r, n },
    enonce:
      `Soit $(u_n)$ une suite arithmétique de premier terme $u_0 = ${u0}$ et de raison $r = ${r}$.\n\n` +
      `Calculer $u_{${n}}$.`,
    corrige: {
      formule_cle: "u_n = u_0 + n\\,r",
      etapes: [
        `Pour une suite arithmétique : $u_n = u_0 + n\\,r$.`,
        `$u_{${n}} = ${u0} + ${n} \\times ${paren(r)} = ${u0}${signedTerm(n * r)} = ${un}$.`,
      ],
      reponse_latex: `u_{${n}} = ${un}`,
    },
    reponse: un,
  };
}

export function exo_raison_arith(rng: Rng): Exo {
  const u0 = rng.int(-10, 15);
  const r = rng.int(-5, 5, { exclude: [0] });
  const p = rng.int(3, 8);
  const q = rng.int(p + 4, p + 20);
  const up = u0 + p * r;
  const uq = u0 + q * r;

  return {
    type: "suite_arith_raison",
    chapitre: "suites_arithmetiques",
    niveau: "premiere_terminale",
    parametres: { u0, r, p, q, up, uq },
    enonce:
      `Soit $(u_n)$ une suite arithmétique telle que $${idx(p)} = ${up}$ et $${idx(q)} = ${uq}$.\n\n` +
      `Déterminer la raison $r$ puis le premier terme $u_0$.`,
    corrige: {
      formule_cle: "u_q - u_p = (q-p)\\,r",
      etapes: [
        `On a $u_q - u_p = (q-p)\\,r$, donc $r = \\dfrac{${idx(q)} - ${idx(p)}}{${q} - ${p}} = \\dfrac{${uq} - ${paren(up)}}{${q - p}} = \\dfrac{${uq - up}}{${q - p}} = ${r}$.`,
        `Puis $u_0 = ${idx(p)} - p\\,r = ${up} - ${p} \\times ${paren(r)} = ${up}${signedTerm(-p * r)} = ${u0}$.`,
      ],
      reponse_latex: `r = ${r},\\ u_0 = ${u0}`,
    },
    reponse: { r, u0 },
  };
}

export function exo_somme_arith(rng: Rng): Exo {
  const u0 = rng.int(1, 15);
  const r = rng.int(1, 6);
  const n = rng.int(10, 40);
  const un = u0 + n * r;
  const nbTermes = n + 1;
  const S = (nbTermes * (u0 + un)) / 2;

  return {
    type: "suite_arith_somme",
    chapitre: "suites_arithmetiques",
    niveau: "premiere_terminale",
    parametres: { u0, r, n, un, nbTermes },
    enonce:
      `Soit $(u_n)$ une suite arithmétique de premier terme $u_0 = ${u0}$ et de raison $r = ${r}$.\n\n` +
      `Calculer la somme $S = u_0 + u_1 + \\dots + u_{${n}}$.`,
    corrige: {
      formule_cle:
        "S = \\dfrac{(\\text{nb termes}) \\times (u_{\\text{premier}} + u_{\\text{dernier}})}{2}",
      etapes: [
        `Il y a $${n} - 0 + 1 = ${nbTermes}$ termes dans la somme.`,
        `On a $u_{${n}} = u_0 + ${n} r = ${u0} + ${n} \\times ${r} = ${un}$.`,
        `Donc $S = \\dfrac{${nbTermes} \\times (${u0} + ${un})}{2} = \\dfrac{${nbTermes} \\times ${u0 + un}}{2} = ${S}$.`,
      ],
      reponse_latex: `S = ${S}`,
    },
    reponse: S,
  };
}
