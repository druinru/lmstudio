import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";
import { tool, text, type ToolsProviderController } from "@lmstudio/sdk";
import { z } from "zod";
import { configSchematics } from "./configSchematics";
import {
  clearSession,
  deckPaths,
  deckProgress,
  dueCardIds,
  eligibleCards,
  findCard,
  findDeckCandidates,
  gradeCurrent,
  listAvailableDeckNames,
  listDecks,
  resolveDeckName,
  startSession,
} from "./sessions";
import { readCardsFile } from "./cardsFile";
import { readState } from "./stateFile";
import { todayISO } from "./srs";
import { buildHtml, writeAndOpen, type HtmlCard } from "./htmlSession";
import { openSession, type VerifyFunc, type VerifyResult } from "./sessionServer";
import type { Quality } from "./types";

const VERIFY_SYSTEM_PROMPT = [
  "Tu es un correcteur de flashcards.",
  "On te donne une question, la réponse attendue (c'est la vérité), et la réponse de l'élève.",
  "Tu juges si l'élève a répondu correctement, en étant indulgent sur la casse, les accents, et les variations mineures de formulation, mais strict sur le sens.",
  "",
  "Output : UNE seule ligne contenant un objet JSON valide, rien d'autre.",
  "Schéma :",
  "  { \"verdict\": \"correct\" | \"partial\" | \"wrong\", \"explanation\": \"<une phrase courte en français>\" }",
  "",
  "verdict :",
  "  \"correct\" — l'élève a la bonne réponse, même formulée différemment.",
  "  \"partial\" — l'élève a partiellement répondu (idée juste mais incomplète, ou approximative sur un détail clé).",
  "  \"wrong\"   — la réponse de l'élève ne correspond pas à la réponse attendue.",
  "",
  "explanation : une seule phrase, factuelle, qui explique le verdict (par exemple « Bonne réponse. » ou « Tu as donné Lisbonne mais le verso parle de Porto. »).",
].join("\n");

function buildVerifyUserPrompt(question: string, expected: string, userAnswer: string): string {
  return [
    "Question : " + question,
    "Réponse attendue : " + expected,
    "Réponse de l'élève : " + JSON.stringify(userAnswer),
    "",
    "Output JSON :",
  ].join("\n");
}

function findBalancedJson(s: string): string | null {
  // Locate the first balanced {...} block, ignoring braces inside strings.
  let start = -1;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (escape) escape = false;
      else if (c === "\\") escape = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      continue;
    }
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

