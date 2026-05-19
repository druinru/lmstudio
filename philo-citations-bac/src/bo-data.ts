// Programme officiel de philosophie — Terminale générale
// Source : arrêté du 19-7-2019, J.O. du 23-7-2019, NOR MENE1921238A
// Single source of truth for what counts as "canonical" at the French bac.

export type BoNotion = {
  slug: string;
  titre: string;
  perspectives: ("existence" | "morale" | "connaissance")[];
};

export const BO_NOTIONS: BoNotion[] = [
  { slug: "art",         titre: "L'art",          perspectives: ["existence"] },
  { slug: "bonheur",     titre: "Le bonheur",     perspectives: ["existence", "morale"] },
  { slug: "conscience",  titre: "La conscience",  perspectives: ["existence", "connaissance"] },
  { slug: "devoir",      titre: "Le devoir",      perspectives: ["morale"] },
  { slug: "etat",        titre: "L'État",         perspectives: ["morale"] },
  { slug: "inconscient", titre: "L'inconscient",  perspectives: ["existence", "connaissance"] },
  { slug: "justice",     titre: "La justice",     perspectives: ["morale"] },
  { slug: "langage",     titre: "Le langage",     perspectives: ["existence", "connaissance"] },
  { slug: "liberte",     titre: "La liberté",     perspectives: ["morale", "existence"] },
  { slug: "nature",      titre: "La nature",      perspectives: ["connaissance"] },
  { slug: "raison",      titre: "La raison",      perspectives: ["connaissance"] },
  { slug: "religion",    titre: "La religion",    perspectives: ["existence", "morale"] },
  { slug: "science",     titre: "La science",     perspectives: ["connaissance"] },
  { slug: "technique",   titre: "La technique",   perspectives: ["existence", "morale"] },
  { slug: "temps",       titre: "Le temps",       perspectives: ["existence", "connaissance"] },
  { slug: "travail",     titre: "Le travail",     perspectives: ["morale", "existence"] },
  { slug: "verite",      titre: "La vérité",      perspectives: ["connaissance"] },
];

// Pseudo-notions communément demandées par les élèves mais ABSENTES du
// programme officiel. À refuser comme sujet de dissertation, à accepter
// comme sous-thème.
export const NON_BO_TOPICS = [
  "desir", "désir", "bien", "beaute", "beauté", "pouvoir", "culture",
  "histoire", "autrui", "sujet", "memoire", "mémoire", "mort", "matiere",
  "matière", "vie", "violence", "perception", "imagination", "erreur",
];

export type Periode = "antiquite_et_moyen_age" | "moderne" | "contemporaine";

export type BoAuteur = {
  nom: string;       // forme courte canonique
  variations: string[]; // formes acceptées (avec/sans initiales, accents…)
  periode: Periode;
};

