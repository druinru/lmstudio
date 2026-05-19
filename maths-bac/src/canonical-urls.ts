// URLs canoniques pour les théorèmes et notions du bac maths.
// On privilégie Wikipédia FR (article dédié) + culture-math.ens.fr (ENS) +
// éventuellement images.math.cnrs.fr ou eduscol.

export type CanonicalUrlMaths = {
  url: string;
  notes?: string;
};

export const CANONICAL_URLS_MATHS: Record<string, CanonicalUrlMaths> = {
  // ─── Géométrie ─────────────────────────────────────────────────────
  "theoreme/pythagore": {
    url: "https://fr.wikipedia.org/wiki/Th%C3%A9or%C3%A8me_de_Pythagore",
  },
  "theoreme/thales": {
    url: "https://fr.wikipedia.org/wiki/Th%C3%A9or%C3%A8me_de_Thal%C3%A8s",
  },
  "theoreme/al-kashi": {
    url: "https://fr.wikipedia.org/wiki/Th%C3%A9or%C3%A8me_d%27Al-Kashi",
  },

  // ─── Analyse ──────────────────────────────────────────────────────
  "theoreme/valeurs-intermediaires": {
    url: "https://fr.wikipedia.org/wiki/Th%C3%A9or%C3%A8me_des_valeurs_interm%C3%A9diaires",
  },
  "theoreme/rolle": {
    url: "https://fr.wikipedia.org/wiki/Th%C3%A9or%C3%A8me_de_Rolle",
  },
  "theoreme/accroissements-finis": {
    url: "https://fr.wikipedia.org/wiki/Th%C3%A9or%C3%A8me_des_accroissements_finis",
  },
  "theoreme/fondamental-analyse": {
    url: "https://fr.wikipedia.org/wiki/Th%C3%A9or%C3%A8me_fondamental_de_l%27analyse",
  },
  "theoreme/convergence-monotone": {
    url: "https://fr.wikipedia.org/wiki/Th%C3%A9or%C3%A8me_de_la_limite_monotone",
  },
  "theoreme/encadrement": {
    url: "https://fr.wikipedia.org/wiki/Th%C3%A9or%C3%A8me_des_gendarmes",
    notes: "Aussi appelé théorème des gendarmes (lycée), squeeze theorem.",
  },

  // ─── Fonctions / opérateurs ────────────────────────────────────────
  "fonction/exponentielle": {
    url: "https://fr.wikipedia.org/wiki/Fonction_exponentielle",
  },
  "fonction/logarithme-neperien": {
    url: "https://fr.wikipedia.org/wiki/Logarithme_n%C3%A9p%C3%A9rien",
  },
  "fonction/derivee": {
    url: "https://fr.wikipedia.org/wiki/D%C3%A9riv%C3%A9e",
  },
  "fonction/integrale": {
    url: "https://fr.wikipedia.org/wiki/Int%C3%A9grale_(math%C3%A9matiques)",
  },
  "fonction/primitive": {
    url: "https://fr.wikipedia.org/wiki/Primitive",
  },

  // ─── Probabilités ─────────────────────────────────────────────────
  "loi/binomiale": {
    url: "https://fr.wikipedia.org/wiki/Loi_binomiale",
  },
  "loi/normale": {
    url: "https://fr.wikipedia.org/wiki/Loi_normale",
  },
  "theoreme/moivre-laplace": {
    url: "https://fr.wikipedia.org/wiki/Th%C3%A9or%C3%A8me_de_Moivre-Laplace",
  },
  "inegalite/bienayme-tchebychev": {
    url: "https://fr.wikipedia.org/wiki/In%C3%A9galit%C3%A9_de_Bienaym%C3%A9-Tchebychev",
  },
  "theoreme/loi-grands-nombres": {
    url: "https://fr.wikipedia.org/wiki/Loi_des_grands_nombres",
  },

  // ─── Algèbre / arithmétique ───────────────────────────────────────
  "identite/binome-newton": {
    url: "https://fr.wikipedia.org/wiki/Formule_du_bin%C3%B4me_de_Newton",
  },
  "identite/euler": {
    url: "https://fr.wikipedia.org/wiki/Identit%C3%A9_d%27Euler",
    notes: "e^(iπ) + 1 = 0",
  },
};

function slugify(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^(le |la |l'|les |de |du |des )/, "")
    .replace(/[''']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function findCanonicalUrlsMaths(opts: {
  theoremeOuNotion: string;
}): CanonicalUrlMaths[] {
  const q = slugify(opts.theoremeOuNotion);
  if (!q) return [];

  const out: CanonicalUrlMaths[] = [];
  const seen = new Set<string>();

  // Match direct sur "theoreme/pythagore", "fonction/exponentielle", etc.
  for (const key of Object.keys(CANONICAL_URLS_MATHS)) {
    const tail = key.split("/").slice(1).join("-"); // pythagore, valeurs-intermediaires, ...
    if (tail === q || q.includes(tail) || tail.includes(q)) {
      const c = CANONICAL_URLS_MATHS[key];
      if (!seen.has(c.url)) { seen.add(c.url); out.push(c); }
    }
  }
  return out;
}
