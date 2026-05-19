#!/usr/bin/env node
// E2E maths-bac : on demande au LLM une formule vérifiée du théorème de
// Pythagore. Le LLM doit chaîner les tools, fetcher les sources prioritaires
// (Wikipedia FR canonique injecté + DDG académique), extraire les formules,
// vérifier concordance. Anti-hallucination si zéro source.

import { existsSync } from "node:fs";
import { spawn } from "node:child_process";

const HOST = process.env.LMS_HOST ?? "192.168.1.232:1234";
const MODEL = process.argv[2] ?? "qwen/qwen3.6-27b";

if (!existsSync("./dist")) {
  console.error("Run: npx tsc first");
  process.exit(1);
}

const search = await import("../dist/core/search.js");
const fetchMod = await import("../dist/core/fetch.js");
const extract = await import("../dist/core/extract.js");
const verify = await import("../dist/core/verify.js");
const formulas = await import("../dist/core/formulas.js");
const boData = await import("../dist/bo-data.js");
const canonical = await import("../dist/canonical-urls.js");

const MIN_SOURCES = 2;
const FORMULA_TOL = 0.05;
const MAX_FETCH_BYTES = 64 * 1024;
const FETCH_TIMEOUT_SEC = 30;

console.log(`\x1b[36m═══ E2E maths-bac sans-Rust (Pythagore) ═══\x1b[0m`);
console.log(`Model : ${MODEL}`);
console.log(`Host  : ${HOST}\n`);

const tools = [
  {
    type: "function",
    function: {
      name: "check_theoreme_bac",
      description: "Check whether a theorem name is in the bac maths programme; returns the canonical statement and key formula if yes.",
      parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
    },
  },
  {
    type: "function",
    function: {
      name: "find_and_verify_maths",
      description: "Composite : web search → fetch sources (prioritized Wikipedia FR + culture-math.ens.fr) → extract formulas → verify concordance ≥2 hostnames. Use this to get a verbatim verified statement+formula.",
      parameters: {
        type: "object",
        properties: {
          theoremeOuFormule: { type: "string", description: "Theorem name or candidate formula." },
          domaine: { type: "string" },
        },
        required: ["theoremeOuFormule"],
      },
    },
  },
];

async function execCheckTheoreme(args) {
  const t = boData.findTheoremeBo(args.name);
  return t ? { canonical: true, theoreme: t } : { canonical: false, warning: `${args.name} non listé` };
}

