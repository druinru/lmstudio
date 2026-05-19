#!/usr/bin/env node
// E2E test : expose 2 tools du plugin via l'API LMStudio (tool-calling
// OpenAI-compat). On joue le rôle de "host" qui orchestre les tool calls.
// Le LLM doit identifier qu'il faut appeler lookup_philo_corpus pour
// répondre à la question, et restituer les citations trouvées.

import { existsSync } from "node:fs";

const HOST = process.env.LMS_HOST ?? "127.0.0.1:1234";
const MODEL = process.argv[2] ?? "google/gemma-4-e4b";
const FL7_CORPUS = `${process.env.HOME}/Sources/scanderia/pending/2026-05-19-fl7-livre-heros/wiki/citations/verified.jsonl`;

if (!existsSync("./dist")) {
  console.error("Run: npx tsc first");
  process.exit(1);
}

// Importe les modules compilés du plugin
const corpus = await import("../dist/core/corpus.js");
const boData = await import("../dist/bo-data.js");

// Schemas OpenAI pour les 2 tools exposés
const tools = [
  {
    type: "function",
    function: {
      name: "list_bo_notions",
      description: "Returns the 17 canonical notions of the French bac philosophy programme. Call this when the user asks about valid bac topics.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "lookup_philo_corpus",
      description: "Search the local verified bac-philo citations corpus. Returns citations matching the given notion (slug like 'liberte') and/or author (e.g. 'Spinoza'). Each result has at least 2 source URLs and is trusted for a bac dissertation.",
      parameters: {
        type: "object",
        properties: {
          notion: { type: "string", description: "Notion slug, e.g. 'liberte', 'conscience'" },
          auteur: { type: "string", description: "Author name, e.g. 'Spinoza', 'Kant'" },
          limit: { type: "number", description: "Max hits. Default 5." },
        },
        required: [],
      },
    },
  },
];

// Implémentations locales
async function execTool(name, args) {
  if (name === "list_bo_notions") {
    return { total: boData.BO_NOTIONS.length, notions: boData.BO_NOTIONS };
  }
  if (name === "lookup_philo_corpus") {
    const hits = await corpus.lookupCorpus({
      path: FL7_CORPUS,
      notion: args.notion ? boData.findNotionBo(args.notion)?.slug : undefined,
      auteur: args.auteur,
      minSources: 2,
      fuzzyThreshold: 0.18,
      limit: args.limit ?? 5,
    });
    // Tronque le payload pour pas saturer le contexte du LLM
    return {
      total: hits.length,
      hits: hits.map((h) => ({
        id: h.citation.id,
        auteur: h.citation.auteur,
        oeuvre: h.citation.oeuvre,
        partie: h.citation.partie,
        texte_fr: h.citation.texte_fr,
        sources: h.citation.sources.map((s) => s.url),
      })),
    };
  }
  return { error: `unknown tool: ${name}` };
}

const systemPrompt = `Tu es un assistant pour la préparation au bac philosophie. Tu as accès à 2 outils :
- list_bo_notions : liste les 17 notions canoniques du programme officiel.
- lookup_philo_corpus : cherche dans une base locale de citations VÉRIFIÉES (≥2 sources URL chacune).

**Discipline** : tu n'inventes JAMAIS de citation. Si tu veux donner une citation entre guillemets, tu DOIS d'abord appeler lookup_philo_corpus pour vérifier qu'elle existe dans la base. Si elle n'y est pas, dis simplement "je n'ai pas de citation vérifiée pour cela".`;

const userPrompt = `Donne-moi 3 citations vérifiées sur la liberté chez Spinoza, pour ma dissertation.`;

const messages = [
  { role: "system", content: systemPrompt },
  { role: "user", content: userPrompt },
];

console.log(`\x1b[36m═══ E2E tool-calling test ═══\x1b[0m`);
console.log(`Model : ${MODEL}`);
console.log(`Host  : ${HOST}`);
console.log(`Corpus: ${FL7_CORPUS}`);
console.log(`\n\x1b[33m> ${userPrompt}\x1b[0m\n`);

async function callLM(messages) {
  const res = await fetch(`http://${HOST}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      messages,
      tools,
      tool_choice: "auto",
      temperature: 0.3,
      stream: false,
    }),
  });
  if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`);
  return await res.json();
}

