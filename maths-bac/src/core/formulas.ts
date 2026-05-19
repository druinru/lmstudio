// formulas.ts
//
// Extraction et vérification de formules mathématiques et physiques.
//
// Contrairement au texte (citations entre guillemets), une formule a une
// existence sémantique : E=mc², E = m·c², E=m \cdot c^2 sont identiques. La
// concordance multi-source doit donc s'appuyer sur une NORMALISATION et pas
// sur une comparaison textuelle directe.
//
// Stratégie MVP (pragmatique, pas un vrai CAS) :
//   1. Détecter les blocs LaTeX et les formules Unicode courantes ;
//   2. Normaliser : suppression espaces, mapping notations équivalentes ;
//   3. Comparer les formes normalisées (équivalence stricte + tolérance Levenshtein).
//
// Limites assumées : on ne fait PAS d'équivalence algébrique réelle
// (a+b vs b+a n'est pas reconnu équivalent en string). Pour les théorèmes
// canoniques, la notation est suffisamment stable pour que ça marche.

import { levenshteinNorm } from "./verify";

export type Formula = {
  raw: string;
  normalized: string;
  source: "latex-dollar" | "latex-paren" | "latex-bracket" | "unicode";
  index: number;
};

// ─── Patterns d'extraction ───────────────────────────────────────────

const LATEX_PATTERNS: { re: RegExp; source: Formula["source"] }[] = [
  { re: /\$\$\s*([^$]{2,200})\s*\$\$/g, source: "latex-dollar" },
  { re: /\$([^$\n]{2,150}[a-zA-Z=+\-*/^_{}()][^$\n]{0,150})\$/g, source: "latex-dollar" },
  { re: /\\\(\s*([^)]{2,200})\s*\\\)/g, source: "latex-paren" },
  { re: /\\\[\s*([^\]]{2,300})\s*\\\]/g, source: "latex-bracket" },
];

// Note : pas de \b en fin de regex parce que les exposants Unicode (², ³…)
// ne sont pas \w et casseraient la boundary. On termine sur un lookahead :
// fin de chaîne, ou caractère qui n'est PAS dans la classe formule.
const UNICODE_FORMULA_RE = /\b([A-Za-zα-ωΑ-Ω][A-Za-zα-ωΑ-Ω_]{0,5}\s*=\s*[A-Za-zα-ωΑ-Ω0-9.,·²³⁴⁵⁶⁷⁸⁹⁰¹+\-*/() ]{2,80})(?=$|[^A-Za-zα-ωΑ-Ω0-9.,·²³⁴⁵⁶⁷⁸⁹⁰¹+\-*/() ])/g;

// ─── Normalisation ──────────────────────────────────────────────────

const SUPERSCRIPT_MAP: Record<string, string> = {
  "⁰": "^0", "¹": "^1", "²": "^2", "³": "^3", "⁴": "^4",
  "⁵": "^5", "⁶": "^6", "⁷": "^7", "⁸": "^8", "⁹": "^9",
  "ⁿ": "^n",
};
const SUBSCRIPT_MAP: Record<string, string> = {
  "₀": "_0", "₁": "_1", "₂": "_2", "₃": "_3", "₄": "_4",
  "₅": "_5", "₆": "_6", "₇": "_7", "₈": "_8", "₉": "_9",
};
const GREEK_MAP: Record<string, string> = {
  "α": "alpha", "β": "beta", "γ": "gamma", "δ": "delta", "ε": "epsilon",
  "ζ": "zeta", "η": "eta", "θ": "theta", "ι": "iota", "κ": "kappa",
  "λ": "lambda", "μ": "mu", "ν": "nu", "ξ": "xi", "ο": "omicron",
  "π": "pi", "ρ": "rho", "σ": "sigma", "τ": "tau", "υ": "upsilon",
  "φ": "phi", "χ": "chi", "ψ": "psi", "ω": "omega",
  "Α": "Alpha", "Β": "Beta", "Γ": "Gamma", "Δ": "Delta", "Ε": "Epsilon",
  "Θ": "Theta", "Λ": "Lambda", "Π": "Pi", "Σ": "Sigma", "Φ": "Phi",
  "Ψ": "Psi", "Ω": "Omega",
};