// ~80 auteurs canoniques. Les variations couvrent les noms tels qu'ils
// apparaissent typiquement dans les éditions / sources web.
export const BO_AUTEURS: BoAuteur[] = [
  // Antiquité et Moyen Âge
  { nom: "Présocratiques", variations: ["presocratiques", "présocratiques", "thalès", "héraclite", "parménide"], periode: "antiquite_et_moyen_age" },
  { nom: "Platon",     variations: ["platon"], periode: "antiquite_et_moyen_age" },
  { nom: "Aristote",   variations: ["aristote"], periode: "antiquite_et_moyen_age" },
  { nom: "Zhuangzi",   variations: ["zhuangzi", "tchouang-tseu"], periode: "antiquite_et_moyen_age" },
  { nom: "Épicure",    variations: ["epicure", "épicure"], periode: "antiquite_et_moyen_age" },
  { nom: "Cicéron",    variations: ["ciceron", "cicéron"], periode: "antiquite_et_moyen_age" },
  { nom: "Lucrèce",    variations: ["lucrece", "lucrèce"], periode: "antiquite_et_moyen_age" },
  { nom: "Sénèque",    variations: ["seneque", "sénèque"], periode: "antiquite_et_moyen_age" },
  { nom: "Épictète",   variations: ["epictete", "épictète"], periode: "antiquite_et_moyen_age" },
  { nom: "Marc Aurèle", variations: ["marc aurele", "marc aurèle"], periode: "antiquite_et_moyen_age" },
  { nom: "Nāgārjuna",  variations: ["nagarjuna", "nāgārjuna"], periode: "antiquite_et_moyen_age" },
  { nom: "Sextus Empiricus", variations: ["sextus empiricus"], periode: "antiquite_et_moyen_age" },
  { nom: "Plotin",     variations: ["plotin"], periode: "antiquite_et_moyen_age" },
  { nom: "Augustin",   variations: ["augustin", "saint augustin"], periode: "antiquite_et_moyen_age" },
  { nom: "Avicenne",   variations: ["avicenne", "ibn sina"], periode: "antiquite_et_moyen_age" },
  { nom: "Anselme",    variations: ["anselme", "anselme de cantorbéry"], periode: "antiquite_et_moyen_age" },
  { nom: "Averroès",   variations: ["averroes", "averroès", "ibn rushd"], periode: "antiquite_et_moyen_age" },
  { nom: "Maïmonide",  variations: ["maimonide", "maïmonide"], periode: "antiquite_et_moyen_age" },
  { nom: "Thomas d'Aquin", variations: ["thomas d'aquin", "saint thomas", "aquin"], periode: "antiquite_et_moyen_age" },
  { nom: "Guillaume d'Occam", variations: ["guillaume d'occam", "occam", "ockham"], periode: "antiquite_et_moyen_age" },

  // Moderne
  { nom: "Machiavel",   variations: ["machiavel", "machiavelli"], periode: "moderne" },
  { nom: "Montaigne",   variations: ["montaigne"], periode: "moderne" },
  { nom: "F. Bacon",    variations: ["bacon", "francis bacon"], periode: "moderne" },
  { nom: "Hobbes",      variations: ["hobbes"], periode: "moderne" },
  { nom: "Descartes",   variations: ["descartes"], periode: "moderne" },
  { nom: "Pascal",      variations: ["pascal", "blaise pascal"], periode: "moderne" },
  { nom: "Locke",       variations: ["locke"], periode: "moderne" },
  { nom: "Spinoza",     variations: ["spinoza"], periode: "moderne" },
  { nom: "Malebranche", variations: ["malebranche"], periode: "moderne" },
  { nom: "Leibniz",     variations: ["leibniz"], periode: "moderne" },
  { nom: "Vico",        variations: ["vico"], periode: "moderne" },
  { nom: "Berkeley",    variations: ["berkeley"], periode: "moderne" },
  { nom: "Montesquieu", variations: ["montesquieu"], periode: "moderne" },
  { nom: "Hume",        variations: ["hume"], periode: "moderne" },
  { nom: "Rousseau",    variations: ["rousseau"], periode: "moderne" },
  { nom: "Diderot",     variations: ["diderot"], periode: "moderne" },
  { nom: "Condillac",   variations: ["condillac"], periode: "moderne" },
  { nom: "A. Smith",    variations: ["smith", "adam smith"], periode: "moderne" },
  { nom: "Kant",        variations: ["kant"], periode: "moderne" },
  { nom: "Bentham",     variations: ["bentham"], periode: "moderne" },

  // Contemporaine
  { nom: "Hegel",       variations: ["hegel"], periode: "contemporaine" },
  { nom: "Schopenhauer", variations: ["schopenhauer"], periode: "contemporaine" },
  { nom: "A. Comte",    variations: ["comte", "auguste comte"], periode: "contemporaine" },
  { nom: "Cournot",     variations: ["cournot"], periode: "contemporaine" },
  { nom: "Feuerbach",   variations: ["feuerbach"], periode: "contemporaine" },
  { nom: "Tocqueville", variations: ["tocqueville"], periode: "contemporaine" },
  { nom: "J.-S. Mill",  variations: ["mill", "john stuart mill", "j.s. mill"], periode: "contemporaine" },
  { nom: "Kierkegaard", variations: ["kierkegaard"], periode: "contemporaine" },
  { nom: "Marx",        variations: ["marx", "karl marx"], periode: "contemporaine" },
  { nom: "Engels",      variations: ["engels"], periode: "contemporaine" },
  { nom: "W. James",    variations: ["james", "william james"], periode: "contemporaine" },
  { nom: "Nietzsche",   variations: ["nietzsche"], periode: "contemporaine" },
  { nom: "Freud",       variations: ["freud", "sigmund freud"], periode: "contemporaine" },
  { nom: "Durkheim",    variations: ["durkheim"], periode: "contemporaine" },
  { nom: "Bergson",     variations: ["bergson"], periode: "contemporaine" },
  { nom: "Husserl",     variations: ["husserl"], periode: "contemporaine" },
  { nom: "M. Weber",    variations: ["weber", "max weber"], periode: "contemporaine" },
  { nom: "Alain",       variations: ["alain"], periode: "contemporaine" },
  { nom: "M. Mauss",    variations: ["mauss", "marcel mauss"], periode: "contemporaine" },
  { nom: "Russell",     variations: ["russell", "bertrand russell"], periode: "contemporaine" },
  { nom: "Jaspers",     variations: ["jaspers"], periode: "contemporaine" },
  { nom: "Bachelard",   variations: ["bachelard"], periode: "contemporaine" },
  { nom: "Heidegger",   variations: ["heidegger"], periode: "contemporaine" },
  { nom: "Wittgenstein", variations: ["wittgenstein"], periode: "contemporaine" },
  { nom: "Benjamin",    variations: ["benjamin", "walter benjamin"], periode: "contemporaine" },
  { nom: "Popper",      variations: ["popper", "karl popper"], periode: "contemporaine" },
  { nom: "Jankélévitch", variations: ["jankelevitch", "jankélévitch"], periode: "contemporaine" },
  { nom: "Jonas",       variations: ["jonas", "hans jonas"], periode: "contemporaine" },
  { nom: "Aron",        variations: ["aron", "raymond aron"], periode: "contemporaine" },
  { nom: "Sartre",      variations: ["sartre"], periode: "contemporaine" },
  { nom: "Arendt",      variations: ["arendt", "hannah arendt"], periode: "contemporaine" },
  { nom: "Levinas",     variations: ["levinas", "lévinas"], periode: "contemporaine" },
  { nom: "Beauvoir",    variations: ["beauvoir", "simone de beauvoir"], periode: "contemporaine" },
  { nom: "Lévi-Strauss", variations: ["levi-strauss", "lévi-strauss"], periode: "contemporaine" },
  { nom: "Merleau-Ponty", variations: ["merleau-ponty", "merleauponty"], periode: "contemporaine" },
  { nom: "S. Weil",     variations: ["weil", "simone weil"], periode: "contemporaine" },
  { nom: "Hersch",      variations: ["hersch", "jeanne hersch"], periode: "contemporaine" },
  { nom: "Ricœur",      variations: ["ricoeur", "ricœur", "paul ricoeur"], periode: "contemporaine" },
  { nom: "Anscombe",    variations: ["anscombe"], periode: "contemporaine" },
  { nom: "Murdoch",     variations: ["murdoch", "iris murdoch"], periode: "contemporaine" },
  { nom: "Rawls",       variations: ["rawls", "john rawls"], periode: "contemporaine" },
  { nom: "Simondon",    variations: ["simondon"], periode: "contemporaine" },
  { nom: "Foucault",    variations: ["foucault", "michel foucault"], periode: "contemporaine" },
  { nom: "Putnam",      variations: ["putnam", "hilary putnam"], periode: "contemporaine" },
];

