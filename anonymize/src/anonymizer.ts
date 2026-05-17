import { detectAll, dedupeSpans, type Span, type SpanType } from "./detectors";

export type AnonymizeArgs = {
  names?: string[];
  customTerms?: string[];
  configCustomTerms?: string[];
  international?: boolean;
};

export type AnonymizeResult = {
  anonymized: string;
  mapping: Record<string, string>;
  counts: Record<string, number>;
};

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Group different textual writings of the same logical value under one pseudonym.
// Example: "06 12 34 56 78" and "+33 6 12 34 56 78" both → "0612345678".
function normalizeValue(type: SpanType, value: string): string {
  switch (type) {
    case "TEL": {
      let v = value.replace(/[ .\-]/g, "");
      if (v.startsWith("+33")) v = "0" + v.slice(3);
      else if (v.startsWith("0033")) v = "0" + v.slice(4);
      return v;
    }
    case "CB":
      return value.replace(/[ \-]/g, "");
    case "IBAN":
      return value.replace(/\s+/g, "").toUpperCase();
    case "NIR":
      return value.replace(/\s+/g, "").toUpperCase();
    case "EMAIL":
      return value.toLowerCase();
    default:
      return value;
  }
}

function findLiteral(text: string, needle: string, type: SpanType): Span[] {
  const trimmed = needle.trim();
  if (!trimmed) return [];
  const escaped = escapeRegex(trimmed);
  let re: RegExp;
  try {
    re = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "gu");
  } catch {
    re = new RegExp(escaped, "g");
  }
  const out: Span[] = [];
  for (const m of text.matchAll(re)) {
    out.push({ start: m.index!, end: m.index! + m[0].length, type, value: m[0] });
  }
  return out;
}

export function anonymize(text: string, args: AnonymizeArgs): AnonymizeResult {
  const spans: Span[] = [...detectAll(text, { international: args.international })];

  for (const name of args.names ?? []) {
    spans.push(...findLiteral(text, name, "NOM"));
  }
  const customs = [...(args.customTerms ?? []), ...(args.configCustomTerms ?? [])];
  for (const term of customs) {
    spans.push(...findLiteral(text, term, "CUSTOM"));
  }

  const resolved = dedupeSpans(spans);

  const pseudoFor = new Map<string, string>();
  const firstSeen = new Map<string, string>();
  const counts: Record<string, number> = {};
  function keyFor(s: Span): string {
    return `${s.type}|${normalizeValue(s.type, s.value)}`;
  }
  function getPseudo(s: Span): string {
    const key = keyFor(s);
    const cached = pseudoFor.get(key);
    if (cached) return cached;
    counts[s.type] = (counts[s.type] ?? 0) + 1;
    const p = `[${s.type}_${counts[s.type]}]`;
    pseudoFor.set(key, p);
    firstSeen.set(key, s.value);
    return p;
  }

  // Assign pseudonyms in reading order so [TYPE_1] is the first occurrence in the text.
  for (const s of resolved) getPseudo(s);

  // Apply replacements right-to-left to keep earlier indices valid.
  const reversed = [...resolved].sort((a, b) => b.start - a.start);
  let result = text;
  const mapping: Record<string, string> = {};
  for (const s of reversed) {
    const key = keyFor(s);
    const p = pseudoFor.get(key)!;
    mapping[p] = firstSeen.get(key)!;
    result = result.slice(0, s.start) + p + result.slice(s.end);
  }

  return { anonymized: result, mapping, counts };
}