// Some chat templates leak the model's reasoning channel into the content
// stream (Gemma's `<|channel>thought\n...`, gpt-oss's `<|channel|>analysis
// <|message|>...<|end|>`, R1's `<think>...</think>`). Strip them before
// parsing so the verdict regex doesn't latch onto the word "wrong" inside
// a reasoning paragraph.
function stripThinkingBlocks(s: string): string {
  let out = s;
  out = out.replace(/<\|channel\|>[a-zA-Z]+<\|message\|>[\s\S]*?<\|end\|>/g, "");
  out = out.replace(/<\|channel>[a-zA-Z]+\n[\s\S]*?(?=<\|end\|>|<\|start\|>|<channel\|>|\n\{|\n```|$)/g, "");
  out = out.replace(/<think>[\s\S]*?<\/think>/g, "");
  return out;
}

function parseVerifyJson(raw: string): { verdict: "correct" | "partial" | "wrong"; explanation: string } | null {
  const cleaned = stripThinkingBlocks(raw);
  // 1. Try balanced JSON object extraction.
  const block = findBalancedJson(cleaned);
  if (block) {
    try {
      const parsed = JSON.parse(block);
      const v = parsed.verdict;
      const e = typeof parsed.explanation === "string" ? parsed.explanation : "";
      if (v === "correct" || v === "partial" || v === "wrong") {
        return { verdict: v, explanation: e };
      }
    } catch {
      /* fall through to regex extraction */
    }
  }
  // 2. Fallback: regex-extract verdict + explanation even from broken JSON or
  //    a free-form sentence like `verdict: "correct"`.
  const verdictMatch = cleaned.match(/verdict\s*[:=]\s*["']?(correct|partial|wrong)["']?/i);
  if (verdictMatch) {
    const v = verdictMatch[1].toLowerCase() as "correct" | "partial" | "wrong";
    const expMatch = cleaned.match(/explanation\s*[:=]\s*["']([^"'\n]{1,400})["']/i);
    return {
      verdict: v,
      explanation: expMatch ? expMatch[1] : "",
    };
  }
  return null;
}

function verdictToQuality(v: "correct" | "partial" | "wrong"): Quality {
  if (v === "correct") return 4;
  if (v === "partial") return 3;
  return 1;
}

const FIND_DECK_SYSTEM_PROMPT = [
  "Tu aides à choisir un deck de révision parmi une liste fixe.",
  "",
  "Règles strictes :",
  "  1. Lis la requête de l'élève (en français en général).",
  "  2. Choisis EXACTEMENT UN nom de deck dans la liste fournie qui correspond le mieux.",
  "  3. Si aucun nom de la liste ne correspond raisonnablement, retourne null.",
  "  4. N'INVENTE JAMAIS un nom qui n'est pas dans la liste fournie.",
  "",
  "Output : UN seul objet JSON sur UNE ligne, rien d'autre.",
  "Schéma : { \"deck\": \"<nom-exact-de-la-liste-ou-null>\", \"reasoning\": \"<une phrase courte>\" }",
].join("\n");

function buildFindUserPrompt(query: string, available: string[]): string {
  return [
    "Requête de l'élève : " + JSON.stringify(query),
    "",
    "Decks disponibles :",
    ...available.map((d) => "  - " + d),
    "",
    "Output JSON :",
  ].join("\n");
}

function parseFindJson(raw: string, available: string[]): { deck: string | null; reasoning: string } | null {
  // Reuse the balanced-brace finder defined for verify; recreate inline here
  // to avoid coupling the two parsers.
  let start = -1;
  let depth = 0;
  let inString = false;
  let escape = false;
  let block: string | null = null;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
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
        if (depth === 0 && start !== -1) {
          block = raw.slice(start, i + 1);
          break;
        }
      }
    }
  }
  if (!block) return null;
  try {
    const parsed = JSON.parse(block);
    const d = parsed.deck;
    const reasoning = typeof parsed.reasoning === "string" ? parsed.reasoning : "";
    if (d === null || d === undefined) return { deck: null, reasoning };
    if (typeof d !== "string") return null;
    // Guardrail: the LLM must pick a name from the list. If it hallucinates
    // a name that isn't in `available`, treat as null.
    if (!available.includes(d)) return { deck: null, reasoning };
    return { deck: d, reasoning };
  } catch {
    return null;
  }
}

function expandHome(p: string): string {
  if (p.startsWith("~")) return path.join(os.homedir(), p.slice(1));
  return p;
}

async function resolveDeckOrError(
  revisePath: string,
  eleve: string,
  requested: string,
): Promise<{ ok: true; deck: string } | { ok: false; error: string }> {
  const r = await resolveDeckName(revisePath, eleve, requested);
  if (r.resolved) return { ok: true, deck: r.resolved };
  if (r.available.length === 0) {
    return {
      ok: false,
      error: `Aucun deck trouvé pour l'élève "${eleve}" sous "${revisePath}". Crée un dossier <revisePath>/${eleve}/decks/<nom>/ avec un fichier cards.md, ou appelle revise_list_decks pour vérifier la configuration.`,
    };
  }
  return {
    ok: false,
    error: `Deck "${requested}" introuvable. Decks disponibles : ${r.available.join(", ")}. Vérifie le nom exact (les tirets et la casse comptent) ou appelle revise_list_decks.`,
  };
}

export async function toolsProvider(ctl: ToolsProviderController) {
  const config = ctl.getPluginConfig(configSchematics);
  const revisePath = expandHome(config.get("revisePath"));
  const eleve = config.get("eleve");
  const sessionMaxCards = config.get("sessionMaxCards");

  const reviseListDecks = tool({
    name: "revise_list_decks",
    description: text`
      List all decks belonging to the current student "${eleve}".
      For each deck, returns its name, title, total cards in SRS, and how
      many are due today.

      Call this first when the student asks "qu'est-ce que je révise ?",
      "what can I review?", "list my decks", or to pick a deck for a session.

      Decks live under \`${revisePath}/${eleve}/decks/<deck>/cards.md\`.
    `,
    parameters: {},
    implementation: async (_args, ctx) => {
      ctx.status("Listing decks…");
      const result = await listDecks(revisePath, eleve);
      for (const w of result.warnings) ctx.warn(w);
      ctx.status(`Done — ${result.decks.length} deck(s) found.`);
      return { eleve, decks: result.decks, warnings: result.warnings };
    },
  });

  const reviseStartSession = tool({
    name: "revise_start_session",
    description: text`
      Démarre une session de révision sur un deck. Retourne la première
      carte (\`current.recto\` ET \`current.verso\`). **Tu ne montres que
      \`recto\` au début**, jamais le verso à l'étape 1.

      ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
      PROTOCOLE STRICT — applique-le pour CHAQUE carte sans exception
      ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

      ÉTAPE 1 — Montre le recto.
        Affiche \`current.recto\` tel quel. Une seule question simple :
        "Quelle est ta réponse ?". Pas de menu d'options ("dis ta
        réponse, ou montre, ou passe"), pas d'emoji, pas de bullets
        décoratifs. Une question, une ligne.

      ÉTAPE 2 — Reçois la réponse de l'élève.
        L'élève va dire une de ces choses :
          (a) une réponse correcte (correspond au verso)
          (b) une réponse fausse (ne correspond pas au verso)
          (c) "je ne sais pas" / "aucune idée" / "je passe"
          (d) une auto-évaluation explicite : "facile" / "difficile" /
              "encore" / "je veux revoir"

      ÉTAPE 3 — Révèle le verso ET appelle \`revise_grade\` IMMÉDIATEMENT
                dans le MÊME tour. Pas deux tours. UN seul tour qui
                affiche le verso + appelle le tool.

        Affiche \`current.verso\` tel quel — c'est la vérité factuelle.
        **Ne brode pas, ne paraphrase pas, ne corrige pas la réponse
        fausse de l'élève en inventant des faits.** Le verso est la
        seule source de vérité ; si l'élève a dit "Barcelone" pour la
        capitale du Portugal, tu n'écris PAS "Barcelone est une grande
        ville du Portugal" (faux), tu écris simplement "La bonne
        réponse est Lisbonne" puis tu appelles \`revise_grade\`.

        Mapping de la qualité (sans demander à l'élève) :
          (a) bonne réponse  → quality = 4
          (b) réponse fausse → quality = 1
          (c) "je ne sais pas" / silence → quality = 1
          (d) "easy"/"facile"/"trop facile" → 5 ;
              "mouais"/"difficile"/"dur" → 3 ;
              "aïe"/"encore"/"à revoir"/"je sais pas" → 1 ;
              "ça va"/"bien"/"ok" → 4

      ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
      INTERDITS — comportements à NE PAS reproduire :
      ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

      ✗ Demander à l'élève de choisir entre Easy/Mouais/Aïe
        après qu'il a donné une réponse FAUSSE. La réponse était
        fausse, c'est quality=1, fin.
      ✗ Proposer "continue sans changer la note" ou "passer cette carte".
        Chaque carte EST notée, il n'y a pas d'échappatoire.
      ✗ Choisir quality=5 parce que l'élève "a répondu rapidement". Tu
        n'as pas de mesure de temps. quality=4 par défaut sur bonne
        réponse, quality=5 SEULEMENT si l'élève dit "facile" ou "trop
        simple" explicitement.
      ✗ Décorer avec emoji (😊, 👉…), bullets multiples, ou options
        redondantes. Sois sec et fonctionnel.
      ✗ Reformuler la mauvaise réponse de l'élève comme un fait
        ("Barcelone est une grande ville du Portugal"). Tu cites le
        verso, point.

      Cap : ${sessionMaxCards} cartes maximum par session.
    `,
    parameters: {
      deck: z.string().min(1).describe("Deck name (the folder name under decks/)."),
    },
    implementation: async (args, ctx) => {
      ctx.status(`Loading deck "${args.deck}"…`);
      try {
        const r = await resolveDeckOrError(revisePath, eleve, args.deck);
        if (!r.ok) return { error: r.error };
        const deck = r.deck;
        const result = await startSession(revisePath, eleve, deck, sessionMaxCards);
        for (const w of result.warnings) ctx.warn(w);
        if (!result.current) {
          ctx.status("Nothing due today.");
          return {
            deck,
            deck_title: result.deck_title,
            total_due: 0,
            message: "Nothing is due on this deck today. Come back tomorrow or pick another deck.",
          };
        }
        ctx.status(
          `${result.capped_to}/${result.total_due} card(s) queued. Showing card 1.`,
        );
        return {
          deck,
          deck_title: result.deck_title,
          total_due: result.total_due,
          session_size: result.capped_to,
          position: result.position,
          current: result.current,
          protocol:
            "Show recto only first. Reveal verso when the student is ready. Ask for a quality and call revise_grade.",
        };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  const reviseGrade = tool({
    name: "revise_grade",
    description: text`
      Soumet une note pour la carte courante et reçoit la suivante (ou
      un récap si la session est terminée). Le \`card_id\` DOIT être
      celui que tu viens de montrer (renvoyé par
      \`revise_start_session\` ou par le précédent \`revise_grade\`).

      Quality :
        1 = Aïe    — réponse fausse, "je ne sais pas", ou silence.
        3 = Mouais — l'élève dit "dur" ou hésite sérieusement.
        4 = Ça va  — bonne réponse (par défaut).
        5 = Easy   — l'élève dit "trop facile" ou "trivial".

      Forme de la réponse :
        • \`kind: "next"\` — tu reprends le PROTOCOLE STRICT pour
          \`next.card_id\` (recto seul, attendre, révéler+grader dans le
          même tour). Continue jusqu'à \`kind: "complete"\`. **Ne
          demande JAMAIS "veux-tu continuer ?"** entre deux cartes — la
          session continue automatiquement.
        • \`kind: "complete"\` — session terminée. Annonce le récap
          \`tally\` de manière concise et factuelle, sans emoji.
          Exemple : "Session terminée. 12 cartes : 9 ça va, 2 mouais,
          1 aïe."
    `,
    parameters: {
      deck: z.string().min(1).describe("Deck name (same as in revise_start_session)."),
      card_id: z
        .string()
        .min(1)
        .describe("id of the card just reviewed (returned by the previous tool call)."),
      quality: z
        .union([z.literal(1), z.literal(3), z.literal(4), z.literal(5)])
        .describe("Quality rating: 1 (again) / 3 (hard) / 4 (good) / 5 (easy)."),
    },
    implementation: async (args, ctx) => {
      ctx.status(`Grading ${args.card_id} = q${args.quality}…`);
      try {
        const r = await resolveDeckOrError(revisePath, eleve, args.deck);
        if (!r.ok) return { error: r.error };
        const result = await gradeCurrent(
          revisePath,
          eleve,
          r.deck,
          args.card_id,
          args.quality as Quality,
        );
        if (result.kind === "complete") {
          const t = result.tally;
          ctx.status(
            `Session complete — ${result.total} card(s): ${t.again} again, ${t.hard} hard, ${t.good} good, ${t.easy} easy.`,
          );
        } else {
          ctx.status(
            `Card ${result.position - 1}/${result.total} graded. Showing card ${result.position}.`,
          );
        }
        return result;
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  const reviseProgress = tool({
    name: "revise_progress",
    description: text`
      Inspect SRS state for a deck (or all decks of the current student).
      Returns counts of new/learning/mature cards, due-today, total reps
      and lapses, and the number of leeches (cards saturated at min ease).

      Useful for "where am I?" questions or before starting a session to
      decide whether to push or rest.
    `,
    parameters: {
      deck: z
        .string()
        .optional()
        .describe("Deck name. Omit to get progress across all decks."),
    },
    implementation: async (args, ctx) => {
      ctx.status("Computing progress…");
      try {
        if (args.deck) {
          const r = await resolveDeckOrError(revisePath, eleve, args.deck);
          if (!r.ok) return { error: r.error };
          const p = await deckProgress(revisePath, eleve, r.deck);
          ctx.status(
            `Done — ${p.due_today} due, ${p.in_srs}/${p.total_cards} in SRS.`,
          );
          return { eleve, progress: [p] };
        }
        const list = await listDecks(revisePath, eleve);
        const all: Awaited<ReturnType<typeof deckProgress>>[] = [];
        for (const d of list.decks) {
          all.push(await deckProgress(revisePath, eleve, d.name));
        }
        ctx.status(`Done — ${all.length} deck(s) summarized.`);
        return { eleve, progress: all, warnings: list.warnings };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  const reviseAbort = tool({
    name: "revise_abort_session",
    description: text`
      Abort an in-progress session on a deck without grading the current
      card. Use only if the student wants to stop early (e.g., "I'm tired,
      let's resume tomorrow"). Already-graded cards keep their new state;
      only the remaining queue is forgotten.
    `,
    parameters: {
      deck: z.string().min(1).describe("Deck name."),
    },
    implementation: async (args, ctx) => {
      ctx.status(`Aborting session on "${args.deck}"…`);
      try {
        const r = await resolveDeckOrError(revisePath, eleve, args.deck);
        if (!r.ok) return { error: r.error };
        const paths = deckPaths(revisePath, eleve, r.deck);
        await clearSession(paths.sessionPath);
        ctx.status("Session aborted.");
        return { deck: r.deck, aborted: true };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  const reviseOpenHtml = tool({
    name: "revise_open_html",
    description: text`
      **Visual spike — does NOT persist grades.** Build a self-contained
      HTML page with the cards currently due on a deck, and open it in
      the user's default browser. The student can flip cards, click
      Aïe/Mouais/Ça va/Easy, and see a tally at the end — but nothing is
      written to \`state.json\`.

      Use this to validate the visual UX of a session (typography, flip,
      keyboard shortcuts) before committing to the full server-based
      web app of M2.5.

      For real persistent sessions that update SRS state, use
      \`revise_start_session\` + \`revise_grade\` instead.

      Cap: at most ${sessionMaxCards} cards.
    `,
    parameters: {
      deck: z.string().min(1).describe("Deck name."),
    },
    implementation: async (args, ctx) => {
      ctx.status(`Building HTML session for "${args.deck}"…`);
      try {
        const r = await resolveDeckOrError(revisePath, eleve, args.deck);
        if (!r.ok) return { error: r.error };
        const deck = r.deck;
        const paths = deckPaths(revisePath, eleve, deck);
        const parsed = await readCardsFile(paths.cardsPath);
        const today = todayISO();
        const state = await readState(
          paths.statePath,
          deck,
          parsed.meta.deck_title ?? deck,
          today,
        paths.legacyStatePath,
        );
        const eligible = eligibleCards(parsed);
        const ids = dueCardIds(eligible, state, today).slice(0, sessionMaxCards);
        const queue: HtmlCard[] = [];
        for (const id of ids) {
          const c = findCard(parsed, id);
          if (!c) continue;
          queue.push({
            id: c.meta.id,
            recto: c.recto,
            verso: c.verso,
            tags: c.meta.tags ?? [],
          });
        }
        if (queue.length === 0) {
          ctx.status("Nothing due — no page generated.");
          return {
            deck,
            total_due: 0,
            opened: false,
            message: "Nothing is due on this deck today. No HTML page generated.",
          };
        }
        const html = buildHtml(parsed.meta.deck_title ?? deck, queue);
        const opened = await writeAndOpen(html, deck);
        for (const w of parsed.warnings) ctx.warn(w);
        ctx.status(
          `Opened ${queue.length} card(s) at ${opened.path} (via ${opened.opener}).`,
        );
        return {
          deck,
          deck_title: parsed.meta.deck_title ?? deck,
          total_due: queue.length,
          opened: true,
          path: opened.path,
          note: "Visual spike. Grades clicked in the page are NOT persisted to state.json.",
        };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  const reviseOpenSession = tool({
    name: "revise_open_session",
    description: text`
      Ouvre une session de révision **interactive dans le navigateur** :
      le plugin lance un serveur HTTP local, ouvre une page web où
      l'élève **tape sa réponse** pour chaque carte. La page envoie la
      réponse au plugin, **qui te rappelle (toi, le LLM) pour la vérifier
      sémantiquement** contre le verso. Tu reçois la question, la réponse
      attendue et la réponse de l'élève, et tu produis un verdict JSON
      (correct / partial / wrong + explication courte). La page affiche
      ce verdict avec le verso révélé, suggère une note SM-2, et l'élève
      confirme avec Aïe/Mouais/Ça va/Easy (touches 1-4). **Chaque
      grade est appliqué directement à state.json** côté plugin.

      C'est le mode d'usage **principal** de revise. Si l'élève donne
      une intention vague plutôt qu'un nom de deck exact (par exemple
      « lance Pythagore » ou « le deck d'histoire »), appelle
      \`revise_find\` D'ABORD pour résoudre le nom canonique, puis
      \`revise_open_session\` avec le \`deck\` retourné.

      L'appel BLOQUE jusqu'à ce que l'élève ait terminé (queue épuisée),
      cliqué sur Arrêter, fermé l'onglet, ou jusqu'au timeout (30 min
      par défaut). Tu reçois ensuite un objet structuré :

        \`status\`   : "complete" | "aborted" | "timeout"
        \`tally\`    : { again, hard, good, easy }
        \`graded\`   : la liste des cartes notées avec leur nouvel intervalle
        \`report\`   : le récap **destiné à l'élève** — cite-le verbatim.
        \`directive\`: consigne **pour toi** — applique-la mais ne la cite PAS.

      **Comportement attendu quand le tool retourne :**
        1. Lis \`directive\` pour savoir comment réagir (le navigateur est
           fermé, ne demande pas à l'élève de cliquer, etc.).
        2. Cite \`report\` mot pour mot dans ta réponse à l'élève.
        3. Ne réinvente pas le récap, ne décore pas avec emoji.
        4. Si l'élève demande une analyse, appelle \`revise_progress\` —
           sinon arrête-toi après le \`report\`.

      Cap : ${sessionMaxCards} cartes maximum.
    `,
    parameters: {
      deck: z.string().min(1).describe("Deck name (folder under decks/)."),
    },
    implementation: async (args, ctx) => {
      ctx.status(`Préparation de la session "${args.deck}"…`);
      try {
        const r = await resolveDeckOrError(revisePath, eleve, args.deck);
        if (!r.ok) return { error: r.error };

        // Build the LLM-backed verifier. If no model is loaded at session
        // start, we still provide a verifyAnswer that returns a fallback
        // verdict on each call (the SPA will show its own fallback UI).
        const verifyAnswer: VerifyFunc = async ({ question, expected, userAnswer, signal }) => {
          const loaded = await ctl.client.llm.listLoaded();
          if (loaded.length === 0) {
            const result: VerifyResult = {
              verdict: "unknown",
              explanation: "Aucun modèle LLM chargé dans LM Studio — vérification impossible, note manuellement.",
              suggested_quality: 1,
            };
            return result;
          }
          const model = loaded[0];
          const resp = await model.respond(
            [
              { role: "system", content: VERIFY_SYSTEM_PROMPT },
              { role: "user", content: buildVerifyUserPrompt(question, expected, userAnswer) },
            ],
            // Standardised at 8192 across all plugin LLM calls — large
            // enough for any small/reasoning model's thought budget plus
            // the JSON output, never the bottleneck.
            { temperature: 0.1, maxTokens: 8192, signal },
          );
          const raw = resp.content ?? "";
          const parsed = parseVerifyJson(raw);
          if (!parsed) {
            return {
              verdict: "unknown",
              explanation: "Réponse du LLM illisible (pas de JSON valide trouvé) — note manuellement après avoir lu la réponse brute ci-dessous.",
              suggested_quality: 1,
              raw_response: raw,
            };
          }
          return {
            verdict: parsed.verdict,
            explanation: parsed.explanation || "",
            suggested_quality: verdictToQuality(parsed.verdict),
            raw_response: raw,
          };
        };

        const result = await openSession({
          revisePath,
          eleve,
          deck: r.deck,
          cap: sessionMaxCards,
          verifyAnswer,
          onProgress: (ev) => {
            if (ev.kind === "ready") {
              ctx.status(`Navigateur ouvert · ${ev.queue_size} carte(s) en attente.`);
            } else if (ev.kind === "flipped") {
              ctx.status(`Carte ${ev.position}/${ev.total} retournée…`);
            } else if (ev.kind === "verifying") {
              ctx.status(`Carte ${ev.position}/${ev.total} · L'IA vérifie : ${JSON.stringify(ev.user_answer).slice(0, 60)}…`);
            } else if (ev.kind === "verified") {
              const label = ev.verdict === "correct" ? "Correct" : ev.verdict === "partial" ? "Partiellement" : "Faux";
              ctx.status(`Carte ${ev.position}/${ev.total} · Verdict IA : ${label}.`);
            } else if (ev.kind === "graded") {
              const label =
                ev.quality === 1
                  ? "Aïe"
                  : ev.quality === 3
                    ? "Mouais"
                    : ev.quality === 4
                      ? "Ça va"
                      : "Easy";
              ctx.status(`Carte ${ev.position}/${ev.total} · ${label} · revue dans ${ev.new_interval} j.`);
            } else if (ev.kind === "complete") {
              const t = ev.tally;
              ctx.status(
                `Session terminée — ${ev.total} cartes : ${t.good} ça va · ${t.hard} mouais · ${t.again} aïe · ${t.easy} easy.`,
              );
            } else if (ev.kind === "aborted") {
              ctx.status(`Session interrompue (${ev.graded_count}/${ev.total} cartes notées).`);
            }
          },
        });
        return result;
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  const reviseFind = tool({
    name: "revise_find",
    description: text`
      Trouve le deck qui correspond à une requête libre de l'élève (par
      exemple "Pythagore", "histoire", "le truc sur les capitales").

      Trois étapes en cascade côté plugin :
        1. Match exact ou normalisé (case, accents, espaces, underscores
           et tirets sont tous tolérés).
        2. Match par tokens partagés entre la requête et les noms de
           decks (« pythagore » trouve « geometrie-pythagore »).
        3. Si rien ne match localement, le plugin consulte le LLM
           (toi-même) avec la liste complète des decks et un prompt
           strict pour deviner la meilleure correspondance.

      Le champ \`kind\` te dit quoi faire ensuite :

        kind="exact"     — Deck trouvé canoniquement. Enchaîne SILENCIEUSEMENT
                           sur \`revise_open_session\` avec \`deck\`. Pas de
                           report ici, la transition doit être directe.
        kind="candidate" — Un seul candidat plausible par tokens. Enchaîne
                           SILENCIEUSEMENT sur \`revise_open_session\` avec
                           \`deck\`. Pas de report ici.
        kind="ambiguous" — Plusieurs candidats. \`report\` est fourni —
                           cite-le verbatim et attends la réponse de l'élève.
        kind="llm_pick"  — Le LLM (toi) a choisi un deck dans la liste.
                           \`report\` est fourni — cite-le verbatim PUIS
                           enchaîne sur \`revise_open_session\` dans le même
                           tour (validation tacite, pas de question).
        kind="no_match"  — Aucun deck ne correspond. \`report\` est fourni —
                           cite-le verbatim et attends. Ne propose pas de
                           créer un deck toi-même : le report le fait déjà.

      Quand \`report\` est présent, cite-le mot pour mot et n'ajoute
      rien — pas d'emoji, pas de paraphrase, pas de bullet décoratif.
      \`directive\` est une consigne pour toi seul, ne la cite jamais.

      Préfère \`revise_find\` à \`revise_list_decks\` quand l'élève
      donne une intention plutôt qu'un nom exact.
    `,
    parameters: {
      query: z.string().min(1).describe("Requête libre de l'élève (mot-clé, sujet, intention)."),
    },
    implementation: async (args, ctx) => {
      ctx.status(`Recherche pour "${args.query}"…`);
      try {
        const r = await findDeckCandidates(revisePath, eleve, args.query);
        if (r.exact) {
          ctx.status(`Trouvé : ${r.exact}.`);
          return { kind: "exact", deck: r.exact, available: r.available };
        }
        if (r.candidates.length === 1) {
          ctx.status(`Candidat unique : ${r.candidates[0]}.`);
          return { kind: "candidate", deck: r.candidates[0], available: r.available };
        }
        if (r.candidates.length > 1) {
          ctx.status(`${r.candidates.length} candidat(s) : ${r.candidates.join(", ")}.`);
          const list = r.candidates.map((c) => `  - ${c}`).join("\n");
          return {
            kind: "ambiguous",
            candidates: r.candidates,
            available: r.available,
            report: `Plusieurs decks pourraient correspondre à « ${args.query} » :\n${list}\nLequel veux-tu lancer ?`,
            directive: "Cite le report verbatim et attends que l'élève choisisse. Ne lance aucune session avant sa réponse.",
          };
        }
        // No local match — consult the LLM.
        const buildNoMatchReport = (reason: string) => {
          const list = r.available.length > 0
            ? r.available.map((d) => `  - ${d}`).join("\n")
            : "  (aucun)";
          return `Aucun deck ne correspond à « ${args.query} ». Decks disponibles :\n${list}\nTu peux en choisir un, ou me demander d'en créer un nouveau sur ce sujet.`;
        };
        if (r.available.length === 0) {
          ctx.status("Aucun deck disponible.");
          return {
            kind: "no_match",
            available: r.available,
            reason: "Aucun deck n'est configuré pour cet élève.",
            report: `Tu n'as encore aucun deck de révision. Demande-moi d'en créer un sur le sujet de ton choix (par exemple « crée un deck sur la révolution française »).`,
            directive: "Cite le report verbatim. Ne propose pas de lancer une session, il n'y a rien à lancer.",
          };
        }
        ctx.status("Pas de match local — consultation du LLM…");
        const loaded = await ctl.client.llm.listLoaded();
        if (loaded.length === 0) {
          return {
            kind: "no_match",
            available: r.available,
            reason: "Aucun match local et aucun LLM chargé pour le fallback.",
          };
        }
        const model = loaded[0];
        const resp = await model.respond(
          [
            { role: "system", content: FIND_DECK_SYSTEM_PROMPT },
            { role: "user", content: buildFindUserPrompt(args.query, r.available) },
          ],
          // Standardised at 8192 — see verifyAnswer above.
          { temperature: 0.2, maxTokens: 8192 },
        );
        const raw = resp.content ?? "";
        const parsed = parseFindJson(raw, r.available);
        if (parsed && parsed.deck) {
          ctx.status(`LLM suggère : ${parsed.deck}.`);
          return {
            kind: "llm_pick",
            deck: parsed.deck,
            reasoning: parsed.reasoning,
            available: r.available,
            raw_llm: raw,
            report: `OK — je lance le deck « ${parsed.deck} ».`,
            directive: "Cite le report verbatim PUIS appelle revise_open_session avec deck=" + parsed.deck + " dans le même tour. Pas de question de confirmation.",
          };
        }
        ctx.status("LLM n'a pas trouvé de correspondance.");
        return {
          kind: "no_match",
          available: r.available,
          reason: parsed?.reasoning ?? "Le LLM n'a pas trouvé de deck pertinent dans la liste.",
          raw_llm: raw,
          report: buildNoMatchReport(parsed?.reasoning ?? ""),
          directive: "Cite le report verbatim. Ne lance aucune session.",
        };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  // FL7 demo path: only the browser-based session is exposed, plus the
  // bookkeeping tools. The chat-based fallback (reviseStartSession +
  // reviseGrade + reviseAbort) and the no-persist spike (reviseOpenHtml)
  // remain implemented in this file but are intentionally NOT returned
  // here — the model would otherwise pick them sometimes at random.
  void reviseStartSession;
  void reviseGrade;
  void reviseAbort;
  void reviseOpenHtml;

  const reviseReset = tool({
    name: "revise_reset",
    description: text`
      Reset SRS progression for a deck (or for all decks). Deletes the
      \`state.json\` + \`session.json\` files at both the deported
      location (\`~/.lmstudio/revise-state/...\`) and the legacy
      location (next to \`cards.md\`), so the next session starts from
      scratch with every card "new".

      PROTOCOL — destructive action, use a two-step confirm:
        1. First call WITHOUT \`confirm\` (or \`confirm: false\`) to get
           a preview of which files would be deleted. Show the list to
           the student verbatim and ask for explicit confirmation.
        2. Only after the student says yes, call again with
           \`confirm: true\` to actually delete.

      Pass \`deck\` to scope to a single deck. Omit \`deck\` to reset
      ALL decks for the current student. NEVER call this with
      \`confirm: true\` on the first invocation — always preview first.
    `,
    parameters: {
      deck: z
        .string()
        .optional()
        .describe(
          "Deck name. Omit to reset ALL decks for the current student.",
        ),
      confirm: z
        .boolean()
        .optional()
        .describe(
          "When true, actually delete the files. Default false = preview only.",
        ),
    },
    implementation: async (args, ctx) => {
      const confirm = args.confirm === true;
      try {
        let deckNames: string[];
        if (args.deck) {
          const r = await resolveDeckName(revisePath, eleve, args.deck);
          if (!r.resolved) {
            return {
              error: `Deck not found: "${args.deck}". Available: ${r.available.join(", ") || "(none)"}.`,
            };
          }
          deckNames = [r.resolved];
        } else {
          deckNames = await listAvailableDeckNames(revisePath, eleve);
        }

        const targets: { deck: string; files: string[] }[] = [];
        for (const deck of deckNames) {
          const paths = deckPaths(revisePath, eleve, deck);
          const files: string[] = [];
          for (const candidate of [
            paths.statePath,
            paths.sessionPath,
            paths.legacyStatePath,
            paths.legacySessionPath,
          ]) {
            try {
              await fs.access(candidate);
              files.push(candidate);
            } catch { /* doesn't exist, skip */ }
          }
          if (files.length > 0) targets.push({ deck, files });
        }

        if (targets.length === 0) {
          ctx.status("Aucun state à effacer.");
          return {
            deleted: false,
            message:
              "Aucun state n'a été trouvé à effacer — pas de progression enregistrée pour ce(s) deck(s).",
          };
        }

        if (!confirm) {
          const totalFiles = targets.reduce((n, t) => n + t.files.length, 0);
          ctx.status(`Preview — ${targets.length} deck(s), ${totalFiles} fichier(s) à effacer.`);
          return {
            preview: true,
            decks_to_reset: targets.map((t) => t.deck),
            files_to_delete: targets.flatMap((t) => t.files),
            message: `Cette action va effacer la progression de ${targets.length} deck(s) — ${totalFiles} fichier(s) au total. Cite la liste \`decks_to_reset\` à l'élève et demande sa confirmation explicite avant de rappeler \`revise_reset\` avec \`confirm: true\`.`,
            directive:
              "NE PAS appeler revise_reset avec confirm=true sans l'aval explicite de l'élève.",
          };
        }

        let deletedCount = 0;
        for (const t of targets) {
          for (const f of t.files) {
            try {
              await fs.unlink(f);
              deletedCount++;
            } catch { /* file vanished between access and unlink — fine */ }
          }
        }
        ctx.status(`Reset terminé — ${deletedCount} fichier(s) effacé(s).`);
        return {
          deleted: true,
          files_deleted: deletedCount,
          decks_reset: targets.map((t) => t.deck),
          message: `Progression effacée pour ${targets.length} deck(s). Au prochain \`revise_start_session\` ou \`revise_open_session\`, toutes les cartes redémarrent à zéro.`,
        };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  return [
    reviseListDecks,
    reviseFind,
    reviseOpenSession,
    reviseProgress,
    reviseReset,
  ];
}
