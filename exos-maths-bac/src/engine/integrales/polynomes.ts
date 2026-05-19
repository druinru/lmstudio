import type { Rng } from "../rng";
import type { Exo } from "../types";
import {
  fromInts,
  primitive,
  derive,
  evalAt,
  render,
  type PolyRat,
} from "../polyRat";
import { frac, sub, renderFrac } from "../fraction";

function nonZeroInt(rng: Rng, min: number, max: number): number {
  return rng.int(min, max, { exclude: [0] });
}

export function exo_primitive_monome(rng: Rng): Exo {
  const n = rng.int(2, 5);
  const a = nonZeroInt(rng, -6, 6);
  const f: number[] = new Array(n + 1).fill(0);
  f[n] = a;
  const fRat: PolyRat = fromInts(f);
  const F = primitive(fRat);

  return {
    type: "primitive_monome",
    chapitre: "integrales",
    niveau: "terminale",
    parametres: { a, n },
    enonce:
      `Soit $f$ la fonction définie sur $\\mathbb{R}$ par $f(x) = ${render(fRat)}$.\n\n` +
      `Déterminer une primitive $F$ de $f$ sur $\\mathbb{R}$.`,
    corrige: {
      formule_cle: "\\int a\\,x^n\\,dx = \\dfrac{a}{n+1}\\,x^{n+1} + C",
      etapes: [
        `On applique la règle $\\displaystyle\\int a\\,x^n\\,dx = \\dfrac{a}{n+1}\\,x^{n+1} + C$.`,
        `Ici $a = ${a}$ et $n = ${n}$, donc $F(x) = \\dfrac{${a}}{${n + 1}}\\,x^{${n + 1}} + C$, soit après simplification $F(x) = ${render(F)} + C$.`,
      ],
      reponse_latex: `F(x) = ${render(F)} + C`,
    },
    reponse: F,
  };
}

export function exo_primitive_polynome(rng: Rng): Exo {
  const deg = rng.int(2, 3);
  const coeffsF: number[] = new Array(deg + 1).fill(0);
  for (let i = 0; i <= deg; i++) {
    const c = i === deg ? nonZeroInt(rng, -4, 4) : rng.int(-4, 4);
    coeffsF[i] = c * (i + 1);
  }
  if (coeffsF[deg] === 0) coeffsF[deg] = (deg + 1) * 2;

  const fRat = fromInts(coeffsF);
  const F = primitive(fRat);

  return {
    type: "primitive_polynome",
    chapitre: "integrales",
    niveau: "terminale",
    parametres: { f: coeffsF },
    enonce:
      `Soit $f$ la fonction définie sur $\\mathbb{R}$ par $f(x) = ${render(fRat)}$.\n\n` +
      `Déterminer une primitive $F$ de $f$ sur $\\mathbb{R}$.`,
    corrige: {
      formule_cle: "\\int x^n\\,dx = \\dfrac{x^{n+1}}{n+1} + C",
      etapes: [
        `On intègre terme à terme avec la règle $\\displaystyle\\int x^n\\,dx = \\dfrac{x^{n+1}}{n+1} + C$.`,
        `On obtient $F(x) = ${render(F)} + C$.`,
        `Vérification : $F'(x) = ${render(derive(F))}$, on retrouve bien $f$.`,
      ],
      reponse_latex: `F(x) = ${render(F)} + C`,
    },
    reponse: F,
  };
}

export function exo_integrale_definie(rng: Rng): Exo {
  const deg = rng.int(1, 3);
  const coeffsF: number[] = new Array(deg + 1).fill(0);
  for (let i = 0; i <= deg; i++) {
    const c = i === deg ? nonZeroInt(rng, -3, 3) : rng.int(-3, 3);
    coeffsF[i] = c * (i + 1);
  }
  if (coeffsF[deg] === 0) coeffsF[deg] = (deg + 1) * 2;

  const a = rng.int(-2, 1);
  const b = rng.int(a + 1, a + 4);

  const fRat = fromInts(coeffsF);
  const F = primitive(fRat);
  const Fa = evalAt(F, frac(a));
  const Fb = evalAt(F, frac(b));
  const result = sub(Fb, Fa);

  return {
    type: "integrale_definie",
    chapitre: "integrales",
    niveau: "terminale",
    parametres: { f: coeffsF, a, b },
    enonce:
      `Soit $f$ la fonction définie sur $\\mathbb{R}$ par $f(x) = ${render(fRat)}$.\n\n` +
      `Calculer $\\displaystyle\\int_{${a}}^{${b}} f(x)\\,dx$. Donner la valeur exacte.`,
    corrige: {
      formule_cle: "\\int_a^b f(x)\\,dx = F(b) - F(a)",
      etapes: [
        `On cherche une primitive $F$ de $f$. En intégrant terme à terme, $F(x) = ${render(F)}$.`,
        `On calcule $F(${b}) = ${renderFrac(Fb)}$ et $F(${a}) = ${renderFrac(Fa)}$.`,
        `Donc $\\displaystyle\\int_{${a}}^{${b}} f(x)\\,dx = F(${b}) - F(${a}) = ${renderFrac(Fb)} - ${renderFrac(Fa)} = ${renderFrac(result)}$.`,
      ],
      reponse_latex: `\\displaystyle\\int_{${a}}^{${b}} f(x)\\,dx = ${renderFrac(result)}`,
      checks: [`F(${b}) = ${renderFrac(Fb)}`, `F(${a}) = ${renderFrac(Fa)}`],
    },
    reponse: result,
  };
}

export function exo_primitive_condition_initiale(rng: Rng): Exo {
  const deg = rng.int(1, 2);
  const coeffsF: number[] = new Array(deg + 1).fill(0);
  for (let i = 0; i <= deg; i++) {
    const c = i === deg ? nonZeroInt(rng, -3, 3) : rng.int(-3, 3);
    coeffsF[i] = c * (i + 1);
  }
  if (coeffsF[deg] === 0) coeffsF[deg] = (deg + 1) * 2;

  const x0 = rng.int(-2, 2);
  const y0 = rng.int(-5, 5);

  const fRat = fromInts(coeffsF);
  const F0 = primitive(fRat);
  const F0x0 = evalAt(F0, frac(x0));
  const C = sub(frac(y0), F0x0);
  const F_final = primitive(fRat, C);

  return {
    type: "primitive_condition_initiale",
    chapitre: "integrales",
    niveau: "terminale",
    parametres: { f: coeffsF, x0, y0 },
    enonce:
      `Soit $f$ la fonction définie sur $\\mathbb{R}$ par $f(x) = ${render(fRat)}$.\n\n` +
      `Déterminer la primitive $F$ de $f$ vérifiant $F(${x0}) = ${y0}$.`,
    corrige: {
      formule_cle: "F(x) = F_0(x) + C \\text{ avec } C = y_0 - F_0(x_0)",
      etapes: [
        `On cherche d'abord une primitive $F_0$ sans condition : $F_0(x) = ${render(F0)}$.`,
        `On évalue $F_0(${x0}) = ${renderFrac(F0x0)}$.`,
        `La constante $C$ est déterminée par $F(${x0}) = ${y0}$, soit $C = ${y0} - ${renderFrac(F0x0)} = ${renderFrac(C)}$.`,
        `D'où $F(x) = ${render(F_final)}$.`,
      ],
      reponse_latex: `F(x) = ${render(F_final)}`,
      checks: [`F_0(${x0}) = ${renderFrac(F0x0)}`, `C = ${renderFrac(C)}`],
    },
    reponse: F_final,
  };
}