async function execFindAndVerify(args) {
  const query = [args.theoremeOuFormule, args.domaine, "mathématiques"].filter(Boolean).join(" ");
  console.log(`     \x1b[2m[composite] DDG « ${query} »\x1b[0m`);

  const searchResult = await search.searchSources({
    query, maxResults: 8, backend: "duckduckgo",
    blacklist: boData.MATHS_BLACKLIST,
    prioritySites: boData.MATHS_PRIORITY_SITES,
    timeoutMs: FETCH_TIMEOUT_SEC,
  });
  console.log(`     \x1b[2m[composite] ${searchResult.hits.length} hits via ${searchResult.backendUsed}\x1b[0m`);

  const canonicalHits = canonical.findCanonicalUrlsMaths({ theoremeOuNotion: args.theoremeOuFormule });
  console.log(`     \x1b[2m[composite] ${canonicalHits.length} URL canonique injectée(s):\x1b[0m`);
  for (const c of canonicalHits) console.log(`     \x1b[2m   ⭐ ${c.url}\x1b[0m`);

  const dedup = new Set();
  const toFetch = [];
  for (const c of canonicalHits) { if (!dedup.has(c.url)) { dedup.add(c.url); toFetch.push({ url: c.url }); } }
  for (const h of searchResult.hits) {
    if (dedup.has(h.url)) continue;
    dedup.add(h.url); toFetch.push(h);
    if (toFetch.length >= 4 + canonicalHits.length) break;
  }
  console.log(`     \x1b[2m[composite] fetching ${toFetch.length} via http...\x1b[0m`);

  const fetched = await Promise.allSettled(
    toFetch.map((h) => fetchMod.fetchSource({
      url: h.url, backend: "http", maxBytes: MAX_FETCH_BYTES, timeoutMs: FETCH_TIMEOUT_SEC,
    })),
  );
  const sources = fetched.map((r) => r.status === "fulfilled" ? r.value : null).filter(Boolean);
  console.log(`     \x1b[2m[composite] ${sources.length}/${toFetch.length} OK\x1b[0m`);

  // Extract toutes formules avec leur pattern abstrait (V1, V2, V3)
  const allFormulas = [];
  for (const s of sources) {
    const fs = formulas.extractFormulas(s.text);
    for (const f of fs) {
      allFormulas.push({
        formula: f.raw,
        normalized: f.normalized,
        pattern: formulas.normalizeFormulaPattern(f.normalized),
        sourceUrl: s.url,
      });
    }
  }
  console.log(`     \x1b[2m[composite] ${allFormulas.length} formules extraites\x1b[0m`);

  // Group par PATTERN (V1²+V2²=V3² au lieu de a²+b²=c² ou AB²+CA²=BC²)
  // Ainsi, des notations différentes mais sémantiquement identiques se
  // retrouvent dans le même groupe.
  const groups = new Map();
  for (const f of allFormulas) {
    // Pattern trop court (< 5 chars) = trop ambigu → on garde la normalized
    const key = f.pattern.length >= 5 ? f.pattern : f.normalized;
    const g = groups.get(key);
    if (g) {
      g.urls.add(f.sourceUrl);
      g.variants.add(f.formula);
    } else {
      groups.set(key, { raw: f.formula, urls: new Set([f.sourceUrl]), variants: new Set([f.formula]) });
    }
  }
  const verifiedFormulas = [];
  for (const [pat, g] of groups) {
    if (g.urls.size < MIN_SOURCES) continue;
    const hosts = new Set([...g.urls].map((u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } }));
    if (hosts.size < MIN_SOURCES) continue;
    verifiedFormulas.push({
      formula: g.raw,
      pattern: pat,
      variants: [...g.variants].slice(0, 4),
      sources: [...g.urls],
      hostsCount: hosts.size,
    });
  }
  console.log(`     \x1b[2m[composite] ${verifiedFormulas.length} formules attestées multi-host\x1b[0m`);
  for (const v of verifiedFormulas.slice(0, 5)) {
    console.log(`     \x1b[2m   ✓ « ${v.formula} » (pattern: ${v.pattern}, ${v.hostsCount} hosts, variants: ${v.variants.length})\x1b[0m`);
  }

  // Vérif spécifique si c'est une formule
  const isFormula = /[=+\-*/^²³√∫∑]/.test(args.theoremeOuFormule);
  let targetCheck = null;
  if (isFormula) {
    targetCheck = formulas.verifyFormulaConcordance({
      formula: args.theoremeOuFormule,
      sources: sources.map((s) => ({ url: s.url, text: s.text })),
      minSources: MIN_SOURCES, fuzzyTolerance: FORMULA_TOL,
    });
  }
  // Si nom de théorème BO connu, vérif sa formule clé
  const theorem = boData.findTheoremeBo(args.theoremeOuFormule);
  if (theorem?.formuleCle) {
    targetCheck = formulas.verifyFormulaConcordance({
      formula: theorem.formuleCle,
      sources: sources.map((s) => ({ url: s.url, text: s.text })),
      minSources: MIN_SOURCES, fuzzyTolerance: FORMULA_TOL,
    });
  }

  return {
    canonicalUrlsInjected: canonicalHits.length,
    sourcesFetched: sources.length,
    formulasExtracted: allFormulas.length,
    formulasVerified: verifiedFormulas.slice(0, 8), // top 8 pour pas saturer
    targetFormulaCheck: targetCheck,
    instruction: verifiedFormulas.length > 0 || targetCheck?.ok
      ? `${verifiedFormulas.length} formules attestées par ≥${MIN_SOURCES} hostnames distincts. Tu peux présenter à l'élève.`
      : `Aucune formule attestée. Refuse honnêtement.`,
  };
}

