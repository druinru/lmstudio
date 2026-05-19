// Single-shot verdict on one atomic assertion. Replaces the multi-step
// pipeline of validate_doc: no extract / classify / confidence pre-passes,
// no SSE streaming. Direct path: snippets + local lexical pre-check + one
// LLM call returning {verdict, evidence, source_url}.

import type { LLMDynamicHandle } from "@lmstudio/sdk";
import type { SearchHit } from "./searchWeb";
import { buildLexicalReport, summarizeLexical, type LexicalReport } from "./lexicalMatch";

export type Verdict = "confirmed" | "contradicted" | "inconclusive";
export type VerdictResult = {
  verdict: Verdict;
  evidence: string;
  source_url: string;
  hits_count: number;
  raw_response?: string;
  error?: string;
};
export type PromptLang = "fr" | "en";

const SYSTEM_PROMPT_FR = [
  "Tu es un fact-checker rigoureux. On te donne UNE assertion et plusieurs snippets de résultats de recherche.",
  "Tu reçois aussi un RAPPORT LEXICAL : analyse pré-calculée des termes-clé de l'assertion (présents ou absents des snippets).",
  "",
  "Verdicts possibles :",
  "  - confirmed     : les snippets confirment explicitement l'assertion.",
  "  - contradicted  : les snippets disent quelque chose d'incompatible.",
  "                    Si le rapport lexical signale qu'un terme-clé est ABSENT mais qu'une variante",
  "                    proche apparaît à la place → contradicted (l'assertion utilise un terme proche mais incorrect).",
  "  - inconclusive  : les snippets ne disent rien de pertinent.",
  "",
  "Règles strictes :",
  "  1. Date / lieu / nom propre / chiffre : doit matcher exactement.",
  "  2. Citation verbatim : « confirmed » seulement si les MÊMES MOTS apparaissent (modulo ponctuation/casse).",
  "  3. Silence des snippets sur le point précis → inconclusive (pas contradicted).",
  "  4. Spéculation/rumeur dans les snippets (« il se pourrait que », « selon la rumeur ») → inconclusive,",
  "     pas confirmed — la rumeur n'est pas une confirmation.",
  "",
  "Output : EXACTEMENT un objet JSON sur une ligne, rien d'autre.",
  '{"verdict":"confirmed|contradicted|inconclusive","evidence":"<phrase courte du snippet>","source_url":"<url>"}',
].join("\n");

const SYSTEM_PROMPT_EN = [
  "You are a strict fact-checker. You receive ONE assertion and several search-result snippets.",
  "You also receive a LEXICAL REPORT: pre-computed analysis of which key terms from the assertion appear in the snippets.",
  "",
  "Possible verdicts:",
  "  - confirmed     : the snippets explicitly support the assertion.",
  "  - contradicted  : the snippets say something incompatible.",
  "                    If the lexical report says a key term is ABSENT but a near-variant appears instead",
  "                    → contradicted (the assertion uses a close-but-wrong term).",
  "  - inconclusive  : the snippets say nothing relevant.",
  "",
  "Strict rules:",
  "  1. Date / place / proper noun / number: must match exactly.",
  "  2. Verbatim quote: confirmed ONLY if the SAME WORDS appear (modulo punctuation/case).",
  "  3. Snippet silence on the assertion → inconclusive (not contradicted).",
  "  4. Speculation/rumor in snippets (\"it might\", \"according to rumors\") → inconclusive, not confirmed.",
  "",
  "The assertion and snippets may be in any language (often French). The 'evidence' field can quote",
  "the snippet in its original language.",
  "",
  "Output: EXACTLY one JSON object on a single line, nothing else.",
  '{"verdict":"confirmed|contradicted|inconclusive","evidence":"<short snippet excerpt>","source_url":"<url>"}',
].join("\n");