export function normalizeFormula(input: string): string {
  let s = input;
  s = s.replace(/^\$\$|\$\$$/g, "").replace(/^\$|\$$/g, "");
  s = s.replace(/^\\\(|\\\)$/g, "").replace(/^\\\[|\\\]$/g, "");
  for (const [u, a] of Object.entries(SUPERSCRIPT_MAP)) s = s.split(u).join(a);
  for (const [u, a] of Object.entries(SUBSCRIPT_MAP)) s = s.split(u).join(a);
  for (const [u, a] of Object.entries(GREEK_MAP)) s = s.split(u).join(a);
  s = s
    .replace(/\\cdot\b/g, "*")
    .replace(/\\times\b/g, "*")
    .replace(/\\div\b/g, "/")
    .replace(/\\pm\b/g, "+-")
    .replace(/\\sqrt\s*\{([^}]+)\}/g, "sqrt($1)")
    .replace(/\\frac\s*\{([^}]+)\}\s*\{([^}]+)\}/g, "($1)/($2)")
    .replace(/\\(left|right)\b/g, "")
    .replace(/\\(sin|cos|tan|ln|log)\b/g, "$1")
    .replace(/\\(alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|omicron|pi|rho|sigma|tau|upsilon|phi|chi|psi|omega)\b/gi, "$1")
    .replace(/\\,|\\;|\\:|\\!/g, "")
    .replace(/\\\\/g, "");
  s = s.replace(/\\(mathbf|mathrm|mathit|text|textbf|textit)\s*\{([^}]+)\}/g, "$2");
  s = s.replace(/·/g, "*").replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-");
  s = s.replace(/\s+/g, "");
  s = s.replace(/\{([^{}]*)\}/g, "$1");
  s = s.replace(/(sin|cos|tan|ln|log|sqrt)/gi, (m) => m.toLowerCase());

  // On marque les noms de fonctions/constantes connus avec un préfixe spécial
  // pour que la normalisation par pattern de variables ne les abstraie pas.
  // (pi, e mathématique, sin, cos…)
  // En pratique, comme normalizeFormulaPattern travaille sur la sortie de
  // normalizeFormula, on n'a pas besoin de marquage tant que le pattern
  // sait reconnaître les keywords.

  // Multiplication implicite vs explicite : on canonicalise SANS le *.
  // « E=m*c^2 », « E = m \cdot c^2 », « E=mc² » deviennent tous « E=mc^2 ».
  // Limite assumée : « ab » et « a*b » deviennent identiques. Pour les
  // formules scolaires (variables mono-caractère), c'est acceptable.
  s = s.replace(/\*/g, "");

  // Trim ponctuation parasite collée à la fin (parenthèses orphelines,
  // virgules, points). On vérifie que les parenthèses sont équilibrées.
  while (s.length > 0) {
    const last = s[s.length - 1];
    if (last === "." || last === "," || last === ";" || last === ":") {
      s = s.slice(0, -1);
      continue;
    }
    if (last === ")") {
      const opens = (s.match(/\(/g) || []).length;
      const closes = (s.match(/\)/g) || []).length;
      if (closes > opens) { s = s.slice(0, -1); continue; }
    }
    break;
  }

  return s;
}

// ─── Normalisation par pattern (abstraction de variables) ──────────
//
// Transforme une formule normalisée en un PATTERN où les noms de variables
// sont remplacés par des placeholders V1, V2, V3... selon l'ordre
// d'apparition. Permet de matcher des formules sémantiquement identiques
// avec des notations différentes :
//
//   « a^2+b^2=c^2 »            → « V1^2+V2^2=V3^2 »
//   « AB^2+CA^2=BC^2 »         → « V1^2+V2^2=V3^2 » (matchant !)
//   « x^2+y^2=z^2 »            → « V1^2+V2^2=V3^2 » (matchant !)
//   « E=mc^2 »                 → « V1=V2V3^2 »
//   « F=ma »                   → « V1=V2V3 »
//
// Les keywords mathématiques (sin, cos, tan, ln, log, sqrt, pi, e, infty…)
// NE sont PAS abstraits : ils gardent leur identité.

