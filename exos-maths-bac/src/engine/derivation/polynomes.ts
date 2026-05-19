import type { Rng } from "../rng";
import type { Exo } from "../types";
import { derive, evalPoly, renderPoly, renderMonome, linearFactor, paren, type Poly } from "../poly";

function nonZeroInt(rng: Rng, min: number, max: number): number {
  return rng.int(min, max, { exclude: [0] });
}

function poly_aleatoire(
  rng: Rng,
  deg: number,
  { coefMin = -6, coefMax = 6 }: { coefMin?: number; coefMax?: number } = {},
): Poly {
  const coeffs: Poly = new Array(deg + 1);
  for (let i = 0; i < deg; i++) coeffs[i] = rng.int(coefMin, coefMax);
  coeffs[deg] = nonZeroInt(rng, coefMin, coefMax);
  return coeffs;
}

export function exo_derivee_monome(rng: Rng): Exo {
  const n = rng.int(2, 6);
  const a = nonZeroInt(rng, -8, 8);
  const f: Poly = new Array(n + 1).fill(0);
  f[n] = a;
  const fp = derive(f);

  return {
    type: "derivee_monome",
    chapitre: "derivation",
    niveau: "premiere_terminale",
    parametres: { a, n, f, fp },
    enonce:
      `Soit $f$ la fonction définie sur $\\mathbb{R}$ par $f(x) = ${renderPoly(f)}$.\n\n` +
      `Calculer $f'(x)$.`,
    corrige: {
      formule_cle: "(a\\,x^n)\\,' = n\\,a\\,x^{n-1}",
      etapes: [
        `On applique la règle $\\left(a x^n\\right)' = n\\,a\\,x^{n-1}$.`,
        `Ici $a = ${a}$ et $n = ${n}$, donc $f'(x) = ${n} \\times ${paren(a)} \\times ${n - 1 === 0 ? "1" : n - 1 === 1 ? "x" : `x^{${n - 1}}`} = ${renderPoly(fp)}$.`,
      ],
      reponse_latex: `f'(x) = ${renderPoly(fp)}`,
    },
    reponse: fp,
  };
}

export function exo_derivee_polynome(rng: Rng): Exo {
  const deg = rng.int(3, 4);
  const f = poly_aleatoire(rng, deg);
  const fp = derive(f);

  const termesDerives: string[] = [];
  for (let i = f.length - 1; i >= 1; i--) {
    if (f[i] === 0) continue;
    termesDerives.push(
      `$\\left(${renderMonome(f[i]!, i)}\\right)' = ${renderMonome(i * f[i]!, i - 1)}$`,
    );
  }
  if (f[0] !== 0) termesDerives.push(`$(${f[0]})' = 0$`);

  return {
    type: "derivee_polynome",
    chapitre: "derivation",
    niveau: "premiere_terminale",
    parametres: { f, fp },
    enonce:
      `Soit $f$ la fonction définie sur $\\mathbb{R}$ par $f(x) = ${renderPoly(f)}$.\n\n` +
      `Déterminer $f'(x)$.`,
    corrige: {
      formule_cle: "\\left(\\sum a_i x^i\\right)\\,' = \\sum i\\,a_i\\,x^{i-1}",
      etapes: [
        `On dérive terme par terme. ${termesDerives.join(" ; ")}.`,
        `En sommant : $f'(x) = ${renderPoly(fp)}$.`,
      ],
      reponse_latex: `f'(x) = ${renderPoly(fp)}`,
    },
    reponse: fp,
  };
}

