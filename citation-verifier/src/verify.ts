import { normalize } from "./extract";
import type { ConcordanceResult } from "./types";

export function levenshteinNorm(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (!m) return n ? 1 : 0;
  if (!n) return 1;
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) => [i]);
  for (let j = 1; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n] / Math.max(m, n);
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); }
  catch { return url; }
}

/**
 * Vérifie qu'une citation candidate est attestée par >=N sources distinctes
 * (hostnames différents), avec un fuzzy match sur le texte source.
 *
 * Un échantillon des 30 premiers caractères normalisés de la citation doit
 * apparaître dans le texte de chaque source concordante.
 *
 * C'est le rempart anti-hallucination : si un LLM (ou un humain) prétend
 * qu'une citation existe, ce tool le vérifie objectivement contre les
 * pages source. Pas de match → pas de verified.
 */
export function verifyConcordance(opts: {
  quote: string;
  sources: { url: string; text: string }[];
  minSources: number;
  fuzzyThreshold: number;
}): ConcordanceResult {
  const normQuote = normalize(opts.quote);
  if (normQuote.length < 15) {
    return { ok: false, reason: "Citation trop courte (<15 chars normalisés) pour validation fiable.", matchedHosts: [], matchedSources: [] };
  }

  const sample = normQuote.slice(0, Math.min(40, Math.max(20, Math.floor(normQuote.length * 0.3))));

  const matched: { url: string; extractSample: string; host: string; similarity: number }[] = [];
  for (const s of opts.sources) {
    const normText = normalize(s.text);
    // Trivial match : l'échantillon apparaît tel quel
    if (normText.includes(sample)) {
      // Compare la quote à la fenêtre du même longueur qui démarre au point de match.
      const idx = normText.indexOf(sample);
      const window = normText.slice(idx, idx + normQuote.length);
      const sim = levenshteinNorm(normQuote, window);
      // Extract plus large juste pour l'affichage / le rapport.
      const displayWindow = normText.slice(Math.max(0, idx - 20), Math.min(normText.length, idx + normQuote.length + 20));
      matched.push({
        url: s.url,
        extractSample: displayWindow.slice(0, 200),
        host: hostOf(s.url),
        similarity: sim,
      });
    }
  }

  const distinctHosts = new Set(matched.map((m) => m.host));
  if (distinctHosts.size < opts.minSources) {
    return {
      ok: false,
      reason: `Seulement ${distinctHosts.size} host(s) distinct(s) attestent la citation (minimum requis : ${opts.minSources}).`,
      matchedHosts: [...distinctHosts],
      matchedSources: matched.map((m) => ({ url: m.url, extractSample: m.extractSample })),
      bestSimilarity: matched.length ? Math.min(...matched.map((m) => m.similarity)) : undefined,
    };
  }

  // Vérifie qu'au moins une match avec similarité raisonnable
  const bestSim = matched.length ? Math.min(...matched.map((m) => m.similarity)) : 1;
  if (bestSim > opts.fuzzyThreshold) {
    return {
      ok: false,
      reason: `La meilleure similarité (${bestSim.toFixed(2)}) dépasse le seuil ${opts.fuzzyThreshold}. La citation est probablement une paraphrase ou contient des erreurs de transcription.`,
      matchedHosts: [...distinctHosts],
      matchedSources: matched.map((m) => ({ url: m.url, extractSample: m.extractSample })),
      bestSimilarity: bestSim,
    };
  }

  return {
    ok: true,
    matchedHosts: [...distinctHosts],
    matchedSources: matched.map((m) => ({ url: m.url, extractSample: m.extractSample })),
    bestSimilarity: bestSim,
  };
}
