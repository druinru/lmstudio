#!/usr/bin/env node
// Battery de tests des modules du plugin philo-citations-bac.
// Lance avec : node test/run-tests.mjs
// Ne nécessite PAS que le plugin tourne dans LMStudio — teste directement
// les fonctions Node compilées.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

// Pour importer du TS sans build, on compile à la volée vers dist/ puis on importe.
// Mais pour simplicité, on lance via npx tsc puis on require les .js compilés.

const t0 = Date.now();
const results = { pass: 0, fail: 0, errors: [] };

function ok(name) {
  console.log(`  \x1b[32m✓\x1b[0m ${name}`);
  results.pass++;
}
function fail(name, msg) {
  console.log(`  \x1b[31m✗\x1b[0m ${name}`);
  console.log(`     ${msg}`);
  results.fail++;
  results.errors.push({ name, msg });
}
function section(name) {
  console.log(`\n\x1b[36m── ${name} ─────────────────────\x1b[0m`);
}

// ─── Compile + require ─────────────────────────────────────────────
if (!existsSync("./dist")) {
  console.log("Compiling TypeScript first...");
  await new Promise((r, rj) => {
    const p = spawn("npx", ["tsc"], { stdio: "inherit" });
    p.on("close", (c) => c === 0 ? r() : rj(new Error("tsc failed")));
  });
}

const boData = await import("../dist/bo-data.js");
const extract = await import("../dist/core/extract.js");
const verify = await import("../dist/core/verify.js");
const corpus = await import("../dist/core/corpus.js");
const search = await import("../dist/core/search.js");
const fetchMod = await import("../dist/core/fetch.js");

// ─── 1. BO data ────────────────────────────────────────────────────
section("1. Données BO (17 notions + ~80 auteurs)");

if (boData.BO_NOTIONS.length === 17) ok("17 notions canoniques chargées");
else fail("17 notions", `got ${boData.BO_NOTIONS.length}`);

if (boData.BO_AUTEURS.length >= 75 && boData.BO_AUTEURS.length <= 85) ok(`${boData.BO_AUTEURS.length} auteurs canoniques (range 75-85)`);
else fail("auteurs canoniques", `got ${boData.BO_AUTEURS.length}`);

if (boData.findNotionBo("liberte")?.titre === "La liberté") ok("findNotionBo('liberte')");
else fail("findNotionBo('liberte')", "miss");

if (boData.findNotionBo("liberté")?.slug === "liberte") ok("findNotionBo('liberté') accent");
else fail("findNotionBo('liberté')", "miss");

const desirCheck = boData.isCanonicalBoNotion("désir");
if (desirCheck.canonical === false && desirCheck.warning) ok("isCanonicalBoNotion('désir') = false avec warning");
else fail("isCanonicalBoNotion('désir')", JSON.stringify(desirCheck));

const spinozaCheck = boData.isCanonicalBoAuthor("Spinoza");
if (spinozaCheck.canonical === true) ok("isCanonicalBoAuthor('Spinoza') = true");
else fail("Spinoza canonical", JSON.stringify(spinozaCheck));

const lacanCheck = boData.isCanonicalBoAuthor("Lacan");
if (lacanCheck.canonical === false && lacanCheck.warning?.includes("paraphrase")) ok("isCanonicalBoAuthor('Lacan') = false + warning paraphrase");
else fail("Lacan non-canonical", JSON.stringify(lacanCheck));

// ─── 2. Extract quotes ─────────────────────────────────────────────
section("2. Extraction de citations (regex)");

const sampleText = `
Comme l'écrit Spinoza dans l'Éthique : « Cette chose sera dite libre qui existe par la seule nécessité de sa nature. »
Et Rousseau ajoute : « L'homme est né libre, et partout il est dans les fers. »
Le texte continue ici sans citation.
`;
const quotes = extract.extractQuotes(sampleText);
if (quotes.length === 2) ok("2 citations extraites");
else fail("nombre citations", `got ${quotes.length}`);

if (quotes[0].attributedTo === "Spinoza") ok("attribution Spinoza détectée");
else fail("attribution Spinoza", `got ${quotes[0].attributedTo}`);

if (quotes[1].attributedTo === "Rousseau") ok("attribution Rousseau détectée");
else fail("attribution Rousseau", `got ${quotes[1].attributedTo}`);

const spinozaOnly = extract.extractQuotes(sampleText, { authorFilter: "Spinoza" });
if (spinozaOnly.length === 1) ok("authorFilter='Spinoza' filtre à 1");
else fail("authorFilter", `got ${spinozaOnly.length}`);

// ─── 3. Verify concordance ─────────────────────────────────────────
section("3. Vérification concordance multi-source");

