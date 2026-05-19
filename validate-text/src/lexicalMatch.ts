// Local pre-check before the LLM verdict: extract distinctive tokens
// from the assertion (proper nouns, capitalised concepts, hyphenated
// terms) and verify each appears verbatim in at least one snippet.
//
// The verdict prompt uses this signal to bias toward "contradicted"
// when a key term in the assertion is absent from every snippet but
// a near-variant appears instead — the classic terminological-drift
// failure mode that small LLMs gloss over when judging semantically.

import type { SearchHit } from "./searchWeb";

// Words that are too generic to gate a verdict on.
const STOPWORDS = new Set([
  "le","la","les","un","une","des","de","du","au","aux","et","ou","mais","donc","or","ni","car",
  "que","qui","quoi","dont","où","ce","cet","cette","ces","mon","ton","son","notre","votre","leur",
  "je","tu","il","elle","on","nous","vous","ils","elles","est","sont","était","étaient","sera",
  "the","a","an","of","and","or","but","is","are","was","were","be","to","in","on","for","with",
  "pour","par","sur","sous","dans","entre","comme","plus","moins","très","aussi","si","ne","pas",
  "se","sa","ses","son","la","le","aux","au","du","des",
]);

// Hyphenated philosophical compounds and capitalised concepts deserve
// extra weight — these are exactly the failure-prone terms.
function isDistinctive(word: string): boolean {
  if (word.length < 4) return false;
  if (word.includes("-") && /[A-ZÀ-Ö]/.test(word)) return true;       // Capitalised compound
  if (/^[A-ZÀ-Ö]/.test(word) && word.length >= 4) return true;         // Capitalised proper noun
  if (/^\d{3,4}$/.test(word)) return true;                              // year (1788)
  return false;
}

export type LexicalReport = {
  keyTerms: string[];                  // distinctive tokens from the assertion
  presentInSnippets: string[];          // keyTerms found verbatim in any snippet
  missingFromSnippets: string[];        // keyTerms NOT found in any snippet
  similarVariantsFound: { missing: string; variant: string }[]; // soft heuristic: token X is missing but a near-variant Y appears (potential contradiction)
};

function tokenize(s: string): string[] {
  return (s.match(/[A-Za-zÀ-ÿ0-9]+(?:-[A-Za-zÀ-ÿ0-9]+)*/g) ?? []);
}

// Cheap variant detection: same first 4 letters, same length ±1, but different.
// Two compound terms sharing all segments but one (e.g. "A-B" vs "A-C")
// flag as variants. Catches 1- to 2-character drift in technical compounds.
function findVariantInSnippet(missing: string, snippet: string): string | null {
  const tokens = tokenize(snippet);
  for (const t of tokens) {
    if (t === missing) continue;
    if (Math.abs(t.length - missing.length) > 4) continue;
    // hyphenated compound: compare per-segment with edit distance
    if (missing.includes("-") && t.includes("-")) {
      const a = missing.split("-");
      const b = t.split("-");
      if (a.length === b.length) {
        let close = 0;
        for (let i = 0; i < a.length; i++) {
          if (a[i].toLowerCase() === b[i].toLowerCase()) close++;
        }
        // n-1 segments equal but 1 different = variant
        if (close === a.length - 1) return t;
      }
    } else {
      // simple prefix match for capitalised concepts
      if (missing.length >= 6 && t.length >= 6 &&
          missing.slice(0, 4).toLowerCase() === t.slice(0, 4).toLowerCase() &&
          Math.abs(missing.length - t.length) <= 3 &&
          missing.toLowerCase() !== t.toLowerCase()) {
        return t;
      }
    }
  }
  return null;
}

export function buildLexicalReport(claimText: string, hits: SearchHit[]): LexicalReport {
  const claimTokens = tokenize(claimText);
  const keyTerms = Array.from(new Set(claimTokens.filter((w) => isDistinctive(w) && !STOPWORDS.has(w.toLowerCase()))));

  const haystack = hits.map((h) => `${h.title}\n${h.snippet}`).join("\n\n");
  const present: string[] = [];
  const missing: string[] = [];
  for (const term of keyTerms) {
    if (haystack.includes(term)) present.push(term);
    else missing.push(term);
  }

  const variants: { missing: string; variant: string }[] = [];
  for (const m of missing) {
    for (const h of hits) {
      const v = findVariantInSnippet(m, `${h.title}\n${h.snippet}`);
      if (v) { variants.push({ missing: m, variant: v }); break; }
    }
  }

  return { keyTerms, presentInSnippets: present, missingFromSnippets: missing, similarVariantsFound: variants };
}

export function summarizeLexical(rep: LexicalReport): string {
  const parts: string[] = [];
  parts.push(`${rep.presentInSnippets.length}/${rep.keyTerms.length} terme(s)-clé présent(s)`);
  if (rep.missingFromSnippets.length > 0) parts.push(`absents : ${rep.missingFromSnippets.slice(0, 4).join(", ")}`);
  if (rep.similarVariantsFound.length > 0) {
    parts.push(`variantes : ${rep.similarVariantsFound.map((v) => `${v.missing}↛${v.variant}`).join(", ")}`);
  }
  return parts.join(" · ");
}
