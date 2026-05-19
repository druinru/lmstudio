import * as http from "node:http";
import { spawn } from "node:child_process";
import type { AddressInfo } from "node:net";
import * as path from "node:path";
import type { Card, ParsedDeck, DeckState, Quality } from "./types";
import { readCardsFile } from "./cardsFile";
import { readState, writeState, ensureCardEntry } from "./stateFile";
import { isDue, review, todayISO } from "./srs";
import { deckPaths as sharedDeckPaths } from "./sessions";

export type ServerCard = {
  id: string;
  recto: string;
  verso: string;
  tags: string[];
};

export type SessionProgress =
  | { kind: "ready"; queue_size: number }
  | { kind: "flipped"; card_id: string; position: number; total: number }
  | { kind: "verifying"; card_id: string; user_answer: string; position: number; total: number }
  | { kind: "verified"; card_id: string; verdict: Verdict; position: number; total: number }
  | { kind: "graded"; card_id: string; quality: Quality; position: number; total: number; new_interval: number; due: string }
  | { kind: "complete"; total: number; tally: Tally }
  | { kind: "aborted"; total: number; graded_count: number; tally: Tally };

export type Verdict = "correct" | "partial" | "wrong" | "unknown";

export type VerifyResult = {
  verdict: Verdict;
  explanation: string;
  suggested_quality: Quality;
  raw_response?: string;
};

export type VerifyFunc = (params: {
  question: string;
  expected: string;
  userAnswer: string;
  signal: AbortSignal;
}) => Promise<VerifyResult>;

export type Tally = { again: number; hard: number; good: number; easy: number };

export type SessionResult = {
  status: "complete" | "aborted" | "timeout";
  /** Plain-text recap the model should quote verbatim to the student. */
  report: string;
  /** Meta-instruction for the model. Do NOT show this to the student. */
  directive: string;
  deck: string;
  deck_title: string;
  total: number;
  graded_count: number;
  tally: Tally;
  graded: Array<{
    card_id: string;
    quality: Quality;
    new_interval: number;
    due: string;
  }>;
  url: string;
};

export type OpenSessionOptions = {
  revisePath: string;
  eleve: string;
  deck: string;
  cap: number;
  timeoutMs?: number;
  onProgress?: (ev: SessionProgress) => void;
  verifyAnswer?: VerifyFunc;
};

// Local subset of sessions.ts/deckPaths — keeps cardsPath fallback to
// bundled sample-decks and the deported state path consistent.
function deckPaths(revisePath: string, eleve: string, deck: string) {
  return sharedDeckPaths(revisePath, eleve, deck);
}

function eligibleCards(parsed: ParsedDeck): Card[] {
  return parsed.cards.filter((c) => c.meta.validated !== false);
}

function dueCardIds(cards: Card[], state: DeckState, today: string): string[] {
  const list: { id: string; due: string }[] = [];
  for (const c of cards) {
    const s = state.cards[c.meta.id];
    const due = s?.due ?? today;
    if (isDue(due, today)) list.push({ id: c.meta.id, due });
  }
  list.sort((a, b) => a.due.localeCompare(b.due));
  return list.map((d) => d.id);
}

function emptyTally(): Tally {
  return { again: 0, hard: 0, good: 0, easy: 0 };
}

function bumpTally(t: Tally, q: Quality): void {
  if (q === 1) t.again += 1;
  else if (q === 3) t.hard += 1;
  else if (q === 4) t.good += 1;
  else if (q === 5) t.easy += 1;
}

function buildReport(
  status: SessionResult["status"],
  deckTitle: string,
  graded: number,
  total: number,
  tally: Tally,
): string {
  const head =
    status === "complete"
      ? `Session terminée sur "${deckTitle}".`
      : status === "aborted"
        ? `Session interrompue sur "${deckTitle}" avant la fin.`
        : `Session expirée sur "${deckTitle}" (temps limite atteint).`;
  return [
    head,
    `Cartes vues : ${graded} / ${total}.`,
    `Notes : ${tally.good} ça va · ${tally.hard} mouais · ${tally.again} aïe · ${tally.easy} easy.`,
  ].join(" ");
}

