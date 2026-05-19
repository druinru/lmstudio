// Programme officiel de mathématiques — Terminale générale (spécialité)
// Source : BO du 22-1-2019, NOR MENE1901603A (programme entré en vigueur 2020).
// Mathématiques expertes (option) : BO du 25-7-2019 NOR MENE1920163A.

export type BoChapitreMaths = {
  slug: string;
  titre: string;
  domaine: "analyse" | "geometrie" | "algebre" | "probabilites" | "algorithmique" | "logique";
};

export const BO_CHAPITRES_MATHS: BoChapitreMaths[] = [
  // Analyse
  { slug: "suites", titre: "Suites", domaine: "analyse" },
  { slug: "limites-fonctions", titre: "Limites de fonctions", domaine: "analyse" },
  { slug: "continuite", titre: "Continuité", domaine: "analyse" },
  { slug: "derivation", titre: "Dérivation", domaine: "analyse" },
  { slug: "fonctions-convexes", titre: "Fonctions convexes", domaine: "analyse" },
  { slug: "fonction-exponentielle", titre: "Fonction exponentielle", domaine: "analyse" },
  { slug: "fonction-logarithme", titre: "Fonction logarithme népérien", domaine: "analyse" },
  { slug: "primitives-integrales", titre: "Primitives et intégrales", domaine: "analyse" },
  { slug: "equations-differentielles", titre: "Équations différentielles", domaine: "analyse" },
  // Géométrie
  { slug: "geometrie-espace", titre: "Géométrie dans l'espace (vecteurs, droites, plans)", domaine: "geometrie" },
  { slug: "produit-scalaire", titre: "Produit scalaire dans l'espace", domaine: "geometrie" },
  // Probabilités
  { slug: "succession-epreuves", titre: "Succession d'épreuves indépendantes", domaine: "probabilites" },
  { slug: "loi-binomiale", titre: "Loi binomiale", domaine: "probabilites" },
  { slug: "variables-aleatoires", titre: "Sommes de variables aléatoires", domaine: "probabilites" },
  { slug: "concentration-lois-grands-nombres", titre: "Concentration et loi des grands nombres", domaine: "probabilites" },
  // Algorithmique et programmation
  { slug: "algorithmique", titre: "Algorithmique et programmation Python", domaine: "algorithmique" },
];

// Théorèmes nommés qui DOIVENT pouvoir être cités au bac avec leur énoncé canonique
export type TheoremeBo = {
  slug: string;
  nom: string;
  domaine: string;
  enonceCanonique: string; // énoncé en français
  formuleCle?: string;     // formule mathématique principale
};

export const THEOREMES_BO: TheoremeBo[] = [
  {
    slug: "pythagore",
    nom: "Théorème de Pythagore",
    domaine: "geometrie",
    enonceCanonique: "Dans un triangle rectangle, le carré de la longueur de l'hypoténuse est égal à la somme des carrés des longueurs des deux autres côtés.",
    formuleCle: "a^2 + b^2 = c^2",
  },
  {
    slug: "thales",
    nom: "Théorème de Thalès",
    domaine: "geometrie",
    enonceCanonique: "Si deux droites parallèles coupent deux droites sécantes, les longueurs déterminées sur les sécantes sont proportionnelles.",
  },
  {
    slug: "valeurs-intermediaires",
    nom: "Théorème des valeurs intermédiaires",
    domaine: "analyse",
    enonceCanonique: "Si f est continue sur [a, b] et k est un réel compris entre f(a) et f(b), alors il existe au moins un réel c ∈ [a, b] tel que f(c) = k.",
  },
  {
    slug: "fondamental-analyse",
    nom: "Théorème fondamental de l'analyse",
    domaine: "analyse",
    enonceCanonique: "Si f est continue sur [a, b], alors la fonction F(x) = ∫ₐˣ f(t)dt est dérivable et F'(x) = f(x).",
  },
  {
    slug: "limite-comparaison",
    nom: "Théorème de comparaison (limites)",
    domaine: "analyse",
    enonceCanonique: "Si u_n ≤ v_n à partir d'un certain rang et lim u_n = +∞, alors lim v_n = +∞.",
  },
  {
    slug: "convergence-monotone",
    nom: "Théorème de convergence monotone",
    domaine: "analyse",
    enonceCanonique: "Toute suite croissante et majorée converge. Toute suite décroissante et minorée converge.",
  },
  {
    slug: "moivre-laplace",
    nom: "Théorème de Moivre-Laplace",
    domaine: "probabilites",
    enonceCanonique: "Pour une suite (X_n) de variables aléatoires de loi binomiale B(n, p), la loi normalisée converge en loi vers la loi normale N(0,1).",
  },
  {
    slug: "bienayme-tchebychev",
    nom: "Inégalité de Bienaymé-Tchebychev",
    domaine: "probabilites",
    enonceCanonique: "Soit X une variable aléatoire d'espérance μ et de variance σ². Pour tout δ > 0 : P(|X - μ| ≥ δ) ≤ σ²/δ².",
    formuleCle: "P(|X - μ| ≥ δ) ≤ σ²/δ²",
  },
  {
    slug: "rolle",
    nom: "Théorème de Rolle",
    domaine: "analyse",
    enonceCanonique: "Si f est continue sur [a, b], dérivable sur ]a, b[ et f(a) = f(b), alors il existe c ∈ ]a, b[ tel que f'(c) = 0.",
  },
  {
    slug: "accroissements-finis",
    nom: "Théorème des accroissements finis",
    domaine: "analyse",
    enonceCanonique: "Si f est continue sur [a, b] et dérivable sur ]a, b[, il existe c ∈ ]a, b[ tel que f(b) - f(a) = f'(c)(b - a).",
  },
];

function norm(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

export function findChapitreBo(slug: string): BoChapitreMaths | null {
  const q = norm(slug);
  for (const c of BO_CHAPITRES_MATHS) {
    if (norm(c.slug) === q || norm(c.titre).includes(q) || q.includes(norm(c.slug))) return c;
  }
  return null;
}

export function findTheoremeBo(name: string): TheoremeBo | null {
  const q = norm(name);
  for (const t of THEOREMES_BO) {
    if (norm(t.slug) === q || norm(t.nom).includes(q) || q.includes(norm(t.slug))) return t;
  }
  return null;
}

// Sites de référence maths francophones
export const MATHS_PRIORITY_SITES = [
  "fr.wikipedia.org",
  "culture-math.ens.fr",
  "images.math.cnrs.fr",
  "eduscol.education.fr",
  "openclassrooms.com",
  "lelivrescolaire.fr",
  "mathraining.be",
  "mathworld.wolfram.com",
  "wikiversity.org",
  "free-maths.fr",
];

// Sites à fuir : générateurs de devoirs corrigés, agrégateurs sans rigueur
export const MATHS_BLACKLIST = [
  "devoirs-corriges.com",
  "kartable.fr",
  "annabac.com",
  "studyrama.com",
  "superprof.fr",
  "preparer-en-ligne.com",
  "brilliant.org",
  "pinterest.com", "tiktok.com", "youtube.com",
  "facebook.com", "instagram.com",
];