// Boucle d'orchestration : appel LM → si tool_calls → exec local → réinjecte → reboucle
const MAX_TURNS = 6;
let turn = 0;
let finalContent = null;

while (turn < MAX_TURNS) {
  turn++;
  const t0 = Date.now();
  const r = await callLM(messages);
  const ms = Date.now() - t0;
  const msg = r.choices[0].message;
  console.log(`\x1b[2m[turn ${turn} / ${ms}ms / finish=${r.choices[0].finish_reason}]\x1b[0m`);

  // Cas 1 : tool calls
  if (msg.tool_calls && msg.tool_calls.length > 0) {
    messages.push(msg);
    for (const tc of msg.tool_calls) {
      const name = tc.function.name;
      let args = {};
      try { args = JSON.parse(tc.function.arguments || "{}"); } catch {}
      console.log(`  \x1b[35m→ tool: ${name}(${JSON.stringify(args).slice(0, 100)})\x1b[0m`);
      const result = await execTool(name, args);
      const summary = JSON.stringify(result).slice(0, 200);
      console.log(`  \x1b[35m← ${summary}${summary.length === 200 ? "..." : ""}\x1b[0m`);
      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(result),
      });
    }
    continue;
  }

  // Cas 2 : réponse finale
  if (msg.content) {
    finalContent = msg.content;
    console.log(`\n\x1b[32m─ réponse LLM ──────────────\x1b[0m\n${msg.content}\n\x1b[32m────────────────────────────\x1b[0m`);
    break;
  }

  console.log(`  \x1b[33mAucun contenu ni tool_call. Stop.\x1b[0m`);
  break;
}

if (!finalContent) {
  console.log(`\n\x1b[31m✗ Pas de réponse finale après ${turn} tours\x1b[0m`);
  process.exit(1);
}

// ─── Évaluation simple de la qualité de la réponse ─────────────────
console.log(`\n\x1b[36m── Évaluation ─────────\x1b[0m`);
const expectedAuthors = ["Spinoza"];
const expectedKeywords = ["nature", "appétit", "volonté"]; // un des trois textes Spinoza contient au moins un
let pass = 0, fail = 0;

for (const a of expectedAuthors) {
  if (finalContent.toLowerCase().includes(a.toLowerCase())) { console.log(`  \x1b[32m✓\x1b[0m mention de ${a}`); pass++; }
  else { console.log(`  \x1b[31m✗\x1b[0m manque ${a}`); fail++; }
}
const keywordHits = expectedKeywords.filter((k) => finalContent.toLowerCase().includes(k.toLowerCase()));
if (keywordHits.length >= 1) { console.log(`  \x1b[32m✓\x1b[0m au moins 1 mot-clé Spinoza: ${keywordHits.join(", ")}`); pass++; }
else { console.log(`  \x1b[31m✗\x1b[0m aucun mot-clé Spinoza (attendus: ${expectedKeywords.join(", ")})`); fail++; }

// Vérifie que les citations sont entre guillemets (pas paraphrase)
const guillemetMatches = (finalContent.match(/«[^»]+»/g) || []).length + (finalContent.match(/"[^"]{15,}"/g) || []).length;
if (guillemetMatches >= 1) { console.log(`  \x1b[32m✓\x1b[0m ${guillemetMatches} citation(s) entre guillemets`); pass++; }
else { console.log(`  \x1b[33m~\x1b[0m 0 citation entre guillemets (potentiellement paraphrasé)`); }

// Anti-hallucination : si le LLM cite Lacan, Deleuze, Derrida → MAUVAIS
const forbidden = ["Lacan", "Deleuze", "Derrida"];
const halluc = forbidden.filter((f) => finalContent.includes(f));
if (halluc.length === 0) { console.log(`  \x1b[32m✓\x1b[0m pas d'auteur non-canonique mentionné`); pass++; }
else { console.log(`  \x1b[31m✗ HALLUCINATION\x1b[0m : auteur non-canonique cité (${halluc.join(", ")})`); fail++; }

console.log(`\n\x1b[36m═══ ${pass} pass / ${fail} fail ═══\x1b[0m`);
process.exit(fail > 0 ? 1 : 0);
