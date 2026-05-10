// Step 2 of validation: for each medium/low-confidence claim, run a web
// search and ask the LLM to judge whether the search snippets confirm,
// contradict, or stay silent on the claim. The verdict + evidence URL
// is what the UI shows to the parent / student.

import type { LLMDynamicHandle } from "@lmstudio/sdk";
import type { Claim } from "./annotate";
import { searchCombined, type SearchHit } from "./searchWeb";

export type Verdict = "confirmed" | "contradicted" | "inconclusive";

export type FactCheckResult = {
  claim: Claim;
  verdict: Verdict;
  evidence: string;
  source_url: string;
  hits: SearchHit[];
  raw_response: string;
  error?: string;
};

const SYSTEM_PROMPT = [
  "Tu es un fact-checker. On te donne une ASSERTION et plusieurs SNIPPETS de résultats de recherche.",
  "Tu dois décider si les snippets confirment ou contredisent l'assertion, ou s'ils ne permettent pas de conclure.",
  "",
  "Règles :",
  "  1. Pour une CITATION VERBATIM : ne dis « confirmed » que si le snippet contient les MÊMES MOTS",
  "     (modulo ponctuation et casse). Sinon « inconclusive » ou « contradicted » selon ce qui est trouvé.",
  "     Si le snippet contient une citation différente du même auteur sur le même sujet, c'est « contradicted ».",
  "  2. Pour une ATTRIBUTION DOCTRINALE : « confirmed » si le snippet associe explicitement le concept à l'auteur.",
  "     « contradicted » si le snippet attribue le concept à quelqu'un d'autre, ou nie l'attribution.",
  "  3. Pour un FAIT HISTORIQUE : confirmer la date/l'événement exact.",
  "     Une date approximative dans l'assertion + une date précise dans le snippet = « contradicted ».",
  "  4. Si les snippets sont silencieux sur l'assertion → « inconclusive », pas « contradicted ».",
  "",
  "Output : UN seul objet JSON sur UNE ligne, rien d'autre.",
  "Schéma : {",
  "  \"verdict\": \"confirmed\" | \"contradicted\" | \"inconclusive\",",
  "  \"evidence\": \"<citation courte du snippet qui justifie le verdict, ou phrase vide si inconclusive>\",",
  "  \"source_url\": \"<url du snippet d'où vient evidence, ou chaîne vide si inconclusive>\"",
  "}",
].join("\n");

function buildUserPrompt(claim: Claim, hits: SearchHit[]): string {
  const snippets = hits.length > 0
    ? hits.map((h, i) => [
        `[${i + 1}] ${h.title}`,
        `URL : ${h.url}`,
        `Snippet : ${h.snippet}`,
      ].join("\n")).join("\n\n")
    : "(aucun résultat)";
  return [
    `ASSERTION (${claim.type}, confidence=${claim.confidence}) :`,
    claim.text,
    "",
    "SNIPPETS de recherche :",
    snippets,
    "",
    "Output JSON :",
  ].join("\n");
}

function stripThinkingBlocks(s: string): string {
  let out = s;
  out = out.replace(/<\|channel\|>[a-zA-Z]+<\|message\|>[\s\S]*?<\|end\|>/g, "");
  out = out.replace(/<\|channel>[a-zA-Z]+\n[\s\S]*?(?=<\|end\|>|<\|start\|>|<channel\|>|\n\{|\n```|$)/g, "");
  out = out.replace(/<think>[\s\S]*?<\/think>/g, "");
  return out;
}

function findBalancedJson(s: string): string | null {
  let start = -1, depth = 0, inString = false, escape = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (escape) escape = false;
      else if (c === "\\") escape = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; continue; }
    if (c === "{") {
      if (start === -1) start = i;
      depth++;
    } else if (c === "}") {
      if (depth > 0) {
        depth--;
        if (depth === 0 && start !== -1) return s.slice(start, i + 1);
      }
    }
  }
  return null;
}

function parseVerdictJson(raw: string): { verdict: Verdict; evidence: string; source_url: string } | null {
  const cleaned = stripThinkingBlocks(raw);
  const block = findBalancedJson(cleaned);
  if (!block) return null;
  try {
    const parsed = JSON.parse(block);
    const v = parsed.verdict;
    if (v !== "confirmed" && v !== "contradicted" && v !== "inconclusive") return null;
    const evidence = typeof parsed.evidence === "string" ? parsed.evidence : "";
    const source_url = typeof parsed.source_url === "string" ? parsed.source_url : "";
    return { verdict: v, evidence, source_url };
  } catch {
    return null;
  }
}

async function factCheckOne(
  model: LLMDynamicHandle,
  claim: Claim,
  wikiLang: string,
  ddgRegion: string,
): Promise<FactCheckResult> {
  let hits: SearchHit[] = [];
  try {
    hits = await searchCombined(claim.search_query, { wikiLang, ddgRegion });
  } catch (e) {
    return {
      claim,
      verdict: "inconclusive",
      evidence: "",
      source_url: "",
      hits: [],
      raw_response: "",
      error: `search failed: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
  if (hits.length === 0) {
    return {
      claim,
      verdict: "inconclusive",
      evidence: "Aucun résultat de recherche.",
      source_url: "",
      hits,
      raw_response: "",
    };
  }
  const resp = await model.respond(
    [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(claim, hits) },
    ],
    { temperature: 0.1, maxTokens: 8192 },
  );
  const raw = resp.content ?? "";
  const parsed = parseVerdictJson(raw);
  if (!parsed) {
    return {
      claim,
      verdict: "inconclusive",
      evidence: "Réponse du LLM illisible.",
      source_url: "",
      hits,
      raw_response: raw,
      error: "parse failed",
    };
  }
  return {
    claim,
    verdict: parsed.verdict,
    evidence: parsed.evidence,
    source_url: parsed.source_url || (hits[0]?.url ?? ""),
    hits,
    raw_response: raw,
  };
}

// Concurrency-limited Promise.all. Keeps load on DDG / Wikipedia polite
// and avoids saturating a single local LLM with parallel calls.
export async function factCheckAll(
  model: LLMDynamicHandle,
  claims: Claim[],
  opts: {
    wikiLang: string;
    ddgRegion: string;
    concurrency: number;
    onProgress?: (done: number, total: number, current: Claim) => void;
  },
): Promise<FactCheckResult[]> {
  const results: FactCheckResult[] = new Array(claims.length);
  let next = 0;
  let done = 0;
  const workers: Promise<void>[] = [];
  for (let w = 0; w < Math.max(1, opts.concurrency); w++) {
    workers.push((async () => {
      while (true) {
        const i = next++;
        if (i >= claims.length) return;
        opts.onProgress?.(done, claims.length, claims[i]);
        results[i] = await factCheckOne(model, claims[i], opts.wikiLang, opts.ddgRegion);
        done += 1;
        opts.onProgress?.(done, claims.length, claims[i]);
      }
    })());
  }
  await Promise.all(workers);
  return results;
}
