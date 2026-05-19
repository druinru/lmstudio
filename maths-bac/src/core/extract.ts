import type { Quote } from "./types";

const QUOTE_PATTERNS: RegExp[] = [
  /«\s*([^«»]{15,400})\s*»/g,
  /"([^"]{15,400})"/g,
  /“([^“”]{15,400})”/g,
];

const AUTHOR_RE =
  /\b(Platon|Aristote|Épicure|Epicure|Épictète|Epictete|Augustin|Avicenne|Averro[èe]s|Aquin|Descartes|Pascal|Spinoza|Leibniz|Locke|Hobbes|Rousseau|Hume|Kant|Hegel|Schopenhauer|Tocqueville|Mill|Marx|Engels|Nietzsche|Freud|Bergson|Husserl|Heidegger|Wittgenstein|Sartre|Beauvoir|Arendt|Levinas|Lévinas|Foucault|Rawls|Lacan|Deleuze|Derrida|Ricoeur|Ric[oœ]ur|Bachelard|Popper|Jonas|Simondon|Weil|Adorno|Habermas|Russell|Camus|Merleau-Ponty|Comte|Galilée|Galilee|Newton|Einstein|Darwin)\b/i;

export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[«»""''`'“”‘’]/g, "")
    .replace(/[.,;:!?…\-—–]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function detectAttribution(text: string, quoteStart: number): string | null {
  const beforeStart = Math.max(0, quoteStart - 120);
  let before = text.slice(beforeStart, quoteStart);
  const cuts = [
    before.lastIndexOf(". "),
    before.lastIndexOf("! "),
    before.lastIndexOf("? "),
    before.lastIndexOf(".\n"),
    before.lastIndexOf("!\n"),
    before.lastIndexOf("?\n"),
    before.lastIndexOf("\n\n"),
    before.lastIndexOf("\n- "),
    before.lastIndexOf("\n* "),
  ];
  const cut = Math.max(...cuts);
  if (cut >= 0) before = before.slice(cut + 1);
  const m = before.match(AUTHOR_RE);
  return m ? m[1] : null;
}

export function extractQuotes(
  text: string,
  opts: { minLength?: number; maxLength?: number; authorFilter?: string } = {},
): Quote[] {
  const minLen = opts.minLength ?? 15;
  const maxLen = opts.maxLength ?? 400;
  const found: Quote[] = [];
  for (const re of QUOTE_PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const raw = m[1].trim();
      if (raw.length < minLen || raw.length > maxLen) continue;
      const attributedTo = detectAttribution(text, m.index);
      if (opts.authorFilter) {
        const wantNorm = normalize(opts.authorFilter);
        if (!attributedTo || !normalize(attributedTo).includes(wantNorm)) continue;
      }
      found.push({
        raw,
        normalized: normalize(raw),
        attributedTo,
        index: m.index,
      });
    }
  }
  const seen = new Set<string>();
  return found.filter((q) => {
    if (seen.has(q.normalized)) return false;
    seen.add(q.normalized);
    return true;
  });
}