// Cas positif : 2 sources de hosts différents avec verbatim
const verifOk = verify.verifyConcordance({
  quote: "L'homme est né libre, et partout il est dans les fers",
  sources: [
    { url: "https://fr.wikisource.org/wiki/Contrat_social", text: "Du contrat social. L'homme est né libre, et partout il est dans les fers." },
    { url: "https://philolog.fr/rousseau", text: "Rousseau écrit : L'homme est né libre, et partout il est dans les fers." },
  ],
  minSources: 2,
  fuzzyThreshold: 0.18,
});
if (verifOk.ok) ok("Concordance OK pour citation Rousseau réelle");
else fail("verify positive", verifOk.reason);

// Cas négatif : même host
const verifSameHost = verify.verifyConcordance({
  quote: "L'homme est né libre, et partout il est dans les fers",
  sources: [
    { url: "https://philolog.fr/page1", text: "L'homme est né libre, et partout il est dans les fers." },
    { url: "https://philolog.fr/page2", text: "L'homme est né libre, et partout il est dans les fers." },
  ],
  minSources: 2,
  fuzzyThreshold: 0.18,
});
if (!verifSameHost.ok && verifSameHost.reason.includes("host")) ok("Refus quand même hostname (anti-trichage)");
else fail("verify same-host refusal", JSON.stringify(verifSameHost));

// Cas négatif : verbatim absent
const verifMiss = verify.verifyConcordance({
  quote: "Cette citation n'existe pas dans les sources, c'est de l'invention pure",
  sources: [
    { url: "https://a.example.com", text: "Texte sans rapport." },
    { url: "https://b.example.com", text: "Autre texte sans rapport." },
  ],
  minSources: 2,
  fuzzyThreshold: 0.18,
});
if (!verifMiss.ok) ok("Refus quand verbatim absent (anti-hallucination)");
else fail("verify miss refusal", JSON.stringify(verifMiss));

// ─── 4. Corpus FL7 lookup ──────────────────────────────────────────
section("4. Corpus FL7 (lookup verified.jsonl)");

const fl7Corpus = `${process.env.HOME}/Sources/scanderia/pending/2026-05-19-fl7-livre-heros/wiki/citations/verified.jsonl`;
const loaded = await corpus.loadCorpus(fl7Corpus, { minSources: 2 });
if (loaded.length === 15) ok(`15 citations FL7 chargées (filtrées sur >=2 sources)`);
else fail("corpus FL7 count", `got ${loaded.length}`);

const libertyHits = await corpus.lookupCorpus({
  path: fl7Corpus,
  notion: "liberte",
  minSources: 2,
  fuzzyThreshold: 0.18,
  limit: 20,
});
if (libertyHits.length === 15) ok(`15 hits liberté (toutes les citations ont la notion liberté)`);
else fail("lookup liberté", `got ${libertyHits.length}`);

const spinozaHits = await corpus.lookupCorpus({
  path: fl7Corpus,
  auteur: "Spinoza",
  minSources: 2,
  fuzzyThreshold: 0.18,
  limit: 10,
});
if (spinozaHits.length === 3) ok(`3 hits Spinoza (lettre 58 + éth I déf 7 + éth II prop 48)`);
else fail("lookup Spinoza", `got ${spinozaHits.length}`);

const fuzzyHits = await corpus.lookupCorpus({
  path: fl7Corpus,
  query: "l'homme est né libre",
  minSources: 2,
  fuzzyThreshold: 0.18,
  limit: 3,
});
if (fuzzyHits.length > 0 && fuzzyHits[0].citation.auteur.includes("Rousseau")) ok(`Fuzzy query trouve Rousseau en premier (similarity=${fuzzyHits[0].similarity.toFixed(3)})`);
else fail("fuzzy lookup", JSON.stringify(fuzzyHits.slice(0, 1)));

// ─── 5. Search backend (probe, pas un fetch réel) ──────────────────
section("5. Search backend disponibilité");

// On vérifie juste que la fonction ne throw pas — pas de vrai search
try {
  const r = await search.searchSources({
    query: "Spinoza liberté",
    maxResults: 2,
    backend: "duckduckgo",
    blacklist: ["babelio.com"],
    timeoutMs: 15,
  });
  if (Array.isArray(r.hits)) ok(`DuckDuckGo fallback réactif (${r.hits.length} hits, backend=${r.backendUsed})`);
  else fail("DDG hits array", JSON.stringify(r));
} catch (e) {
  console.log(`  \x1b[33m~\x1b[0m DuckDuckGo échec (network ?): ${e.message}`);
}

// ─── Résumé ────────────────────────────────────────────────────────
const ms = Date.now() - t0;
console.log(`\n\x1b[36m═══ Total : ${results.pass} pass, ${results.fail} fail en ${ms}ms ═══\x1b[0m`);
if (results.fail > 0) {
  console.log("Échecs :");
  for (const e of results.errors) console.log(`  - ${e.name}: ${e.msg}`);
  process.exit(1);
}
