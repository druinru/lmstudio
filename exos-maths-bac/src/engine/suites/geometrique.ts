import type { Rng } from "../rng";
import type { Exo } from "../types";

export function exo_terme_general_geom(rng: Rng): Exo {
  const u0 = rng.int(1, 5);
  const q = rng.int(2, 4);
  const n = rng.int(4, 8);
  const qn = q ** n;
  const un = u0 * qn;

  return {
    type: "suite_geom_terme_general",
    chapitre: "suites_geometriques",
    niveau: "premiere_terminale",
    parametres: { u0, q, n, qn, un },
    enonce:
      `Soit $(u_n)$ une suite géométrique de premier terme $u_0 = ${u0}$ et de raison $q = ${q}$.\n\n` +
      `Calculer $u_{${n}}$.`,
    corrige: {
      formule_cle: "u_n = u_0 \\times q^n",
      etapes: [
        `Pour une suite géométrique : $u_n = u_0 \\times q^n$.`,
        `$u_{${n}} = ${u0} \\times ${q}^{${n}} = ${u0} \\times ${qn} = ${un}$.`,
      ],
      reponse_latex: `u_{${n}} = ${un}`,
    },
    reponse: un,
  };
}

export function exo_somme_geom(rng: Rng): Exo {
  const u0 = rng.int(1, 4);
  const q = rng.int(2, 3);
  const n = rng.int(4, 7);
  const qnp1 = q ** (n + 1);
  const S = (u0 * (qnp1 - 1)) / (q - 1);

  return {
    type: "suite_geom_somme",
    chapitre: "suites_geometriques",
    niveau: "premiere_terminale",
    parametres: { u0, q, n, qnp1, S },
    enonce:
      `Soit $(u_n)$ une suite géométrique de premier terme $u_0 = ${u0}$ et de raison $q = ${q}$.\n\n` +
      `Calculer la somme $S = u_0 + u_1 + \\dots + u_{${n}}$.`,
    corrige: {
      formule_cle: "S = u_0 \\times \\dfrac{1 - q^{n+1}}{1 - q}",
      etapes: [
        `La somme des $n+1$ premiers termes d'une suite géométrique de raison $q \\neq 1$ vaut $S = u_0 \\times \\dfrac{1 - q^{n+1}}{1 - q}$.`,
        `Avec $q = ${q}$ et $n = ${n}$ : $q^{n+1} = ${q}^{${n + 1}} = ${qnp1}$.`,
        `$S = ${u0} \\times \\dfrac{1 - ${qnp1}}{1 - ${q}} = ${u0} \\times \\dfrac{${1 - qnp1}}{${1 - q}} = ${u0} \\times ${(qnp1 - 1) / (q - 1)} = ${S}$.`,
      ],
      reponse_latex: `S = ${S}`,
    },
    reponse: S,
  };
}
