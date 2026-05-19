// canonical-urls.ts
//
// Hardcoded mapping (auteur, œuvre, partie) → canonical Wikisource URL.
// These are the works most likely to be cited in a bac philosophy
// dissertation. By fetching one of these directly (in addition to the
// DuckDuckGo search), we guarantee that the most authoritative source is
// always considered for concordance — instead of relying on whatever DDG
// happens to surface.
//
// Each entry was hand-verified by fetching the URL at least once. If
// Wikisource restructures, this table needs maintenance — but Wikisource
// URLs are extremely stable (decades of stability for the canonical texts).
//
// Coverage strategy : focus on the works most frequently quoted in past bac
// subjects (~30 works, across the 17 notions). For works whose canonical
// French translation isn't on Wikisource (e.g. Heidegger Sein und Zeit),
// we leave them out — the regular web search handles those.

export type CanonicalUrl = {
  url: string;
  traducteur: string | null;
  notes?: string;
};

// Keys are `auteur-slug/oeuvre-slug` or `auteur-slug/oeuvre-slug/partie`.
// Lookups can be done at any level of granularity (most specific first).
export const CANONICAL_URLS: Record<string, CanonicalUrl> = {
  // ─── Spinoza ──────────────────────────────────────────────────────
  "spinoza/ethique/partie-i": {
    url: "https://fr.wikisource.org/wiki/%C3%89thique_(Appuhn,_1913)/Premi%C3%A8re_partie_:_De_Dieu",
    traducteur: "Charles Appuhn (1913)",
  },
  "spinoza/ethique/partie-ii": {
    url: "https://fr.wikisource.org/wiki/L%E2%80%99%C3%89thique/Partie_II",
    traducteur: "Saisset (1861)",
  },
  "spinoza/ethique/partie-iii": {
    url: "https://fr.wikisource.org/wiki/L%E2%80%99%C3%89thique/Partie_III",
    traducteur: "Saisset (1861)",
  },
  "spinoza/ethique/partie-iv": {
    url: "https://fr.wikisource.org/wiki/L%E2%80%99%C3%89thique/Partie_IV",
    traducteur: "Saisset (1861)",
  },
  "spinoza/ethique/partie-v": {
    url: "https://fr.wikisource.org/wiki/L%E2%80%99%C3%89thique/Partie_V",
    traducteur: "Saisset (1861)",
  },
  "spinoza/lettre-58": {
    url: "https://hyperspinoza.caute.lautre.net/Lettre-58-Spinoza-a-Schuller",
    traducteur: "Appuhn",
    notes: "Non sur Wikisource ; hyperspinoza est la référence académique. La pierre qui se croit libre.",
  },
  "spinoza/traite-theologico-politique": {
    url: "https://fr.wikisource.org/wiki/Trait%C3%A9_th%C3%A9ologico-politique",
    traducteur: "Saisset",
  },

  // ─── Rousseau ─────────────────────────────────────────────────────
  "rousseau/contrat-social/livre-i-chapitre-1": {
    url: "https://fr.wikisource.org/wiki/Du_contrat_social/%C3%89dition_1762/Livre_I/Chapitre_1",
    traducteur: null,
    notes: "Édition 1762 Marc Michel Rey. Incipit « L'homme est né libre... »",
  },
  "rousseau/contrat-social/livre-i-chapitre-8": {
    url: "https://fr.wikisource.org/wiki/Du_contrat_social/%C3%89dition_1762/Livre_I/Chapitre_8",
    traducteur: null,
    notes: "Liberté civile vs naturelle vs morale.",
  },
  "rousseau/discours-origine-inegalite": {
    url: "https://fr.wikisource.org/wiki/Discours_sur_l%E2%80%99origine_et_les_fondements_de_l%E2%80%99in%C3%A9galit%C3%A9_parmi_les_hommes",
    traducteur: null,
  },
  "rousseau/emile": {
    url: "https://fr.wikisource.org/wiki/%C3%89mile,_ou_De_l%E2%80%99%C3%A9ducation",
    traducteur: null,
  },

  // ─── Kant ─────────────────────────────────────────────────────────
  "kant/lumieres": {
    url: "https://fr.wikisource.org/wiki/M%C3%A9taphysique_des_m%C5%93urs_(trad._Barni)/Tome_I/PERAD/R%C3%A9ponse",
    traducteur: "Jules Barni (1853)",
    notes: "« Sapere aude ». Référencé comme « Qu'est-ce que les Lumières ? ».",
  },
  "kant/fondements-metaphysique-moeurs": {
    url: "https://fr.wikisource.org/wiki/Fondements_de_la_m%C3%A9taphysique_des_m%C5%93urs",
    traducteur: "Victor Delbos",
    notes: "Autonomie de la volonté, impératif catégorique.",
  },
  "kant/critique-raison-pure": {
    url: "https://fr.wikisource.org/wiki/Critique_de_la_raison_pure",
    traducteur: "Barni / Tremesaygues-Pacaud",
  },
  "kant/critique-raison-pratique": {
    url: "https://fr.wikisource.org/wiki/Critique_de_la_raison_pratique",
    traducteur: "Picavet",
  },

  // ─── Descartes ────────────────────────────────────────────────────
  "descartes/discours-methode": {
    url: "https://fr.wikisource.org/wiki/Discours_de_la_m%C3%A9thode_(%C3%A9d._Cousin)",
    traducteur: null,
    notes: "Édition Cousin. Cogito en Partie IV.",
  },
  "descartes/meditations-metaphysiques": {
    url: "https://fr.wikisource.org/wiki/M%C3%A9ditations_M%C3%A9taphysiques",
    traducteur: "Duc de Luynes (1647)",
  },
  "descartes/principes-de-la-philosophie": {
    url: "https://fr.wikisource.org/wiki/Principes_de_la_philosophie",
    traducteur: "Picot",
  },
  "descartes/passions-de-l-ame": {
    url: "https://fr.wikisource.org/wiki/Les_Passions_de_l%E2%80%99%C3%A2me",
    traducteur: null,
  },

  // ─── Sartre ───────────────────────────────────────────────────────
  // L'EH et L'EN ne sont PAS sur Wikisource (sous droits d'auteur). On
  // pointe sur les meilleures sources académiques disponibles.
  "sartre/existentialisme-humanisme": {
    url: "https://apprendrelaphilosophie.com/sartre-lhomme-est-condamne-a-etre-libre/",
    traducteur: null,
    notes: "Sous droits ; pas sur Wikisource. Source secondaire académique.",
  },

  // ─── Épictète ─────────────────────────────────────────────────────
  "epictete/manuel": {
    url: "https://fr.wikisource.org/wiki/Manuel_d%E2%80%99%C3%89pict%C3%A8te_(trad._Guyau)/Manuel",
    traducteur: "Jean-Marie Guyau (1875)",
    notes: "« Ce qui dépend de nous » au §I.",
  },

  // ─── Aristote ─────────────────────────────────────────────────────
  "aristote/ethique-a-nicomaque": {
    url: "https://remacle.org/bloodwolf/philosophes/Aristote/nicom1.htm",
    traducteur: "Voilquin / Tricot",
    notes: "Pas sur Wikisource fr ; Remacle.org est la ref académique.",
  },
  "aristote/politique": {
    url: "https://remacle.org/bloodwolf/philosophes/Aristote/politique1.htm",
    traducteur: "Thurot",
  },

  // ─── Platon ───────────────────────────────────────────────────────
  "platon/republique": {
    url: "https://fr.wikisource.org/wiki/La_R%C3%A9publique_(trad._Cousin)",
    traducteur: "Victor Cousin",
  },
  "platon/gorgias": {
    url: "https://fr.wikisource.org/wiki/Gorgias_(trad._Cousin)",
    traducteur: "Cousin",
  },
  "platon/menon": {
    url: "https://fr.wikisource.org/wiki/M%C3%A9non_(trad._Cousin)",
    traducteur: "Cousin",
  },
  "platon/phedon": {
    url: "https://fr.wikisource.org/wiki/Ph%C3%A9don_(trad._Cousin)",
    traducteur: "Cousin",
  },

  // ─── Hobbes ───────────────────────────────────────────────────────
  "hobbes/leviathan": {
    url: "http://www.catallaxia.free.fr/Hobbes%20-%20leviathan.pdf",
    traducteur: "Tricaud",
    notes: "PDF académique. Wikisource fr n'a pas de version complète.",
  },

  // ─── Locke ────────────────────────────────────────────────────────
  "locke/second-traite-du-gouvernement-civil": {
    url: "https://fr.wikisource.org/wiki/Du_gouvernement_civil",
    traducteur: "Mazel",
  },

  // ─── Mill ─────────────────────────────────────────────────────────
  "mill/de-la-liberte": {
    url: "https://fr.wikisource.org/wiki/De_la_libert%C3%A9",
    traducteur: "Dupond-White (1860)",
    notes: "Chapitre I = harm principle.",
  },

  // ─── Tocqueville ──────────────────────────────────────────────────
  "tocqueville/democratie-en-amerique": {
    url: "https://fr.wikisource.org/wiki/De_la_d%C3%A9mocratie_en_Am%C3%A9rique",
    traducteur: null,
  },

  // ─── Bergson ──────────────────────────────────────────────────────
  "bergson/essai-donnees-immediates-conscience": {
    url: "https://fr.wikisource.org/wiki/Essai_sur_les_donn%C3%A9es_imm%C3%A9diates_de_la_conscience/Chapitre_III",
    traducteur: null,
    notes: "Chapitre III : liberté comme expression du moi profond.",
  },

  // ─── Hegel ────────────────────────────────────────────────────────
  "hegel/principes-philo-droit": {
    url: "http://philotextes.info/spip/IMG/pdf/hegel_-_principes_de_la_philosophie_du_droit.pdf",
    traducteur: "Kervegan",
    notes: "PDF académique. Wikisource n'a pas de version complète.",
  },
  "hegel/phenomenologie-de-l-esprit": {
    url: "http://classiques.uqac.ca/classiques/hegel_george_wilhelm_friedrich/phenomeno_esprit/phenomeno_esprit.html",
    traducteur: "Hyppolite",
    notes: "Classiques UQAC, ref académique. Dialectique maître-esclave.",
  },

  // ─── Pascal ───────────────────────────────────────────────────────
  "pascal/pensees": {
    url: "https://fr.wikisource.org/wiki/Pens%C3%A9es_(Pascal)",
    traducteur: null,
  },

  // ─── Nietzsche ────────────────────────────────────────────────────
  "nietzsche/genealogie-de-la-morale": {
    url: "https://fr.wikisource.org/wiki/La_G%C3%A9n%C3%A9alogie_de_la_morale",
    traducteur: "Albert",
  },
  "nietzsche/par-dela-bien-mal": {
    url: "https://fr.wikisource.org/wiki/Par-del%C3%A0_le_bien_et_le_mal",
    traducteur: "Albert",
  },

  // ─── Freud ────────────────────────────────────────────────────────
  "freud/introduction-a-la-psychanalyse": {
    url: "http://classiques.uqac.ca/classiques/freud_sigmund/introduction_psychanalyse/introduction_psychanalyse.html",
    traducteur: "Jankélévitch",
    notes: "Classiques UQAC.",
  },

  // ─── Marx ─────────────────────────────────────────────────────────
  "marx/manuscrits-1844": {
    url: "https://www.marxists.org/francais/marx/works/1844/00/index.htm",
    traducteur: "Bottigelli",
    notes: "Marxists Internet Archive. Aliénation du travail.",
  },
  "marx/ideologie-allemande": {
    url: "https://www.marxists.org/francais/marx/works/1845/00/feuerbach.htm",
    traducteur: "Badia",
  },
  "marx/manifeste": {
    url: "https://fr.wikisource.org/wiki/Le_Manifeste_du_parti_communiste",
    traducteur: "Laura Lafargue",
  },

  // ─── Augustin ─────────────────────────────────────────────────────
  "augustin/confessions": {
    url: "https://fr.wikisource.org/wiki/Confessions_(Augustin)",
    traducteur: "Arnauld d'Andilly",
  },

  // ─── Bachelard ────────────────────────────────────────────────────
  "bachelard/nouvel-esprit-scientifique": {
    url: "http://classiques.uqac.ca/classiques/bachelard_gaston/nouvel_esprit_scientifique/nouvel_esprit.html",
    traducteur: null,
    notes: "Classiques UQAC.",
  },

  // ─── Alain ────────────────────────────────────────────────────────
  "alain/propos-sur-le-bonheur": {
    url: "http://classiques.uqac.ca/classiques/Alain/propos_sur_bonheur/propos_sur_le_bonheur.html",
    traducteur: null,
  },
};