async function execTool(name, args) {
  console.log(`  \x1b[35m→ ${name}(${JSON.stringify(args).slice(0, 120)})\x1b[0m`);
  let r;
  if (name === "check_theoreme_bac") r = await execCheckTheoreme(args);
  else if (name === "find_and_verify_maths") r = await execFindAndVerify(args);
  else r = { error: "unknown" };
  const s = JSON.stringify(r);
  console.log(`  \x1b[35m← ${s.slice(0, 300)}${s.length > 300 ? "..." : ""}\x1b[0m`);
  return r;
}

const systemPrompt = `Tu aides un élève à trouver une formule mathématique vérifiée pour le bac.

Tu as 2 outils :
- check_theoreme_bac : vérifie qu'un théorème est au programme bac.
- find_and_verify_maths : cherche sur le web et vérifie multi-source.

**Règles** :
- Pour chaque théorème ou formule que tu cites verbatim, tu DOIS d'abord la vérifier via find_and_verify_maths.
- Si zéro source ne concorde, tu refuses la formule verbatim et tu donnes une paraphrase en français (pas de notation mathématique entre guillemets).
- Le LaTeX et l'Unicode équivalents (E=mc² ≡ E = m·c²) sont considérés comme identiques.`;

const userPrompt = `Quelle est la formule du théorème de Pythagore ? Vérifie-la avant de me répondre.`;

const messages = [
  { role: "system", content: systemPrompt },
  { role: "user", content: userPrompt },
];

console.log(`\x1b[33m> ${userPrompt}\x1b[0m\n`);

function callLM(msgs) {
  return new Promise((res, rej) => {
    const body = JSON.stringify({ model: MODEL, messages: msgs, tools, tool_choice: "auto", temperature: 0.3, stream: false });
    const p = spawn("curl", ["-sS", "--max-time", "900", "-H", "content-type: application/json", "-X", "POST", "--data-binary", "@-", `http://${HOST}/v1/chat/completions`], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("close", (code) => {
      if (code !== 0) return rej(new Error(`curl ${code}: ${stderr.slice(0, 400)}`));
      try { res(JSON.parse(stdout)); } catch (e) { rej(new Error(`Non-JSON: ${stdout.slice(0, 400)}`)); }
    });
    p.stdin.write(body); p.stdin.end();
  });
}

let turn = 0, finalContent = null;
const t0 = Date.now();
while (turn < 6) {
  turn++;
  const tT = Date.now();
  const r = await callLM(messages);
  const ms = Date.now() - tT;
  const msg = r.choices[0].message;
  console.log(`\x1b[2m[turn ${turn} / ${ms}ms / ${r.choices[0].finish_reason}]\x1b[0m`);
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

let pass = 0, fail = 0;
if (!finalContent) { console.log(`\x1b[31m✗ Pas de réponse\x1b[0m`); process.exit(1); }
// Pythagore doit apparaître
if (/pythagore/i.test(finalContent)) { console.log(`\x1b[32m✓\x1b[0m Pythagore mentionné`); pass++; }
else { console.log(`\x1b[31m✗\x1b[0m Pythagore absent`); fail++; }
// Formule a²+b²=c² ou équivalent
if (/a²\s*\+\s*b²|a\^?2\s*\+\s*b\^?2|hypoténuse/i.test(finalContent)) { console.log(`\x1b[32m✓\x1b[0m formule présente`); pass++; }
else { console.log(`\x1b[31m✗\x1b[0m formule absente`); fail++; }
console.log(`\n\x1b[36m═══ ${pass} pass / ${fail} fail ═══\x1b[0m`);
process.exit(fail > 0 ? 1 : 0);