function buildUser(claim: string, hits: SearchHit[], lexSummary: string, lang: PromptLang): string {
  const snippets = hits.length > 0
    ? hits.map((h, i) => `[${i + 1}] ${h.title}\nURL: ${h.url}\nSnippet: ${h.snippet}`).join("\n\n")
    : (lang === "en" ? "(no results)" : "(aucun résultat)");
  if (lang === "en") {
    return [
      "ASSERTION:", claim, "",
      `LEXICAL REPORT: ${lexSummary}`, "",
      "Search SNIPPETS:", snippets, "",
      "/no_think",
      "JSON object:",
    ].join("\n");
  }
  return [
    "ASSERTION :", claim, "",
    `RAPPORT LEXICAL : ${lexSummary}`, "",
    "SNIPPETS de recherche :", snippets, "",
    "/no_think",
    "Objet JSON :",
  ].join("\n");
}

function stripThinking(s: string): string {
  return s
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/<\|channel\|>[a-zA-Z]+<\|message\|>[\s\S]*?<\|end\|>/g, "")
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "");
}

function findJsonObject(s: string): string | null {
  const start = s.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; continue; }
    if (c === "{") depth++;
    else if (c === "}") { depth--; if (depth === 0) return s.slice(start, i + 1); }
  }
  return null;
}

function parseVerdict(raw: string): { verdict: Verdict; evidence: string; source_url: string } | null {
  const cleaned = stripThinking(raw);
  const block = findJsonObject(cleaned);
  if (!block) return null;
  try {
    const o = JSON.parse(block) as { verdict?: string; evidence?: string; source_url?: string };
    if (o.verdict !== "confirmed" && o.verdict !== "contradicted" && o.verdict !== "inconclusive") return null;
    return {
      verdict: o.verdict,
      evidence: typeof o.evidence === "string" ? o.evidence : "",
      source_url: typeof o.source_url === "string" ? o.source_url : "",
    };
  } catch {
    return null;
  }
}

async function callLlm(model: LLMDynamicHandle, system: string, user: string): Promise<string> {
  let full = "";
  const prediction = model.respond(
    [{ role: "system", content: system }, { role: "user", content: user }],
    { temperature: 0.1, maxTokens: 1024 } as never,
  );
  for await (const fragment of prediction as AsyncIterable<{ content: string }>) {
    full += fragment.content ?? "";
  }
  return full;
}

export type VerdictOptions = {
  hits: SearchHit[];
  lang: PromptLang;
};

export async function runVerdict(
  model: LLMDynamicHandle,
  claim: string,
  opts: VerdictOptions,
): Promise<VerdictResult> {
  if (opts.hits.length === 0) {
    return {
      verdict: "inconclusive",
      evidence: opts.lang === "en" ? "No search results." : "Aucun résultat de recherche.",
      source_url: "",
      hits_count: 0,
    };
  }
  const lex: LexicalReport = buildLexicalReport(claim, opts.hits);
  const lexSummary = summarizeLexical(lex);
  const system = opts.lang === "en" ? SYSTEM_PROMPT_EN : SYSTEM_PROMPT_FR;
  let raw: string;
  try {
    raw = await callLlm(model, system, buildUser(claim, opts.hits, lexSummary, opts.lang));
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return {
      verdict: "inconclusive",
      evidence: `Erreur LLM : ${message}`,
      source_url: "",
      hits_count: opts.hits.length,
      error: message,
    };
  }
  const parsed = parseVerdict(raw);
  if (!parsed) {
    return {
      verdict: "inconclusive",
      evidence: opts.lang === "en" ? "Unreadable LLM response." : "Réponse LLM illisible.",
      source_url: "",
      hits_count: opts.hits.length,
      raw_response: raw,
      error: "parse failed",
    };
  }
  // Lexical safety net: confirmed → contradicted if a key term is missing but a near-variant exists.
  let finalVerdict = parsed.verdict;
  let evidence = parsed.evidence;
  if (finalVerdict === "confirmed" && lex.similarVariantsFound.length > 0) {
    finalVerdict = "contradicted";
    const v = lex.similarVariantsFound[0];
    evidence = `Le terme « ${v.missing} » est absent des snippets ; on y trouve « ${v.variant} » à la place.`;
  }
  return {
    verdict: finalVerdict,
    evidence,
    source_url: parsed.source_url || (opts.hits[0]?.url ?? ""),
    hits_count: opts.hits.length,
    raw_response: raw,
  };
}