export function exo_valeur_derivee(rng: Rng): Exo {
  const deg = rng.int(2, 3);
  const f = poly_aleatoire(rng, deg);
  const fp = derive(f);
  const a = rng.int(-3, 4);
  const fp_a = evalPoly(fp, a);

  return {
    type: "derivee_valeur",
    chapitre: "derivation",
    niveau: "premiere_terminale",
    parametres: { f, fp, a, fp_a },
    enonce:
      `Soit $f$ la fonction définie sur $\\mathbb{R}$ par $f(x) = ${renderPoly(f)}$.\n\n` +
      `Calculer $f'(${a})$.`,
    corrige: {
      formule_cle: "f\\,'(x) \\text{ puis substitution}",
      etapes: [
        `On dérive : $f'(x) = ${renderPoly(fp)}$.`,
        `On évalue en $x = ${a}$ : $f'(${a}) = ${fp_a}$.`,
      ],
      reponse_latex: `f'(${a}) = ${fp_a}`,
      checks: [`f'(x) = ${renderPoly(fp)}`],
    },
    reponse: fp_a,
  };
}

export function exo_tangente(rng: Rng): Exo {
  const deg = rng.int(2, 3);
  const f = poly_aleatoire(rng, deg);
  const fp = derive(f);
  const a = rng.int(-3, 3);
  const fa = evalPoly(f, a);
  const fp_a = evalPoly(fp, a);
  const pente = fp_a;
  const ordOrig = fa - a * fp_a;
  const tangente: Poly = [ordOrig, pente];

  return {
    type: "derivee_tangente",
    chapitre: "derivation",
    niveau: "premiere_terminale",
    parametres: { f, fp, a, fa, fp_a, tangente },
    enonce:
      `Soit $f$ la fonction définie sur $\\mathbb{R}$ par $f(x) = ${renderPoly(f)}$.\n\n` +
      `Déterminer une équation de la tangente $T$ à la courbe représentative de $f$ au point d'abscisse $a = ${a}$.`,
    corrige: {
      formule_cle: "T : y = f\\,'(a)(x - a) + f(a)",
      etapes: [
        `On calcule $f(${a}) = ${fa}$ et $f'(x) = ${renderPoly(fp)}$, donc $f'(${a}) = ${fp_a}$.`,
        `La tangente en $a = ${a}$ a pour équation $y = f'(${a}) \\times ${linearFactor(a)} + f(${a}) = ${paren(fp_a)} \\times ${linearFactor(a)} + ${fa}$.`,
        `En développant : $y = ${renderPoly(tangente)}$.`,
      ],
      reponse_latex: `T : y = ${renderPoly(tangente)}`,
      checks: [`f(${a}) = ${fa}`, `f'(${a}) = ${fp_a}`],
    },
    reponse: tangente,
  };
}

export function exo_points_critiques(rng: Rng): Exo {
  let r1 = rng.int(-4, 4);
  let r2 = rng.int(-4, 4);
  if (r1 === r2) r2 = r1 + (r1 < 4 ? 1 : -1);
  if (r1 > r2) [r1, r2] = [r2, r1];

  const aFp = nonZeroInt(rng, -3, 3);
  const c = rng.int(-5, 5);
  const f: Poly = [c, 6 * aFp * r1 * r2, -3 * aFp * (r1 + r2), 2 * aFp];
  const fpReel = derive(f);

  return {
    type: "derivee_points_critiques",
    chapitre: "derivation",
    niveau: "premiere_terminale",
    parametres: { f, fpReel, r1, r2 },
    enonce:
      `Soit $f$ la fonction définie sur $\\mathbb{R}$ par $f(x) = ${renderPoly(f)}$.\n\n` +
      `Déterminer les valeurs de $x$ pour lesquelles $f'(x) = 0$.`,
    corrige: {
      formule_cle: "f\\,'(x) = 0",
      etapes: [
        `On dérive : $f'(x) = ${renderPoly(fpReel)}$.`,
        `$f'(x) = 0$ se factorise en $${6 * aFp} \\times ${linearFactor(r1)} \\times ${linearFactor(r2)} = 0$ (vérifiable en développant).`,
        `Les solutions sont $x = ${r1}$ et $x = ${r2}$.`,
      ],
      reponse_latex: `x \\in \\{${r1}\\,;\\, ${r2}\\}`,
    },
    reponse: { racines: [r1, r2] },
  };
}
