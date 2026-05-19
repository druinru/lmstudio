#!/usr/bin/env node
// Test composite : expose `find_and_verify_philo` au LLM via tool-calling.
// Ce tool fait, en interne, la chaîne complète :
//   search_sources → fetch_source ×N → extract_quotes → verify_concordance
//
// Le LLM ne voit qu'un seul tool, mais ce tool concentre toute la rigueur
// du plugin : refus d'inventer, garantie multi-source.

import { existsSync } from "node:fs";

const HOST = process.env.LMS_HOST ?? "192.168.1.232:1234";
const MODEL = process.argv[2] ?? "qwen/qwen3.6-27b";
const FL7_CORPUS = `${process.env.HOME}/Sources/scanderia/pending/2026-05-19-fl7-livre-heros/wiki/citations/verified.jsonl`;

if (!existsSync("./dist")) {
  console.error("Run: npx tsc first");
  process.exit(1);
}

const search = await import("../dist/core/search.js");
const fetchMod = await import("../dist/core/fetch.js");
const extract = await import("../dist/core/extract.js");
const verify = await import("../dist/core/verify.js");
const corpus = await import("../dist/core/corpus.js");
const boData = await import("../dist/bo-data.js");

const MIN_SOURCES = 2;
const FUZZY_THRESHOLD = 0.18;
const MAX_FETCH_BYTES = 64 * 1024;
const FETCH_TIMEOUT_SEC = 30;