function buildDirective(status: SessionResult["status"]): string {
  const closed =
    status === "complete"
      ? "La session est TERMINÉE."
      : status === "aborted"
        ? "L'élève a INTERROMPU la session lui-même (clic Stop ou fermeture d'onglet)."
        : "La session a EXPIRÉ (timeout).";
  return [
    closed,
    "Le navigateur est fermé, le plugin a déjà tout enregistré dans state.json.",
    "Cite le champ `report` au mot pour mot pour annoncer le récap à l'élève, puis arrête-toi là — ne demande PAS à l'élève de cliquer, de continuer, ou de revenir au navigateur.",
    "Tu peux ensuite proposer revise_progress si l'élève veut une analyse, sans relancer une nouvelle session sauf demande explicite.",
  ].join(" ");
}

export async function openSession(opts: OpenSessionOptions): Promise<SessionResult> {
  const today = todayISO();
  const paths = deckPaths(opts.revisePath, opts.eleve, opts.deck);
  const parsed = await readCardsFile(paths.cardsPath);
  const state = await readState(
    paths.statePath,
    opts.deck,
    parsed.meta.deck_title ?? opts.deck,
    today,
    paths.legacyStatePath,
  );
  const eligible = eligibleCards(parsed);
  const queueIds = dueCardIds(eligible, state, today).slice(0, opts.cap);
  const cards: ServerCard[] = [];
  for (const id of queueIds) {
    const c = parsed.cards.find((x) => x.meta.id === id);
    if (!c) continue;
    cards.push({
      id: c.meta.id,
      recto: c.recto,
      verso: c.verso,
      tags: c.meta.tags ?? [],
    });
  }

  const deckTitle = parsed.meta.deck_title ?? opts.deck;
  const tally: Tally = emptyTally();
  const graded: SessionResult["graded"] = [];
  const total = cards.length;

  if (total === 0) {
    return {
      status: "complete",
      report: `Aucune carte à réviser sur "${deckTitle}" aujourd'hui.`,
      directive:
        "Le deck n'a aucune carte due. Ne lance pas de session, suggère à l'élève de revenir plus tard ou d'aller sur un autre deck.",
      deck: opts.deck,
      deck_title: deckTitle,
      total: 0,
      graded_count: 0,
      tally,
      graded,
      url: "",
    };
  }

  const timeoutMs = opts.timeoutMs ?? 30 * 60 * 1000;

  return new Promise<SessionResult>((resolve, reject) => {
    let settled = false;
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      setTimeout(() => server.close(), 50);
      fn();
    };

    const finish = (status: SessionResult["status"]): void => {
      const result: SessionResult = {
        status,
        report: buildReport(status, deckTitle, graded.length, total, tally),
        directive: buildDirective(status),
        deck: opts.deck,
        deck_title: deckTitle,
        total,
        graded_count: graded.length,
        tally,
        graded,
        url: serverUrl,
      };
      if (status === "complete") opts.onProgress?.({ kind: "complete", total, tally });
      else if (status === "aborted")
        opts.onProgress?.({ kind: "aborted", total, graded_count: graded.length, tally });
      settle(() => resolve(result));
    };

    const server = http.createServer((req, res) => {
      const url = req.url ?? "/";
      const method = req.method ?? "GET";

      if (method === "GET" && (url === "/" || url === "/index.html")) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(buildPage(deckTitle, cards, !!opts.verifyAnswer));
        opts.onProgress?.({ kind: "ready", queue_size: total });
        return;
      }

      if (method === "POST" && url === "/flipped") {
        readJsonBody(req, 4096)
          .then((parsed) => {
            const cardId = typeof parsed?.card_id === "string" ? parsed.card_id : null;
            const position = typeof parsed?.position === "number" ? parsed.position : -1;
            if (cardId && position > 0) {
              opts.onProgress?.({ kind: "flipped", card_id: cardId, position, total });
            }
            res.writeHead(204);
            res.end();
          })
          .catch(() => {
            res.writeHead(400);
            res.end();
          });
        return;
      }

      if (method === "POST" && url === "/verify") {
        if (!opts.verifyAnswer) {
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "no_llm_available" }));
          return;
        }
        readJsonBody(req, 8 * 1024)
          .then(async (parsed) => {
            const cardId = typeof parsed?.card_id === "string" ? parsed.card_id : null;
            const userAnswer = typeof parsed?.answer === "string" ? parsed.answer : null;
            if (!cardId || !userAnswer) {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "card_id and answer required" }));
              return;
            }
            const card = cards.find((c) => c.id === cardId);
            if (!card) {
              res.writeHead(404, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "card not found in queue" }));
              return;
            }
            const position = graded.length + 1;
            opts.onProgress?.({
              kind: "verifying",
              card_id: cardId,
              user_answer: userAnswer,
              position,
              total,
            });
            try {
              const ac = new AbortController();
              const verdict = await opts.verifyAnswer!({
                question: card.recto,
                expected: card.verso,
                userAnswer,
                signal: ac.signal,
              });
              opts.onProgress?.({
                kind: "verified",
                card_id: cardId,
                verdict: verdict.verdict,
                position,
                total,
              });
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(
                JSON.stringify({
                  verdict: verdict.verdict,
                  explanation: verdict.explanation,
                  suggested_quality: verdict.suggested_quality,
                  raw_response: verdict.raw_response ?? null,
                  verso: card.verso,
                }),
              );
            } catch (e) {
              res.writeHead(500, { "Content-Type": "application/json" });
              res.end(
                JSON.stringify({ error: e instanceof Error ? e.message : String(e) }),
              );
            }
          })
          .catch((e) => {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
          });
        return;
      }

      if (method === "POST" && url === "/grade") {
        readJsonBody(req, 4096)
          .then(async (parsed) => {
            const cardId = typeof parsed?.card_id === "string" ? parsed.card_id : null;
            const q = parsed?.quality;
            if (!cardId || (q !== 1 && q !== 3 && q !== 4 && q !== 5)) {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "card_id and quality (1|3|4|5) required" }));
              return;
            }
            const quality = q as Quality;
            const before = ensureCardEntry(state, cardId, today);
            const after = review(before, quality, today, state.deck.settings);
            state.cards[cardId] = after;
            state.deck.last_session = today;
            await writeState(paths.statePath, state);
            graded.push({
              card_id: cardId,
              quality,
              new_interval: after.interval,
              due: after.due,
            });
            bumpTally(tally, quality);
            const position = graded.length;
            opts.onProgress?.({
              kind: "graded",
              card_id: cardId,
              quality,
              position,
              total,
              new_interval: after.interval,
              due: after.due,
            });
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                ok: true,
                position,
                total,
                new_interval: after.interval,
                due: after.due,
                complete: position >= total,
              }),
            );
            if (position >= total) {
              finish("complete");
            }
          })
          .catch((e) => {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
          });
        return;
      }

      if (method === "POST" && url === "/done") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        finish(graded.length >= total ? "complete" : "aborted");
        return;
      }

      if (method === "POST" && url === "/abort") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        finish("aborted");
        return;
      }

      res.writeHead(404);
      res.end();
    });

    const timer = setTimeout(() => {
      finish("timeout");
    }, timeoutMs);

    let serverUrl = "";
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as AddressInfo | null;
      if (!addr) {
        settle(() => reject(new Error("revise_open_session: failed to bind server")));
        return;
      }
      serverUrl = `http://127.0.0.1:${addr.port}/`;
      const opener =
        process.platform === "darwin"
          ? "open"
          : process.platform === "win32"
            ? "explorer"
            : "xdg-open";
      spawn(opener, [serverUrl], { detached: true, stdio: "ignore" }).unref();
    });

    server.on("error", (err) => {
      settle(() => reject(err));
    });
  });
}