const PRESERVED_TOKENS = new Set([
  "sin", "cos", "tan", "ln", "log", "sqrt",
  "pi", "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta",
  "theta", "iota", "kappa", "lambda", "mu", "nu", "xi", "omicron",
  "rho", "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega",
  "Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Theta", "Lambda",
  "Pi", "Sigma", "Phi", "Psi", "Omega",
  "infty", "inf",
]);

/**
 * Tokenise une formule normalisée en :
 *   - keywords mathématiques (sin, pi, etc.) → préservés
 *   - séquences de lettres (a, b, AB, theta, x_1) → variables abstractables
 *   - nombres
 *   - opérateurs / ponctuation
 */
function tokenizeFormula(s: string): { type: "var" | "keyword" | "num" | "op"; value: string }[] {
  const out: { type: "var" | "keyword" | "num" | "op"; value: string }[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    // Séquence de lettres (potentiellement variable ou keyword)
    if (/[a-zA-Z]/.test(c)) {
      let j = i + 1;
      while (j < s.length && /[a-zA-Z]/.test(s[j])) j++;
      const word = s.slice(i, j);

      // Cas 1 : keyword complet (sin, cos, pi, alpha, theta...)
      if (PRESERVED_TOKENS.has(word)) {
        out.push({ type: "keyword", value: word });
        i = j;
        continue;
      }

      // Cas 2 : préfixe keyword + suite (ex : « cosx » → cos + x, « pir » → pi + r)
      let prefixHandled = false;
      for (let k = word.length - 1; k >= 2; k--) {
        const prefix = word.slice(0, k);
        if (PRESERVED_TOKENS.has(prefix)) {
          out.push({ type: "keyword", value: prefix });
          // Reste : tokenisation récursive
          for (const ch of word.slice(k)) out.push({ type: "var", value: ch });
          prefixHandled = true;
          break;
        }
      }
      if (prefixHandled) { i = j; continue; }

      // Cas 3 : convention scolaire
      //   - séquence entièrement MINUSCULE (mc, ab, xy) → multiplication
      //     implicite, on split en variables individuelles (1 lettre chacune).
      //   - séquence avec MAJUSCULE (AB, BC, x_1, theta_2) → nom unique
      //     (segments géométriques, indices…).
      if (/^[a-z]+$/.test(word)) {
        for (const ch of word) out.push({ type: "var", value: ch });
      } else {
        out.push({ type: "var", value: word });
      }
      i = j;
      continue;
    }
    // Nombre
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      out.push({ type: "num", value: s.slice(i, j) });
      i = j;
      continue;
    }
    // Opérateur / ponctuation
    out.push({ type: "op", value: c });
    i++;
  }
  return out;
}

export function normalizeFormulaPattern(normalizedFormula: string): string {
  const tokens = tokenizeFormula(normalizedFormula);
  const varMap = new Map<string, string>();
  let nextId = 1;
  const out: string[] = [];
  for (const t of tokens) {
    if (t.type === "var") {
      let placeholder = varMap.get(t.value);
      if (!placeholder) {
        placeholder = `V${nextId++}`;
        varMap.set(t.value, placeholder);
      }
      out.push(placeholder);
    } else {
      out.push(t.value);
    }
  }
  return out.join("");
}

// ─── Extraction ─────────────────────────────────────────────────────