// Auteurs NON canoniques au programme BO mais souvent demandés. Le wiki
// les autorise en PARAPHRASE seulement, pas en citation verbatim.
export const NON_BO_AUTHORS = [
  "Lacan", "Derrida", "Deleuze", "Habermas", "Rorty", "Searle", "Quine",
  "Davidson", "Nussbaum", "Butler",
];

function norm(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

export function findAuteurBo(query: string): BoAuteur | null {
  const q = norm(query);
  for (const a of BO_AUTEURS) {
    if (a.variations.some((v) => norm(v) === q || norm(v).includes(q) || q.includes(norm(v)))) return a;
  }
  return null;
}

export function isCanonicalBoAuthor(name: string): { canonical: boolean; matched?: BoAuteur; warning?: string } {
  const a = findAuteurBo(name);
  if (a) return { canonical: true, matched: a };
  const q = norm(name);
  for (const n of NON_BO_AUTHORS) {
    if (norm(n) === q || norm(n).includes(q) || q.includes(norm(n))) {
      return {
        canonical: false,
        warning: `${n} n'est PAS dans le programme officiel BO 2019. Utilisation possible en paraphrase ("comme le suggère X"), JAMAIS en citation verbatim entre guillemets pour une dissertation bac.`,
      };
    }
  }
  return { canonical: false, warning: `"${name}" n'est pas reconnu comme auteur canonique BO. Vérifie l'orthographe ou utilise list_bo_authors.` };
}

export function findNotionBo(slug: string): BoNotion | null {
  const q = norm(slug);
  for (const n of BO_NOTIONS) {
    if (norm(n.slug) === q || norm(n.titre) === q) return n;
    // Accepte aussi sans article : 'liberte' matche "la liberté"
    if (norm(n.titre).replace(/^(la |le |l')/, "") === q) return n;
  }
  return null;
}

export function isCanonicalBoNotion(name: string): { canonical: boolean; matched?: BoNotion; warning?: string } {
  const n = findNotionBo(name);
  if (n) return { canonical: true, matched: n };
  const q = norm(name);
  for (const t of NON_BO_TOPICS) {
    if (norm(t) === q || norm(t).includes(q) || q.includes(norm(t))) {
      return {
        canonical: false,
        warning: `"${name}" n'est PAS une des 17 notions canoniques du programme BO 2019. Peut apparaître comme sous-thème mais ne fonde PAS un sujet de tête de dissertation.`,
      };
    }
  }
  return { canonical: false, warning: `"${name}" n'est pas reconnu. Les 17 notions canoniques : ${BO_NOTIONS.map(n => n.titre).join(", ")}.` };
}

// Sources prioritaires pour la philosophie : Wikisource, palimpsestes,
// philolog, etc. Le skin les met en TÊTE de la requête de recherche pour
// favoriser les résultats académiques sur les sites de citations vulgaires.
export const PHILO_PRIORITY_SITES = [
  "fr.wikisource.org",
  "palimpsestes.fr",
  "philolog.fr",
  "apprendrelaphilosophie.com",
  "lapausephilo.fr",
  "philomag.com",
  "philia.online.fr",
  "athena.unige.ch",
  "remacle.org",
  "hyperspinoza.caute.lautre.net",
  "spinozaetnous.org",
];

export const PHILO_BLACKLIST = [
  "babelio.com", "dicocitations.com", "mon-poeme.fr",
  "citation-celebre.com", "evene.lefigaro.fr", "linternaute.fr",
  "abc-citations.com", "citations-francaises.fr",
  "pinterest.com", "tiktok.com", "youtube.com", "facebook.com",
  "instagram.com", "twitter.com", "x.com",
];