// Slug helper : transforme un nom d'auteur / titre d'œuvre en clé canonique
function slugify(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^(la |le |l'|les |de |du |des )/, "")
    .replace(/[''']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Cherche dans la table une URL canonique pour (auteur, œuvre, partie).
 * Procède en plusieurs essais, du plus spécifique au plus général.
 */
export function findCanonicalUrls(opts: {
  auteur: string;
  oeuvre?: string;
  partie?: string;
}): CanonicalUrl[] {
  const auteurKey = slugify(opts.auteur);
  if (!auteurKey) return [];

  const out: CanonicalUrl[] = [];
  const seen = new Set<string>();

  function add(key: string) {
    const c = CANONICAL_URLS[key];
    if (c && !seen.has(c.url)) {
      seen.add(c.url);
      out.push(c);
    }
  }

  // 1. Match exact auteur/oeuvre/partie
  if (opts.oeuvre && opts.partie) {
    const k = `${auteurKey}/${slugify(opts.oeuvre)}/${slugify(opts.partie)}`;
    add(k);
  }

  // 2. Match auteur/oeuvre
  if (opts.oeuvre) {
    const k = `${auteurKey}/${slugify(opts.oeuvre)}`;
    add(k);
  }

  // 3. Toutes les entrées dont la clé commence par "auteur/"
  for (const key of Object.keys(CANONICAL_URLS)) {
    if (key.startsWith(auteurKey + "/")) add(key);
  }

  return out;
}

export function countCanonicalEntries(): number {
  return Object.keys(CANONICAL_URLS).length;
}