export function extractFormulas(text: string, opts: { minLength?: number; maxLength?: number } = {}): Formula[] {
  const minLen = opts.minLength ?? 3;
  const maxLen = opts.maxLength ?? 300;
  const out: Formula[] = [];

  for (const { re, source } of LATEX_PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const raw = m[1].trim();
      if (raw.length < minLen || raw.length > maxLen) continue;
      const normalized = normalizeFormula(raw);
      if (normalized.length < minLen) continue;
      out.push({ raw, normalized, source, index: m.index });
    }
  }

  UNICODE_FORMULA_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = UNICODE_FORMULA_RE.exec(text)) !== null) {
    const raw = m[1].trim();
    if (raw.length < minLen || raw.length > maxLen) continue;
    if (!/[=+\-*/^²³⁴⁵⁶⁷⁸⁹]/.test(raw)) continue;
    const normalized = normalizeFormula(raw);
    if (normalized.length < minLen) continue;
    if (out.some((f) => f.normalized === normalized)) continue;
    out.push({ raw, normalized, source: "unicode", index: m.index });
  }

  const seen = new Set<string>();
  return out.filter((f) => {
    if (seen.has(f.normalized)) return false;
    seen.add(f.normalized);
    return true;
  }).sort((a, b) => a.index - b.index);
}

// ─── Concordance ────────────────────────────────────────────────────

export type FormulaConcordanceResult = {
  ok: boolean;
  reason?: string;
  matchedHosts: string[];
  matchedSources: { url: string; matchedFormula: string }[];
};

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}

export function verifyFormulaConcordance(opts: {
  formula: string;
  sources: { url: string; text: string }[];
  minSources: number;
  fuzzyTolerance?: number;
}): FormulaConcordanceResult {
  const targetNorm = normalizeFormula(opts.formula);
  if (targetNorm.length < 3) {
    return { ok: false, reason: "Formule trop courte après normalisation.", matchedHosts: [], matchedSources: [] };
  }
  const tol = opts.fuzzyTolerance ?? 0.05;
  const matched: { url: string; host: string; matchedFormula: string }[] = [];

  const targetPattern = normalizeFormulaPattern(targetNorm);

  for (const s of opts.sources) {
    const formulas = extractFormulas(s.text);
    // 1. Match strict (texte normalisé identique)
    const strict = formulas.find((f) => f.normalized === targetNorm);
    if (strict) {
      matched.push({ url: s.url, host: hostOf(s.url), matchedFormula: strict.raw });
      continue;
    }
    // 2. Match substring (variable nommée d'un côté, pas de l'autre)
    const substr = formulas.find((f) =>
      (f.normalized.length >= targetNorm.length && f.normalized.includes(targetNorm)) ||
      (targetNorm.length >= f.normalized.length && targetNorm.includes(f.normalized))
    );
    if (substr) {
      matched.push({ url: s.url, host: hostOf(s.url), matchedFormula: substr.raw });
      continue;
    }
    // 3. Match par pattern de variables abstraites
    //    « a^2+b^2=c^2 » ≡ « AB^2+CA^2=BC^2 » ≡ « x^2+y^2=z^2 »
    //    → tous donnent le pattern « V1^2+V2^2=V3^2 »
    const patternMatch = formulas.find((f) => {
      const fPattern = normalizeFormulaPattern(f.normalized);
      return fPattern === targetPattern && fPattern.length >= 5;
    });
    if (patternMatch) {
      matched.push({ url: s.url, host: hostOf(s.url), matchedFormula: patternMatch.raw });
      continue;
    }
    // 4. Match fuzzy Levenshtein
    const fuzzy = formulas.find((f) => levenshteinNorm(f.normalized, targetNorm) <= tol);
    if (fuzzy) {
      matched.push({ url: s.url, host: hostOf(s.url), matchedFormula: fuzzy.raw });
    }
  }

  const distinctHosts = new Set(matched.map((m) => m.host));
  if (distinctHosts.size < opts.minSources) {
    return {
      ok: false,
      reason: `Formule attestée par ${distinctHosts.size} host(s) distinct(s), minimum requis : ${opts.minSources}.`,
      matchedHosts: [...distinctHosts],
      matchedSources: matched.map((m) => ({ url: m.url, matchedFormula: m.matchedFormula })),
    };
  }
  return {
    ok: true,
    matchedHosts: [...distinctHosts],
    matchedSources: matched.map((m) => ({ url: m.url, matchedFormula: m.matchedFormula })),
  };
}