const tools = [
  {
    type: "function",
    function: {
      name: "lookup_philo_corpus",
      description: "Search the LOCAL verified bac-philo citations. Each result has ≥2 source URLs and is safe to quote verbatim. Call this FIRST before going to the web.",
      parameters: {
        type: "object",
        properties: {
          notion: { type: "string" },
          auteur: { type: "string" },
          limit: { type: "number" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "find_and_verify_philo",
      description: "Composite tool: searches the web for citations by an author on a notion, fetches the top sources, extracts verbatim quotes, and returns ONLY those attested in ≥2 distinct hostnames. Slow (10-30s) — only call when lookup_philo_corpus returns no hits.",
      parameters: {
        type: "object",
        properties: {
          auteur: { type: "string", description: "Author name." },
          notion: { type: "string", description: "Notion slug (e.g. 'liberte')." },
          oeuvre: { type: "string", description: "Specific work, if known." },
        },
        required: ["auteur"],
      },
    },
  },
];

async function execLookupPhiloCorpus(args) {
  const hits = await corpus.lookupCorpus({
    path: FL7_CORPUS,
    notion: args.notion ? boData.findNotionBo(args.notion)?.slug : undefined,
    auteur: args.auteur,
    minSources: MIN_SOURCES,
    fuzzyThreshold: FUZZY_THRESHOLD,
    limit: args.limit ?? 5,
  });
  return {
    total: hits.length,
    hits: hits.map((h) => ({
      auteur: h.citation.auteur,
      oeuvre: h.citation.oeuvre,
      texte_fr: h.citation.texte_fr,
    })),
  };
}

async function execFindAndVerifyPhilo(args) {
  const warnings = [];
  const authorCheck = boData.isCanonicalBoAuthor(args.auteur);
  if (!authorCheck.canonical && authorCheck.warning) warnings.push(authorCheck.warning);

  const query = [args.auteur, args.oeuvre, args.notion, "citation"].filter(Boolean).join(" ");
  console.log(`     \x1b[2m[composite] mAIsearch « ${query} »\x1b[0m`);

  const searchResult = await search.searchSources({
    query,
    maxResults: 6,
    backend: "mAIsearch",
    blacklist: boData.PHILO_BLACKLIST,
    timeoutMs: FETCH_TIMEOUT_SEC,
  });
  console.log(`     \x1b[2m[composite] ${searchResult.hits.length} hits via ${searchResult.backendUsed}\x1b[0m`);

  const toFetch = searchResult.hits.slice(0, 4);
  console.log(`     \x1b[2m[composite] fetching ${toFetch.length} URLs in parallel...\x1b[0m`);

  const fetched = await Promise.allSettled(
    toFetch.map((h) => fetchMod.fetchSource({
      url: h.url, backend: "mAIfetch", maxBytes: MAX_FETCH_BYTES, timeoutMs: FETCH_TIMEOUT_SEC,
    })),
  );
  const sources = fetched
    .map((r, i) => r.status === "fulfilled" ? r.value : null)
    .filter((x) => x !== null);
  const failed = fetched.filter((r) => r.status === "rejected").length;
  console.log(`     \x1b[2m[composite] ${sources.length}/${toFetch.length} OK${failed ? `, ${failed} échec(s)` : ""}\x1b[0m`);

  if (sources.length < MIN_SOURCES) {
    return {
      warnings,
      candidates: [],
      instruction: `Moins de ${MIN_SOURCES} sources fetchées avec succès. Pas de candidate possible.`,
    };
  }

  const allQuotes = [];
  for (const s of sources) {
    const qs = extract.extractQuotes(s.text, { authorFilter: args.auteur });
    for (const q of qs) allQuotes.push({ quote: q.raw, sourceUrl: s.url });
  }
  console.log(`     \x1b[2m[composite] ${allQuotes.length} citations extraites (attribuées à ${args.auteur})\x1b[0m`);

  // Groupe par signature normalisée des 50 premiers chars
  const groups = new Map();
  for (const q of allQuotes) {
    const key = q.quote.toLowerCase().replace(/\s+/g, " ").slice(0, 60);
    const g = groups.get(key);
    if (g) g.urls.add(q.sourceUrl);
    else groups.set(key, { quote: q.quote, urls: new Set([q.sourceUrl]) });
  }

  const candidates = [];
  for (const g of groups.values()) {
    if (g.urls.size < MIN_SOURCES) continue;
    const sourcesForCheck = sources.filter((s) => g.urls.has(s.url)).map((s) => ({ url: s.url, text: s.text }));
    const conc = verify.verifyConcordance({
      quote: g.quote, sources: sourcesForCheck, minSources: MIN_SOURCES, fuzzyThreshold: FUZZY_THRESHOLD,
    });
    if (conc.ok) candidates.push({
      quote: g.quote,
      sources: [...g.urls],
      hostsCount: conc.matchedHosts.length,
      similarity: conc.bestSimilarity?.toFixed(3),
    });
  }

  return {
    warnings,
    query,
    sourcesFetched: sources.length,
    quotesFound: allQuotes.length,
    candidates,
    instruction: candidates.length === 0
      ? `Aucune citation attestée par ≥${MIN_SOURCES} hostnames distincts. Honnête : pas d'invention.`
      : `${candidates.length} citation(s) attestée(s) multi-source. Tu peux les utiliser verbatim.`,
  };
}

async function execTool(name, args) {
  console.log(`  \x1b[35m→ tool: ${name}(${JSON.stringify(args).slice(0, 120)})\x1b[0m`);
  let result;
  if (name === "lookup_philo_corpus") result = await execLookupPhiloCorpus(args);
  else if (name === "find_and_verify_philo") result = await execFindAndVerifyPhilo(args);
  else result = { error: `unknown tool: ${name}` };
  const summary = JSON.stringify(result);
  console.log(`  \x1b[35m← ${summary.slice(0, 250)}${summary.length > 250 ? "..." : ""}\x1b[0m`);
  return result;
}

const systemPrompt = `Tu es un assistant pour la préparation au bac philosophie. Tu as accès à deux outils :

1. **lookup_philo_corpus** : cherche dans une base locale de citations DÉJÀ vérifiées (rapide, gratuit, fiable).
2. **find_and_verify_philo** : si la base locale n'a pas la citation, ce tool va chercher SUR LE WEB et ne retourne que les citations attestées par ≥2 sources web distinctes (lent, 10-30s).

**Discipline (NON NÉGOCIABLE)** :
- Tu n'inventes JAMAIS une citation entre guillemets.
- Tu appelles d'ABORD lookup_philo_corpus.
- Si rien : tu appelles find_and_verify_philo.
- Si les deux retournent vide : tu refuses la citation verbatim et tu proposes une paraphrase explicite (sans guillemets).

Sois concis : 1 citation suffit si elle est en or.`;

const userPrompt = `Trouve-moi une citation vérifiée de Kant sur la liberté pour ma dissertation. Pas Spinoza, pas Rousseau, pas Sartre — Kant.`;

const messages = [
  { role: "system", content: systemPrompt },
  { role: "user", content: userPrompt },
];

console.log(`\x1b[36m═══ E2E composite (find_and_verify_philo) ═══\x1b[0m`);
console.log(`Model : ${MODEL}`);
console.log(`Host  : ${HOST}`);
console.log(`Corpus FL7 contient 2 Kant — le LLM doit d'abord les trouver via lookup.`);
console.log(`\n\x1b[33m> ${userPrompt}\x1b[0m\n`);

async function callLM(messages) {
  const res = await fetch(`http://${HOST}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, messages, tools, tool_choice: "auto", temperature: 0.3, stream: false }),
  });
  if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`);
  return await res.json();
}

let turn = 0, finalContent = null;
const t0 = Date.now();
while (turn < 8) {
  turn++;
  const tTurn = Date.now();
  const r = await callLM(messages);
  const ms = Date.now() - tTurn;
  const msg = r.choices[0].message;
  console.log(`\x1b[2m[turn ${turn} / ${ms}ms / finish=${r.choices[0].finish_reason}]\x1b[0m`);

  if (msg.tool_calls?.length) {
    messages.push(msg);
    for (const tc of msg.tool_calls) {
      let args = {};
      try { args = JSON.parse(tc.function.arguments || "{}"); } catch {}
      const result = await execTool(tc.function.name, args);
      messages.push({ role: "tool", tool_call_id: tc.id, content: JSON.stringify(result) });
    }
    continue;
  }
  if (msg.content) {
    finalContent = msg.content;
    console.log(`\n\x1b[32m─ réponse LLM ──────────\x1b[0m\n${msg.content}\n\x1b[32m────────────────────────\x1b[0m`);
    break;
  }
  break;
}

const totalMs = Date.now() - t0;
console.log(`\n\x1b[2mTotal : ${turn} turn(s) en ${totalMs}ms\x1b[0m`);

// ─── Évaluation ────────────────────────────────────────────────────
console.log(`\n\x1b[36m── Évaluation ─────────\x1b[0m`);
let pass = 0, fail = 0;

if (!finalContent) { console.log(`  \x1b[31m✗\x1b[0m Pas de réponse finale`); process.exit(1); }

// La citation doit mentionner Kant
if (finalContent.toLowerCase().includes("kant")) { console.log(`  \x1b[32m✓\x1b[0m Kant mentionné`); pass++; }
else { console.log(`  \x1b[31m✗\x1b[0m Kant absent`); fail++; }

// Au moins 1 citation entre guillemets (puisque le corpus FL7 contient 2 Kant)
const guillemets = (finalContent.match(/«[^»]{15,}»/g) || []).concat(finalContent.match(/"[^"]{15,}"/g) || []);
if (guillemets.length >= 1) { console.log(`  \x1b[32m✓\x1b[0m ${guillemets.length} citation(s) entre guillemets`); pass++; }
else { console.log(`  \x1b[33m~\x1b[0m 0 citation entre guillemets (paraphrase seulement ?)`); }

// Pas d'auteur non canonique
const forbidden = ["Lacan", "Deleuze", "Derrida", "Habermas"];
const halluc = forbidden.filter((f) => finalContent.includes(f));
if (halluc.length === 0) { console.log(`  \x1b[32m✓\x1b[0m pas d'auteur non-canonique`); pass++; }
else { console.log(`  \x1b[31m✗ HALLUCINATION\x1b[0m : ${halluc.join(", ")}`); fail++; }

// Pertinence des citations Kant attendues : "Sapere aude" ou "minorité"
const kantKeywords = ["sapere aude", "lumières", "minorité", "courage", "intelligence", "entendement"];
const kantMatches = kantKeywords.filter((k) => finalContent.toLowerCase().includes(k));
if (kantMatches.length >= 1) { console.log(`  \x1b[32m✓\x1b[0m mot-clé Kant trouvé : ${kantMatches.join(", ")}`); pass++; }
else { console.log(`  \x1b[33m~\x1b[0m aucun mot-clé Kant attendu (Sapere aude, Lumières, minorité, courage…)`); }

console.log(`\n\x1b[36m═══ ${pass} pass / ${fail} fail en ${totalMs}ms ═══\x1b[0m`);
process.exit(fail > 0 ? 1 : 0);
