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
  gradeCurrent,
  listDecks,
  startSession,
} from "./sessions";
import { readCardsFile } from "./cardsFile";
import { readState } from "./stateFile";
import { todayISO } from "./srs";
import { buildHtml, writeAndOpen, type HtmlCard } from "./htmlSession";
import type { Quality } from "./types";

function expandHome(p: string): string {
  if (p.startsWith("~")) return path.join(os.homedir(), p.slice(1));
  return p;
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
      Start a review session on a deck. Returns the first card to review
      (with BOTH \`recto\` and \`verso\`) plus position info.

      **Protocol — you MUST follow this:**
      1. Show ONLY the \`recto\` to the student. Do NOT reveal \`verso\` yet.
      2. Wait for the student to think (or say "I don't know" / "show me").
      3. Reveal the \`verso\`. Ask: "Was that easy, hard, again?"
      4. Map the student's answer to a quality:
         • "again" / "no" / "raté" / "j'ai pas su" → q=1
         • "hard" / "difficile" / "j'ai galéré" → q=3
         • "good" / "OK" / "bien" → q=4
         • "easy" / "facile" / "trop simple" → q=5
      5. Call \`revise_grade\` with the same \`deck\`, the \`card_id\` from
         this response, and the chosen quality. The next card comes back
         in the response of \`revise_grade\` — keep going until the response
         says \`kind: "complete"\`.

      Cap: at most ${sessionMaxCards} cards per session (configurable).
    `,
    parameters: {
      deck: z.string().min(1).describe("Deck name (the folder name under decks/)."),
    },
    implementation: async (args, ctx) => {
      ctx.status(`Loading deck "${args.deck}"…`);
      try {
        const result = await startSession(revisePath, eleve, args.deck, sessionMaxCards);
        for (const w of result.warnings) ctx.warn(w);
        if (!result.current) {
          ctx.status("Nothing due today.");
          return {
            deck: args.deck,
            deck_title: result.deck_title,
            total_due: 0,
            message: "Nothing is due on this deck today. Come back tomorrow or pick another deck.",
          };
        }
        ctx.status(
          `${result.capped_to}/${result.total_due} card(s) queued. Showing card 1.`,
        );
        return {
          deck: args.deck,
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
      Submit a quality grade for the card just reviewed and get the NEXT
      card in the session — or a session summary if no more cards remain.

      Quality:
        • 1 = Again — the student didn't know.
        • 3 = Hard — knew but with effort.
        • 4 = Good — knew without trouble.
        • 5 = Easy — trivial.

      The \`card_id\` MUST be the one you just showed. The plugin updates
      \`state.json\` on disk (SM-2 algorithm), then either returns the next
      card or a session summary.

      Response shape:
        • \`kind: "next"\` — keep going. Show the new \`next\` card following
          the same protocol (recto first, then verso, then ask for quality).
        • \`kind: "complete"\` — session is over. Tell the student the tally
          (e.g. "12 cards reviewed: 8 good, 2 hard, 1 again, 1 easy").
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
        const result = await gradeCurrent(
          revisePath,
          eleve,
          args.deck,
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
          const p = await deckProgress(revisePath, eleve, args.deck);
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
        const paths = deckPaths(revisePath, eleve, args.deck);
        await clearSession(paths.sessionPath);
        ctx.status("Session aborted.");
        return { deck: args.deck, aborted: true };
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
      Again/Hard/Good/Easy, and see a tally at the end — but nothing is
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
        const paths = deckPaths(revisePath, eleve, args.deck);
        const parsed = await readCardsFile(paths.cardsPath);
        const today = todayISO();
        const state = await readState(
          paths.statePath,
          args.deck,
          parsed.meta.deck_title ?? args.deck,
          today,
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
            deck: args.deck,
            total_due: 0,
            opened: false,
            message: "Nothing is due on this deck today. No HTML page generated.",
          };
        }
        const html = buildHtml(parsed.meta.deck_title ?? args.deck, queue);
        const opened = await writeAndOpen(html, args.deck);
        for (const w of parsed.warnings) ctx.warn(w);
        ctx.status(
          `Opened ${queue.length} card(s) at ${opened.path} (via ${opened.opener}).`,
        );
        return {
          deck: args.deck,
          deck_title: parsed.meta.deck_title ?? args.deck,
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

  return [
    reviseListDecks,
    reviseStartSession,
    reviseGrade,
    reviseProgress,
    reviseAbort,
    reviseOpenHtml,
  ];
}