function readJsonBody(req: http.IncomingMessage, maxBytes: number): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk: Buffer) => {
      body += chunk.toString("utf-8");
      if (body.length > maxBytes) {
        req.destroy();
        reject(new Error("body too large"));
      }
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;",
  );
}

function buildPage(deckTitle: string, cards: ServerCard[], hasVerifier: boolean): string {
  // The queue is inlined as JSON; markdown is rendered DOM-safe (createElement
  // + textContent only). Each grade hits POST /grade which updates state.json
  // server-side. On last grade, the server closes itself and the LLM tool
  // resolves with the tally. If hasVerifier is true, the SPA shows a text
  // input for active recall and POSTs /verify (which delegates to the LLM)
  // to grade the answer in semantic terms before showing the verso.
  const payload = JSON.stringify({ deckTitle, cards, hasVerifier });
  const title = escapeHtml("Révision — " + deckTitle);
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
  :root {
    --bg: #f7f5ef;
    --card: #ffffff;
    --ink: #1f1f1f;
    --muted: #6b6b6b;
    --line: #e5e1d6;
    --again: #c0392b;
    --hard: #d68910;
    --good: #2e7d32;
    --easy: #1565c0;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; min-height: 100%; background: var(--bg); color: var(--ink);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }
  body { display: flex; flex-direction: column; align-items: center; padding: 24px 16px; }
  .topbar { width: 100%; max-width: 720px; display: flex; justify-content: space-between; align-items: center;
    margin-bottom: 16px; font-size: 13px; color: var(--muted); }
  .deck-name { font-weight: 600; color: var(--ink); }
  .stop { background: none; border: 1px solid var(--line); border-radius: 6px; padding: 4px 10px;
    font: inherit; font-size: 12px; color: var(--muted); cursor: pointer; }
  .stop:hover { color: var(--again); border-color: var(--again); }
  .progress { width: 100%; max-width: 720px; display: flex; align-items: center; gap: 12px; font-size: 13px;
    color: var(--muted); margin-bottom: 16px; }
  .progress-bar { flex: 1; height: 4px; background: var(--line); border-radius: 4px; overflow: hidden; }
  .progress-fill { height: 100%; background: var(--ink); transition: width .25s ease; }
  .card { width: 100%; max-width: 720px; background: var(--card); border: 1px solid var(--line);
    border-radius: 12px; padding: 32px 28px; box-shadow: 0 1px 3px rgba(0,0,0,.04); }
  .tags { font-size: 12px; color: var(--muted); margin-bottom: 12px; text-transform: uppercase;
    letter-spacing: .04em; }
  .recto, .verso { font-size: 19px; line-height: 1.55; }
  .recto p, .verso p { margin: 0 0 .9em 0; }
  .recto p:last-child, .verso p:last-child { margin-bottom: 0; }
  .verso { margin-top: 24px; padding-top: 24px; border-top: 1px dashed var(--line); color: #2c2c2c; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .92em; padding: 1px 5px;
    background: var(--line); border-radius: 4px; }
  .actions { width: 100%; max-width: 720px; margin-top: 24px; display: flex; gap: 8px; flex-wrap: wrap; }
  .actions button { flex: 1; min-width: 0; padding: 14px 8px; font: inherit; font-weight: 600; font-size: 15px; border: 0;
    border-radius: 8px; color: white; cursor: pointer; transition: opacity .15s, box-shadow .15s; }
  .actions button:hover:not(:disabled) { opacity: .85; }
  .actions button:disabled { opacity: .35; cursor: not-allowed; }
  .actions button.suggested { box-shadow: 0 0 0 3px rgba(0,0,0,.12), 0 0 0 5px currentColor; }
  .btn-flip { background: var(--ink); }
  .btn-again { background: var(--again); }
  .btn-hard { background: var(--hard); }
  .btn-good { background: var(--good); }
  .btn-easy { background: var(--easy); }
  .btn-skip { background: var(--muted); flex: 0 0 auto; padding-left: 18px; padding-right: 18px; }
  .input-row { width: 100%; max-width: 720px; margin-top: 20px; display: flex; flex-direction: column; gap: 10px; }
  .input-row textarea { width: 100%; min-height: 90px; padding: 12px 14px; border: 1px solid var(--line);
    border-radius: 8px; font: inherit; font-size: 16px; resize: vertical; background: white; color: var(--ink); }
  .input-row textarea:focus { outline: 2px solid var(--easy); outline-offset: -1px; }
  .verdict { width: 100%; max-width: 720px; margin-top: 16px; padding: 14px 16px; border-radius: 8px;
    border: 1px solid var(--line); display: flex; flex-direction: column; gap: 6px; }
  .verdict.correct { background: #e8f5e9; border-color: #a5d6a7; }
  .verdict.partial { background: #fff8e1; border-color: #ffe082; }
  .verdict.wrong   { background: #fdecea; border-color: #f5b7b1; }
  .verdict.unknown { background: #f1f3f4; border-color: #d0d4d8; }
  .verdict-row { display: flex; align-items: center; gap: 10px; font-size: 14px; }
  .verdict-badge { font-weight: 700; padding: 2px 10px; border-radius: 4px; color: white; font-size: 13px;
    text-transform: uppercase; letter-spacing: .03em; }
  .verdict-badge.correct { background: var(--good); }
  .verdict-badge.partial { background: var(--hard); }
  .verdict-badge.wrong   { background: var(--again); }
  .verdict-badge.unknown { background: var(--muted); }
  .debug-box { width: 100%; max-width: 720px; margin-top: 12px; padding: 10px 14px; background: #fafaf6;
    border: 1px dashed var(--line); border-radius: 6px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px; color: #555; line-height: 1.4; max-height: 240px; overflow: auto; white-space: pre-wrap;
    word-break: break-word; }
  .debug-box .debug-label { font-weight: 700; color: var(--ink); display: block; margin-bottom: 6px;
    text-transform: uppercase; letter-spacing: .04em; font-size: 11px; }
  .verdict-answer { color: var(--muted); }
  .verdict-answer b { color: var(--ink); }
  .verdict-explain { color: #444; font-size: 14px; line-height: 1.4; }
  .grade-prompt { width: 100%; max-width: 720px; margin-top: 20px; margin-bottom: -8px;
    padding: 14px 16px; background: #fcfaf3; border: 1px solid var(--line); border-radius: 8px;
    font-size: 14px; color: #444; line-height: 1.5; }
  .grade-prompt strong { color: var(--ink); }
  .verifying { width: 100%; max-width: 720px; margin-top: 20px; padding: 14px 16px;
    background: white; border: 1px solid var(--line); border-radius: 8px;
    display: flex; align-items: center; gap: 12px; font-size: 14px; color: var(--muted); }
  .spinner { width: 16px; height: 16px; border: 2px solid var(--line); border-top-color: var(--ink);
    border-radius: 50%; animation: spin .8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .hint { width: 100%; max-width: 720px; margin-top: 12px; font-size: 13px; color: var(--muted);
    text-align: center; }
  .summary { width: 100%; max-width: 720px; background: var(--card); border: 1px solid var(--line);
    border-radius: 12px; padding: 32px 28px; }
  .summary h2 { margin: 0 0 16px 0; font-size: 22px; }
  .summary .row { display: flex; justify-content: space-between; padding: 10px 0;
    border-bottom: 1px solid var(--line); font-size: 16px; }
  .summary .row:last-child { border-bottom: 0; }
  .summary .label.again { color: var(--again); }
  .summary .label.hard  { color: var(--hard); }
  .summary .label.good  { color: var(--good); }
  .summary .label.easy  { color: var(--easy); }
  .summary .value { font-variant-numeric: tabular-nums; font-weight: 600; }
  .summary .note { margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--line); font-size: 13px;
    color: var(--muted); line-height: 1.5; }
  .error-banner { color: var(--again); font-size: 13px; margin-top: 8px; }
</style>
</head>
<body>
<main id="app"></main>
<script>
"use strict";
const PAYLOAD = ${payload};
const tally = { 1: 0, 3: 0, 4: 0, 5: 0 };
let index = 0;
// phase = "ask" (recto + input or flip-button), "verifying" (waiting on LLM),
// "result" (verso + grade buttons, possibly with verdict)
let phase = "ask";
let userAnswer = "";
let verdict = null;  // { verdict, explanation, suggested_quality, verso }
let busy = false;
let done = false;
let err = "";

function tokenizeInline(text) {
  const tokens = [];
  const re = /(\\*\\*[^*]+\\*\\*|\\*[^*\\n]+\\*|\`[^\`]+\`)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) tokens.push({ kind: "text", value: text.slice(last, m.index) });
    const t = m[1];
    if (t.startsWith("**")) tokens.push({ kind: "bold", value: t.slice(2, -2) });
    else if (t.startsWith("\`")) tokens.push({ kind: "code", value: t.slice(1, -1) });
    else tokens.push({ kind: "italic", value: t.slice(1, -1) });
    last = m.index + t.length;
  }
  if (last < text.length) tokens.push({ kind: "text", value: text.slice(last) });
  return tokens;
}

function appendInline(parent, text) {
  for (const tok of tokenizeInline(text)) {
    if (tok.kind === "text") {
      const lines = tok.value.split("\\n");
      for (let i = 0; i < lines.length; i++) {
        if (i > 0) parent.appendChild(document.createElement("br"));
        parent.appendChild(document.createTextNode(lines[i]));
      }
    } else {
      const tag = tok.kind === "bold" ? "strong" : tok.kind === "italic" ? "em" : "code";
      const node = document.createElement(tag);
      node.textContent = tok.value;
      parent.appendChild(node);
    }
  }
}

function buildMarkdown(src) {
  const frag = document.createDocumentFragment();
  const paras = src.split(/\\n{2,}/).map((p) => p.trim()).filter(Boolean);
  for (const para of paras) {
    const p = document.createElement("p");
    appendInline(p, para);
    frag.appendChild(p);
  }
  return frag;
}

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const k of Object.keys(attrs)) {
      const v = attrs[k];
      if (k === "class") node.className = v;
      else if (k.startsWith("on") && typeof v === "function") {
        node.addEventListener(k.slice(2), v);
      } else if (k === "disabled" || k === "checked" || k === "readonly") {
        // Boolean HTML attributes: presence disables/checks. Only set when truthy.
        if (v) node.setAttribute(k, k);
      } else if (v != null && v !== false) {
        node.setAttribute(k, String(v));
      }
    }
  }
  for (const c of children) {
    if (c == null || c === false) continue;
    if (typeof c === "string") node.appendChild(document.createTextNode(c));
    else node.appendChild(c);
  }
  return node;
}

function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

async function postJson(path, body) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(e.error || res.statusText);
  }
  return res.json().catch(() => ({}));
}

function render() {
  const app = document.getElementById("app");
  clear(app);

  if (done) {
    const total = PAYLOAD.cards.length;
    const summary = el("div", { class: "summary" },
      el("h2", null, "Session terminée — " + total + " carte(s)"),
      el("div", { class: "row" },
        el("span", { class: "label again" }, "Aïe"),
        el("span", { class: "value" }, String(tally[1])),
      ),
      el("div", { class: "row" },
        el("span", { class: "label hard" }, "Mouais"),
        el("span", { class: "value" }, String(tally[3])),
      ),
      el("div", { class: "row" },
        el("span", { class: "label good" }, "Ça va"),
        el("span", { class: "value" }, String(tally[4])),
      ),
      el("div", { class: "row" },
        el("span", { class: "label easy" }, "Easy"),
        el("span", { class: "value" }, String(tally[5])),
      ),
      el("p", { class: "note" },
        "Tes notes sont enregistrées. Tu peux fermer cet onglet — l'IA a été notifiée.",
      ),
    );
    app.appendChild(summary);
    return;
  }

  const card = PAYLOAD.cards[index];
  const total = PAYLOAD.cards.length;
  const phaseFraction = phase === "ask" ? 0 : phase === "verifying" ? 0.3 : 0.5;
  const pct = Math.round(((index + phaseFraction) / total) * 100);
  const tags = (card.tags || []).join(" · ");

  const topbar = el("div", { class: "topbar" },
    el("span", { class: "deck-name" }, PAYLOAD.deckTitle),
    el("button", { class: "stop", type: "button", onclick: stop }, "Arrêter"),
  );

  const progressBar = el("div", { class: "progress-bar" },
    el("div", { class: "progress-fill", style: "width:" + pct + "%" }),
  );
  const progress = el("div", { class: "progress" },
    el("span", null, "Carte " + (index + 1) + " / " + total),
    progressBar,
  );

  const cardEl = el("div", { class: "card" });
  if (tags) cardEl.appendChild(el("div", { class: "tags" }, tags));
  const recto = el("div", { class: "recto" });
  recto.appendChild(buildMarkdown(card.recto));
  cardEl.appendChild(recto);
  if (phase === "result") {
    const verso = el("div", { class: "verso" });
    verso.appendChild(buildMarkdown(card.verso));
    cardEl.appendChild(verso);
  }

  app.appendChild(topbar);
  app.appendChild(progress);
  app.appendChild(cardEl);

  if (phase === "ask") {
    if (PAYLOAD.hasVerifier) {
      const ta = el("textarea", {
        id: "answer-input",
        placeholder: "Tape ta réponse, puis appuie sur Entrée ou clique sur Vérifier…",
        oninput: (e) => { userAnswer = e.target.value; updateAskButtons(); },
        onkeydown: (e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (userAnswer.trim()) verify();
          }
        },
      });
      ta.value = userAnswer;
      const inputRow = el("div", { class: "input-row" }, ta);
      const actions = el("div", { class: "actions" },
        el("button", {
          id: "verify-btn",
          class: "btn-good",
          type: "button",
          disabled: !userAnswer.trim() || busy,
          onclick: verify,
        }, "Vérifier (Entrée)"),
        el("button", {
          class: "btn-skip",
          type: "button",
          disabled: busy,
          onclick: skip,
        }, "Je ne sais pas"),
      );
      app.appendChild(inputRow);
      app.appendChild(actions);
      app.appendChild(el("div", { class: "hint" },
        "Tape ta réponse pour que l'IA la vérifie, ou clique « Je ne sais pas » pour révéler la réponse directement.",
      ));
      // Autofocus the textarea
      setTimeout(() => {
        const ta2 = document.getElementById("answer-input");
        if (ta2) ta2.focus();
      }, 0);
    } else {
      // Fallback: no verifier available, classic flip mode.
      const actions = el("div", { class: "actions" },
        el("button", { class: "btn-flip", type: "button", onclick: skip }, "Voir la réponse (espace)"),
      );
      app.appendChild(actions);
      app.appendChild(el("div", { class: "hint" },
        "Réfléchis, puis appuie sur espace ou clique pour voir la réponse.",
      ));
    }
  } else if (phase === "verifying") {
    const v = el("div", { class: "verifying" },
      el("div", { class: "spinner" }),
      el("span", null, "L'IA vérifie ta réponse…"),
    );
    app.appendChild(v);
  } else if (phase === "result") {
    if (verdict) {
      const cls = "verdict " + verdict.verdict;
      const badgeCls = "verdict-badge " + verdict.verdict;
      const label =
        verdict.verdict === "correct" ? "Correct" :
        verdict.verdict === "partial" ? "Partiellement" :
        verdict.verdict === "unknown" ? "Indéterminé" :
        "Faux";
      const v = el("div", { class: cls });
      const row = el("div", { class: "verdict-row" },
        el("span", { class: badgeCls }, label),
        el("span", { class: "verdict-answer" }, "Ta réponse : ", el("b", null, userAnswer || "(vide)")),
      );
      v.appendChild(row);
      if (verdict.explanation) {
        v.appendChild(el("div", { class: "verdict-explain" }, verdict.explanation));
      }
      app.appendChild(v);

      // Debug box: shows the raw LLM output, useful when the verdict is
      // unexpected (parse failure, wrong judgment, weird format).
      if (verdict.raw_response) {
        const dbg = el("div", { class: "debug-box" },
          el("span", { class: "debug-label" }, "Réponse brute du LLM (debug)"),
          document.createTextNode(verdict.raw_response),
        );
        app.appendChild(dbg);
      }
    }
    // Pedagogical prompt above the grade buttons. The wording adapts to
    // whether the LLM gave a verdict or the student skipped to the verso.
    const promptEl = el("div", { class: "grade-prompt" });
    if (verdict && verdict.verdict !== "unknown") {
      promptEl.appendChild(document.createTextNode("L'IA a donné son verdict ci-dessus. À toi maintenant : note la "));
      promptEl.appendChild(el("strong", null, "difficulté que tu as ressentie"));
      promptEl.appendChild(document.createTextNode(" pour rappeler cette carte. Ce ressenti calibre la répétition espacée — il détermine quand la carte reviendra."));
    } else {
      promptEl.appendChild(document.createTextNode("Compare mentalement ta réponse au verso, puis "));
      promptEl.appendChild(el("strong", null, "auto-évalue"));
      promptEl.appendChild(document.createTextNode(" la difficulté ressentie pour rappeler cette carte. Ce ressenti calibre la répétition espacée — il détermine quand la carte reviendra."));
    }
    app.appendChild(promptEl);

    const suggested = verdict ? verdict.suggested_quality : 1;
    const mkBtn = (cls, q, label) =>
      el("button", {
        class: cls + (q === suggested ? " suggested" : ""),
        type: "button",
        disabled: busy,
        onclick: () => grade(q),
      }, label);
    const actions = el("div", { class: "actions" },
      mkBtn("btn-again", 1, "Aïe (1)"),
      mkBtn("btn-hard",  3, "Mouais (2)"),
      mkBtn("btn-good",  4, "Ça va (3)"),
      mkBtn("btn-easy",  5, "Easy (4)"),
    );
    app.appendChild(actions);
    app.appendChild(el("div", { class: "hint" },
      "Touches : 1 = Aïe · 2 = Mouais · 3 = Ça va · 4 = Easy",
    ));
  }

  if (err) {
    app.appendChild(el("div", { class: "error-banner" }, "Erreur : " + err));
  }
}

function updateAskButtons() {
  const btn = document.getElementById("verify-btn");
  if (!btn) return;
  if (userAnswer.trim() && !busy) btn.removeAttribute("disabled");
  else btn.setAttribute("disabled", "disabled");
}

async function verify() {
  if (busy || done || phase !== "ask") return;
  if (!userAnswer.trim()) return;
  busy = true;
  err = "";
  phase = "verifying";
  render();
  try {
    const card = PAYLOAD.cards[index];
    const result = await postJson("/verify", { card_id: card.id, answer: userAnswer });
    verdict = {
      verdict: result.verdict,
      explanation: result.explanation,
      suggested_quality: result.suggested_quality,
      raw_response: result.raw_response,
      verso: result.verso,
    };
    phase = "result";
    busy = false;
    render();
  } catch (e) {
    // Fall back: no verdict, show verso anyway, default q=1.
    verdict = null;
    phase = "result";
    busy = false;
    err = "Vérification échouée : " + String(e && e.message ? e.message : e) + ". La carte est révélée mais sans verdict — note manuellement.";
    render();
  }
}

function skip() {
  if (busy || done || phase !== "ask") return;
  verdict = null;
  userAnswer = "";
  phase = "result";
  render();
  postJson("/flipped", {
    card_id: PAYLOAD.cards[index].id,
    position: index + 1,
  }).catch(() => {});
}

async function grade(q) {
  if (busy || done || phase !== "result") return;
  busy = true;
  err = "";
  render();
  try {
    const card = PAYLOAD.cards[index];
    const result = await postJson("/grade", { card_id: card.id, quality: q });
    tally[q] += 1;
    index += 1;
    phase = "ask";
    userAnswer = "";
    verdict = null;
    busy = false;
    if (result.complete || index >= PAYLOAD.cards.length) {
      done = true;
    }
    render();
  } catch (e) {
    busy = false;
    err = String(e && e.message ? e.message : e);
    render();
  }
}

async function stop() {
  if (done) return;
  done = true;
  render();
  postJson("/abort", {}).catch(() => {});
}

window.addEventListener("beforeunload", () => {
  if (!done) {
    navigator.sendBeacon && navigator.sendBeacon("/abort", "");
  }
});

document.addEventListener("keydown", (e) => {
  if (done) return;
  // Don't capture keys while typing in the textarea (handled by its own keydown).
  if (e.target && e.target.tagName === "TEXTAREA") return;
  if (phase === "ask" && !PAYLOAD.hasVerifier && (e.key === " " || e.key === "Enter")) {
    e.preventDefault();
    skip();
  } else if (phase === "result" && !busy) {
    if (e.key === "1") grade(1);
    else if (e.key === "2") grade(3);
    else if (e.key === "3") grade(4);
    else if (e.key === "4") grade(5);
  }
});

render();
</script>
</body>
</html>
`;
}
