#!/usr/bin/env node
// Test critique : tout faire SANS mAIsearch / mAIfetch (les Rust CLI de
// Philippe). Simule l'expérience d'un parent qui installe le plugin sur sa
// machine et n'a QUE LM Studio + le plugin. Backends forcés :
//   searchBackend = "duckduckgo"
//   fetchBackend  = "http"

import { existsSync } from "node:fs";
import { spawn } from "node:child_process";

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
const canonical = await import("../dist/canonical-urls.js");

const MIN_SOURCES = 2;
const FUZZY_THRESHOLD = 0.18;
const MAX_FETCH_BYTES = 64 * 1024;
const FETCH_TIMEOUT_SEC = 30;

// IMPORTANT : on FORCE les backends pure-Node (pas de Rust)
const SEARCH_BACKEND = "duckduckgo";
const FETCH_BACKEND = "http";

console.log(`\x1b[36m═══ E2E sans-Rust (DuckDuckGo + HTTP) ═══\x1b[0m`);
console.log(`Model      : ${MODEL}`);
console.log(`Host       : ${HOST}`);
console.log(`Search     : ${SEARCH_BACKEND} (HTML scraping, pas mAIsearch)`);
console.log(`Fetch      : ${FETCH_BACKEND} (Node fetch, pas mAIfetch)`);
console.log();

