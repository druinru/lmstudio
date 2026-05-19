import type { Rng } from "../rng";
import type { Exo } from "../types";
import {
  frac,
  add,
  sub,
  mul,
  pow,
  cmp,
  toDecimal,
  renderFrac,
  type Fraction,
} from "../fraction";

function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let r = 1;
  for (let i = 0; i < k; i++) {
    r = (r * (n - i)) / (i + 1);
  }
  return r;
}

function P_egal(n: number, k: number, p: Fraction): Fraction {
  const q = sub(frac(1), p);
  return mul(mul(frac(binom(n, k)), pow(p, k)), pow(q, n - k));
}

function P_inferieurOuEgal(n: number, k: number, p: Fraction): Fraction {
  let s = frac(0);
  for (let j = 0; j <= k; j++) s = add(s, P_egal(n, j, p));
  return s;
}

const PS: readonly Fraction[] = [
  frac(1, 2),
  frac(1, 3),
  frac(2, 3),
  frac(1, 4),
  frac(3, 4),
  frac(1, 5),
  frac(2, 5),
  frac(3, 5),
  frac(4, 5),
];

export function exo_proba_exact(rng: Rng): Exo {
  const n = rng.int(5, 12);
  const p = rng.pick(PS);
  const k = rng.int(1, n - 1);
  const proba = P_egal(n, k, p);

  return {
    type: "binom_proba_exact",
    chapitre: "binomiale",
    niveau: "terminale",
    parametres: { n, p, k, proba },
    enonce:
      `Soit $X$ une variable aléatoire suivant la loi binomiale $\\mathcal{B}(${n}, ${renderFrac(p)})$.\n\n` +
      `Calculer $P(X = ${k})$. Donner la valeur exacte puis une valeur approchée à $10^{-4}$ près.`,
    corrige: {
      formule_cle: "P(X = k) = \\binom{n}{k} p^k (1-p)^{n-k}",
      etapes: [
        `On applique la formule $P(X = k) = \\binom{n}{k} p^k (1-p)^{n-k}$.`,
        `$\\binom{${n}}{${k}} = ${binom(n, k)}$.`,
        `$P(X = ${k}) = ${binom(n, k)} \\times \\left(${renderFrac(p)}\\right)^{${k}} \\times \\left(${renderFrac(sub(frac(1), p))}\\right)^{${n - k}} = ${renderFrac(proba)} \\approx ${toDecimal(proba)}$.`,
      ],
      reponse_latex: `P(X = ${k}) = ${renderFrac(proba)} \\approx ${toDecimal(proba)}`,
    },
    reponse: proba,
  };
}

export function exo_proba_au_moins(rng: Rng): Exo {
  const n = rng.int(6, 12);
  const p = rng.pick(PS);
  const k = rng.int(1, Math.min(4, n - 1));
  const P_le = P_inferieurOuEgal(n, k - 1, p);
  const proba = sub(frac(1), P_le);

  return {
    type: "binom_proba_au_moins",
    chapitre: "binomiale",
    niveau: "terminale",
    parametres: { n, p, k, proba },
    enonce:
      `Soit $X$ une variable aléatoire suivant la loi binomiale $\\mathcal{B}(${n}, ${renderFrac(p)})$.\n\n` +
      `Calculer $P(X \\geq ${k})$.`,
    corrige: {
      formule_cle: "P(X \\geq k) = 1 - P(X \\leq k - 1)",
      etapes: [
        `On utilise l'événement complémentaire : $P(X \\geq ${k}) = 1 - P(X \\leq ${k - 1})$.`,
        `$P(X \\leq ${k - 1}) = \\sum_{j=0}^{${k - 1}} \\binom{${n}}{j} p^j (1-p)^{${n}-j} = ${renderFrac(P_le)}$.`,
        `Donc $P(X \\geq ${k}) = 1 - ${renderFrac(P_le)} = ${renderFrac(proba)} \\approx ${toDecimal(proba)}$.`,
      ],
      reponse_latex: `P(X \\geq ${k}) = ${renderFrac(proba)} \\approx ${toDecimal(proba)}`,
      checks: [`P(X \\leq ${k - 1}) = ${renderFrac(P_le)}`],
    },
    reponse: proba,
  };
}

export function exo_esperance_variance(rng: Rng): Exo {
  const n = rng.int(10, 30);
  const p = rng.pick(PS);
  const E = mul(frac(n), p);
  const q = sub(frac(1), p);
  const V = mul(mul(frac(n), p), q);

  return {
    type: "binom_esperance_variance",
    chapitre: "binomiale",
    niveau: "terminale",
    parametres: { n, p, E, V },
    enonce:
      `Soit $X$ une variable aléatoire suivant la loi binomiale $\\mathcal{B}(${n}, ${renderFrac(p)})$.\n\n` +
      `Calculer son espérance $E(X)$ et sa variance $V(X)$.`,
    corrige: {
      formule_cle: "E(X) = np \\quad ; \\quad V(X) = np(1-p)",
      etapes: [
        `Pour une loi binomiale $\\mathcal{B}(n, p)$ : $E(X) = n p$.`,
        `$E(X) = ${n} \\times ${renderFrac(p)} = ${renderFrac(E)}$.`,
        `Et $V(X) = n p (1 - p)$.`,
        `$V(X) = ${n} \\times ${renderFrac(p)} \\times ${renderFrac(q)} = ${renderFrac(V)}$.`,
      ],
      reponse_latex: `E(X) = ${renderFrac(E)},\\ V(X) = ${renderFrac(V)}`,
    },
    reponse: { E, V },
  };
}

export function exo_seuil(rng: Rng): Exo {
  const n = rng.int(10, 20);
  const p = rng.pick(PS);
  const seuil = rng.pick([frac(9, 10), frac(95, 100), frac(99, 100)]);

  let k = 0;
  let cum = frac(0);
  while (k <= n) {
    cum = add(cum, P_egal(n, k, p));
    if (cmp(cum, seuil) >= 0) break;
    k++;
  }

  return {
    type: "binom_seuil",
    chapitre: "binomiale",
    niveau: "terminale",
    parametres: { n, p, seuil, k, cum },
    enonce:
      `Soit $X$ une variable aléatoire suivant la loi binomiale $\\mathcal{B}(${n}, ${renderFrac(p)})$.\n\n` +
      `Déterminer le plus petit entier $k$ tel que $P(X \\leq k) \\geq ${renderFrac(seuil)}$.`,
    corrige: {
      formule_cle: "P(X \\leq k) = \\sum_{j=0}^{k} \\binom{n}{j} p^j (1-p)^{n-j}",
      etapes: [
        `On calcule les valeurs cumulées $P(X \\leq k)$ pour $k = 0, 1, 2, \\dots$ jusqu'à dépasser le seuil $${renderFrac(seuil)}$.`,
        `Le plus petit entier qui convient est $k = ${k}$, avec $P(X \\leq ${k}) = ${renderFrac(cum)} \\approx ${toDecimal(cum)}$.`,
      ],
      reponse_latex: `k = ${k}`,
    },
    reponse: { k, cum },
  };
}