const tools = [
  {
    type: "function",
    function: {
      name: "lookup_philo_corpus",
      description: "Search local verified bac-philo citations. ≥2 source URLs each. Use FIRST.",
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
      description: "Composite: searches web → fetches sources → extracts quotes → verifies multi-source. Use only if lookup returns nothing.",
      parameters: {
        type: "object",
        properties: {
          auteur: { type: "string" },
          notion: { type: "string" },
          oeuvre: { type: "string" },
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
  const query = [args.auteur, args.oeuvre, args.notion, "citation"].filter(Boolean).join(" ");
  console.log(`     \x1b[2m[composite] DuckDuckGo « ${query} »\x1b[0m`);

  const searchResult = await search.searchSources({
    query, maxResults: 8, backend: SEARCH_BACKEND,
    blacklist: boData.PHILO_BLACKLIST,
    prioritySites: boData.PHILO_PRIORITY_SITES,
    timeoutMs: FETCH_TIMEOUT_SEC,
  });
  console.log(`     \x1b[2m[composite] ${searchResult.hits.length} hits via ${searchResult.backendUsed}\x1b[0m`);
  if (searchResult.warnings.length) {
    for (const w of searchResult.warnings) console.log(`     \x1b[33m[composite] ⚠ ${w}\x1b[0m`);
  }

  // Injection des URLs canoniques hardcodées
  const canonicalHits = canonical.findCanonicalUrls({ auteur: args.auteur, oeuvre: args.oeuvre });
  console.log(`     \x1b[2m[composite] ${canonicalHits.length} URL(s) canonique(s) injectée(s) :\x1b[0m`);
  for (const c of canonicalHits) {
    console.log(`     \x1b[2m   ⭐ ${c.url} (${c.traducteur ?? "?"})\x1b[0m`);
  }

  const dedupUrls = new Set();
  const toFetch = [];
  for (const c of canonicalHits) {
    if (dedupUrls.has(c.url)) continue;
    dedupUrls.add(c.url);
    toFetch.push({ url: c.url, title: `[canonical] ${c.traducteur ?? "ref"}` });
  }
  for (const h of searchResult.hits) {
    if (dedupUrls.has(h.url)) continue;
    dedupUrls.add(h.url);
    toFetch.push(h);
    if (toFetch.length >= 4 + canonicalHits.length) break;
  }
  for (const h of toFetch.slice(0, 8)) {
    console.log(`     \x1b[2m   - ${(h.title ?? "").slice(0, 30).padEnd(30)} → ${h.url.slice(0, 70)}\x1b[0m`);
  }
  console.log(`     \x1b[2m[composite] fetching ${toFetch.length} via ${FETCH_BACKEND}...\x1b[0m`);

  const fetched = await Promise.allSettled(
    toFetch.map((h) => fetchMod.fetchSource({
      url: h.url, backend: FETCH_BACKEND,
      maxBytes: MAX_FETCH_BYTES, timeoutMs: FETCH_TIMEOUT_SEC,
    })),
  );
  const sources = fetched
    .map((r, i) => r.status === "fulfilled" ? r.value : null)
    .filter((x) => x !== null);
  const failed = fetched.filter((r) => r.status === "rejected").map((r) => r.reason?.message ?? "unknown");
  console.log(`     \x1b[2m[composite] ${sources.length}/${toFetch.length} OK${failed.length ? `, ${failed.length} échec(s)` : ""}\x1b[0m`);
  for (const f of failed) console.log(`     \x1b[33m   ↳ ${f.slice(0, 100)}\x1b[0m`);

  if (sources.length < MIN_SOURCES) {
    return { candidates: [], instruction: `Moins de ${MIN_SOURCES} sources fetchées.` };
  }

  const canonicalUrlSet = new Set(canonicalHits.map((c) => c.url));
  const allQuotes = [];
  for (const s of sources) {
    const isCanonical = canonicalUrlSet.has(s.url);
    const qs = extract.extractQuotes(s.text, isCanonical ? {} : { authorFilter: args.auteur });
    for (const q of qs) allQuotes.push({ quote: q.raw, sourceUrl: s.url, fromCanonical: isCanonical });
  }
  const canonicalCount = allQuotes.filter((q) => q.fromCanonical).length;
  console.log(`     \x1b[2m[composite] ${allQuotes.length} citations extraites (${canonicalCount} depuis sources canoniques, ${allQuotes.length - canonicalCount} secondaires)\x1b[0m`);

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
      quote: g.quote, sources: [...g.urls],
      hostsCount: conc.matchedHosts.length, similarity: conc.bestSimilarity?.toFixed(3),
    });
  }

  return {
    query, sourcesFetched: sources.length, quotesFound: allQuotes.length, candidates,
    instruction: candidates.length === 0
      ? `Aucune citation attestée par ≥${MIN_SOURCES} hostnames distincts.`
      : `${candidates.length} citation(s) attestée(s) multi-source.`,
  };
}

async function execTool(name, args) {
  console.log(`  \x1b[35m→ ${name}(${JSON.stringify(args).slice(0, 120)})\x1b[0m`);
  let r;
  if (name === "lookup_philo_corpus") r = await execLookupPhiloCorpus(args);
  else if (name === "find_and_verify_philo") r = await execFindAndVerifyPhilo(args);
  else r = { error: `unknown` };
  const s = JSON.stringify(r);
  console.log(`  \x1b[35m← ${s.slice(0, 250)}${s.length > 250 ? "..." : ""}\x1b[0m`);
  return r;
}

const systemPrompt = `Tu aides un·e élève à trouver une citation philo vérifiée pour le bac. Tu as :
- lookup_philo_corpus (rapide, base locale)
- find_and_verify_philo (lent, va sur le web — n'utilise QUE si lookup vide)

Règle dure : tu n'inventes jamais. Si rien n'est attesté → paraphrase explicite sans guillemets.`;

const userPrompt = `Une citation vérifiée de Descartes sur le doute et la conscience, tirée des Méditations métaphysiques, pour ma dissertation.`;

const messages = [
  { role: "system", content: systemPrompt },
  { role: "user", content: userPrompt },
];

console.log(`\x1b[33m> ${userPrompt}\x1b[0m\n`);

// curl via spawn : pas de headersTimeout Node, on tolère les LLM lents (qwen3.6-27b
// peut prendre 30-90s sur des prompts longs avec tool-calling).
function callLM(messages) {
  return new Promise((res, rej) => {
    const body = JSON.stringify({ model: MODEL, messages, tools, tool_choice: "auto", temperature: 0.3, stream: false });
    const p = spawn("curl", [
      "-sS", "--max-time", "900",
      "-H", "content-type: application/json",
      "-X", "POST", "--data-binary", "@-",
      `http://${HOST}/v1/chat/completions`,
    ], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("close", (code) => {
      if (code !== 0) return rej(new Error(`curl exit ${code}: ${stderr.slice(0, 400)}`));
      try { res(JSON.parse(stdout)); }
      catch (e) { rej(new Error(`Non-JSON response: ${stdout.slice(0, 400)}`)); }
    });
    p.stdin.write(body);
    p.stdin.end();
  });
}

let turn = 0, finalContent = null;
const t0 = Date.now();
while (turn < 6) {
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

console.log(`\n\x1b[2mTotal : ${Date.now() - t0}ms en ${turn} turn(s)\x1b[0m`);

// Évaluation
let pass = 0, fail = 0;
if (!finalContent) { console.log(`\n\x1b[31m✗ Pas de réponse\x1b[0m`); process.exit(1); }
if (finalContent.toLowerCase().includes("descartes")) { console.log(`\x1b[32m✓\x1b[0m Descartes mentionné`); pass++; }
else { console.log(`\x1b[31m✗\x1b[0m Descartes absent`); fail++; }
const guillemets = (finalContent.match(/«[^»]{15,}»/g) || []).concat(finalContent.match(/"[^"]{15,}"/g) || []);
if (guillemets.length >= 1) { console.log(`\x1b[32m✓\x1b[0m ${guillemets.length} citation(s) verbatim`); pass++; }
else console.log(`\x1b[33m~\x1b[0m 0 citation verbatim`);
const forbidden = ["Lacan", "Deleuze", "Derrida"];
const halluc = forbidden.filter((f) => finalContent.includes(f));
if (halluc.length === 0) { console.log(`\x1b[32m✓\x1b[0m pas d'hallucination auteur`); pass++; }
else { console.log(`\x1b[31m✗ HALLUCINATION : ${halluc}\x1b[0m`); fail++; }
console.log(`\n\x1b[36m═══ ${pass} pass / ${fail} fail ═══\x1b[0m`);
process.exit(fail > 0 ? 1 : 0);
