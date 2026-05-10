// Local HTTP server that serves a single-page validation UI. The parent
// reviews each pending card (validated:false) and clicks
// Accept / Reject / Edit-then-Accept. When the parent clicks "Terminé",
// the server applies the decisions to cards.md and resolves.
//
// Mirrors the pattern of revise/sessionServer.ts: ephemeral 127.0.0.1
// server bound to a free port, opens the browser via `open` / `xdg-open`
// / `explorer`, blocks the caller until done / timeout / abort.

import * as http from "node:http";
import { spawn } from "node:child_process";
import type { AddressInfo } from "node:net";
import {
  applyValidationDecisions,
  readPendingCards,
} from "./cardsWriter";
import type { Card } from "./types";

const TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes

export type ValidateProgressEvent =
  | { kind: "ready"; queue_size: number; url: string }
  | { kind: "decided"; position: number; total: number; decision: "accept" | "reject"; edited: boolean }
  | { kind: "complete"; accepted: number; rejected: number; edited: number }
  | { kind: "aborted"; decided_count: number; total: number };

export type ValidateResult = {
  status: "complete" | "aborted" | "timeout";
  deck: string;
  deck_title: string;
  total: number;
  accepted: number;
  rejected: number;
  edited: number;
  pending: number; // cards still validated:false (parent left some undecided)
  report: string;
  directive: string;
};

export type ValidateOptions = {
  revisePath: string;
  eleve: string;
  deck: string;
  onProgress?: (ev: ValidateProgressEvent) => void;
};

type Decision = { decision: "accept" | "reject"; recto?: string; verso?: string };

function openBrowser(url: string): { ok: boolean; opener: string } {
  const platform = process.platform;
  const opener = platform === "darwin" ? "open" : platform === "win32" ? "explorer" : "xdg-open";
  try {
    const child = spawn(opener, [url], { stdio: "ignore", detached: true });
    child.unref();
    return { ok: true, opener };
  } catch {
    return { ok: false, opener };
  }
}

function escapeForTemplate(s: string): string {
  // Embedded as a JS string literal inside the SPA HTML; backslashes and
  // backticks would break the template. JSON.stringify handles all that.
  return JSON.stringify(s);
}

export async function openValidationSession(opts: ValidateOptions): Promise<ValidateResult> {
  const pending = await readPendingCards(opts.revisePath, opts.eleve, opts.deck);
  const queue: Card[] = pending.cards;
  const deckTitle = pending.deck_title;

  if (queue.length === 0) {
    return {
      status: "complete",
      deck: opts.deck,
      deck_title: deckTitle,
      total: 0,
      accepted: 0,
      rejected: 0,
      edited: 0,
      pending: 0,
      report: `Aucune carte en attente de validation sur « ${deckTitle} ».`,
      directive: "Le deck n'a pas de carte validated:false. Inutile d'ouvrir le navigateur.",
    };
  }

  const decisions = new Map<string, Decision>();
  let resolveOuter!: (r: ValidateResult) => void;
  let timeoutHandle: NodeJS.Timeout | null = null;
  const result = new Promise<ValidateResult>((res) => {
    resolveOuter = res;
  });

  const finish = async (status: "complete" | "aborted" | "timeout"): Promise<void> => {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    try {
      const applied = await applyValidationDecisions(
        opts.revisePath,
        opts.eleve,
        opts.deck,
        decisions,
      );
      const remainingPending = queue.length - decisions.size;
      const lines: string[] = [];
      if (status === "complete") {
        lines.push(`Validation de « ${deckTitle} » terminée.`);
      } else if (status === "aborted") {
        lines.push(`Validation de « ${deckTitle} » interrompue.`);
      } else {
        lines.push(`Validation de « ${deckTitle} » expirée (timeout 30 min).`);
      }
      lines.push(`Cartes acceptées : ${applied.accepted}`);
      lines.push(`Cartes rejetées : ${applied.rejected}`);
      if (applied.edited > 0) lines.push(`Modifications appliquées : ${applied.edited}`);
      if (remainingPending > 0) {
        lines.push(`Cartes encore en attente (validated:false) : ${remainingPending} — appelle revise_prepare_validate pour reprendre.`);
      }
      const report = lines.join("\n");
      const directive = status === "complete"
        ? "Cite le report verbatim. La session est terminée et le navigateur fermé."
        : "Cite le report verbatim. Suggère à l'élève/parent d'appeler revise_prepare_validate pour reprendre la validation, sauf s'il dit qu'il a fini.";
      opts.onProgress?.({
        kind: status === "aborted" || status === "timeout" ? "aborted" : "complete",
        ...(status === "complete"
          ? { accepted: applied.accepted, rejected: applied.rejected, edited: applied.edited }
          : { decided_count: decisions.size, total: queue.length }),
      } as ValidateProgressEvent);
      resolveOuter({
        status,
        deck: opts.deck,
        deck_title: deckTitle,
        total: queue.length,
        accepted: applied.accepted,
        rejected: applied.rejected,
        edited: applied.edited,
        pending: remainingPending,
        report,
        directive,
      });
    } catch (e) {
      resolveOuter({
        status,
        deck: opts.deck,
        deck_title: deckTitle,
        total: queue.length,
        accepted: 0,
        rejected: 0,
        edited: 0,
        pending: queue.length,
        report: `Erreur lors de l'application des décisions : ${e instanceof Error ? e.message : String(e)}`,
        directive: "Cite le report verbatim. Demande au parent de vérifier le fichier cards.md à la main.",
      });
    }
  };

  const server = http.createServer(async (req, res) => {
    const url = req.url ?? "/";
    try {
      if (req.method === "GET" && (url === "/" || url === "/index.html")) {
        const html = renderSpa(deckTitle, queue);
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
        return;
      }
      if (req.method === "POST" && url === "/decide") {
        const body = await readBody(req);
        const data = JSON.parse(body) as {
          id?: string;
          decision?: "accept" | "reject";
          recto?: string;
          verso?: string;
        };
        if (!data.id || (data.decision !== "accept" && data.decision !== "reject")) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "id and decision (accept|reject) required" }));
          return;
        }
        if (!queue.some((c) => c.meta.id === data.id)) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "unknown card id" }));
          return;
        }
        const original = queue.find((c) => c.meta.id === data.id)!;
        const edited =
          (typeof data.recto === "string" && data.recto !== original.recto) ||
          (typeof data.verso === "string" && data.verso !== original.verso);
        decisions.set(data.id, {
          decision: data.decision,
          recto: typeof data.recto === "string" ? data.recto : undefined,
          verso: typeof data.verso === "string" ? data.verso : undefined,
        });
        const position = decisions.size;
        opts.onProgress?.({
          kind: "decided",
          position,
          total: queue.length,
          decision: data.decision,
          edited,
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, position, total: queue.length }));
        return;
      }
      if (req.method === "POST" && url === "/done") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        server.close();
        await finish("complete");
        return;
      }
      if (req.method === "POST" && url === "/abort") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        server.close();
        await finish("aborted");
        return;
      }
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
    } catch (e) {
      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end(e instanceof Error ? e.message : String(e));
    }
  });

  await new Promise<void>((res) => server.listen(0, "127.0.0.1", res));
  const addr = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${addr.port}/`;
  openBrowser(url);
  opts.onProgress?.({ kind: "ready", queue_size: queue.length, url });

  timeoutHandle = setTimeout(async () => {
    server.close();
    await finish("timeout");
  }, TIMEOUT_MS);

  return result;
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

function renderSpa(deckTitle: string, cards: Card[]): string {
  // Cards are passed as a JSON literal embedded in the script. The SPA
  // renders them using createElement + textContent only — no innerHTML,
  // no eval, no template injection.
  const cardsJson = JSON.stringify(
    cards.map((c) => ({
      id: c.meta.id,
      recto: c.recto,
      verso: c.verso,
      source: c.meta.source ?? "",
      tags: c.meta.tags ?? [],
    })),
  );
  const titleEsc = escapeForTemplate(deckTitle);
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Validation — ${escapeHtml(deckTitle)}</title>
<style>
  :root {
    --bg: #0f1419;
    --panel: #1a2027;
    --text: #e6e6e6;
    --muted: #8a99a8;
    --accent: #5dade2;
    --accept: #2ecc71;
    --reject: #e74c3c;
    --edit: #f39c12;
    --border: #2a3340;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 0; background: var(--bg); color: var(--text);
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    line-height: 1.5; min-height: 100vh;
  }
  .wrap { max-width: 820px; margin: 0 auto; padding: 24px 18px 80px; }
  h1 { margin: 0 0 4px; font-size: 22px; font-weight: 600; }
  .deck-title { color: var(--accent); }
  .progress { color: var(--muted); margin: 0 0 18px; font-size: 14px; }
  .card {
    background: var(--panel); border: 1px solid var(--border); border-radius: 8px;
    padding: 18px 20px; margin-bottom: 16px;
  }
  .label {
    color: var(--muted); font-size: 12px; text-transform: uppercase;
    letter-spacing: 0.05em; margin: 14px 0 6px;
  }
  .label:first-child { margin-top: 0; }
  .content {
    background: #0a0e13; border: 1px solid var(--border); border-radius: 6px;
    padding: 12px 14px; min-height: 36px; white-space: pre-wrap;
    font-size: 15px;
  }
  textarea.content {
    width: 100%; resize: vertical; min-height: 80px; color: var(--text);
    font-family: inherit; font-size: 15px;
  }
  .source {
    font-size: 13px; color: var(--muted); font-style: italic;
    margin-top: 4px; padding: 6px 10px; background: #0a0e13;
    border-left: 3px solid var(--accent); border-radius: 0 4px 4px 0;
  }
  .actions { display: flex; gap: 10px; margin-top: 16px; flex-wrap: wrap; }
  button {
    padding: 10px 18px; border: 1px solid var(--border); border-radius: 6px;
    background: var(--panel); color: var(--text); cursor: pointer;
    font-size: 14px; font-weight: 500; transition: opacity 0.1s;
  }
  button:hover { opacity: 0.85; }
  button.primary-accept { background: var(--accept); color: #0a0e13; border-color: var(--accept); }
  button.primary-reject { background: var(--reject); color: white; border-color: var(--reject); }
  button.primary-edit { background: var(--edit); color: #0a0e13; border-color: var(--edit); }
  button.ghost { background: transparent; }
  .footer {
    margin-top: 24px; padding-top: 18px; border-top: 1px solid var(--border);
    display: flex; justify-content: space-between; align-items: center; gap: 12px;
  }
  .summary {
    background: var(--panel); border: 1px solid var(--border); border-radius: 8px;
    padding: 24px; text-align: center;
  }
  .summary h2 { margin: 0 0 12px; }
  .summary .stats { color: var(--muted); margin-bottom: 18px; }
  .summary .stat-num { color: var(--text); font-weight: 600; }
  .badge {
    display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 12px;
    margin-right: 6px;
  }
  .badge.accept { background: var(--accept); color: #0a0e13; }
  .badge.reject { background: var(--reject); color: white; }
  .badge.edit { background: var(--edit); color: #0a0e13; }
  .hint { font-size: 12px; color: var(--muted); margin-top: 8px; }
</style>
</head>
<body>
<div class="wrap" id="root"></div>
<script>
"use strict";
(function () {
  var DECK_TITLE = ${titleEsc};
  var CARDS = ${cardsJson};
  var idx = 0;
  var decisions = {}; // id -> {decision, recto?, verso?}
  var editing = false;
  var doneState = false;

  var root = document.getElementById("root");

  function el(tag, props, children) {
    var node = document.createElement(tag);
    if (props) {
      for (var k in props) {
        if (k === "className") node.className = props[k];
        else if (k === "textContent") node.textContent = props[k];
        else if (k === "value") node.value = props[k];
        else if (k.indexOf("on") === 0) node.addEventListener(k.slice(2).toLowerCase(), props[k]);
        else if (k === "disabled" || k === "checked" || k === "readOnly") {
          if (props[k]) node.setAttribute(k.toLowerCase(), "");
        } else node.setAttribute(k, props[k]);
      }
    }
    if (children) {
      for (var i = 0; i < children.length; i++) {
        var c = children[i];
        if (c == null || c === false) continue;
        if (typeof c === "string") node.appendChild(document.createTextNode(c));
        else node.appendChild(c);
      }
    }
    return node;
  }

  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }

  function postJson(path, body) {
    return fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(function (r) { return r.json(); });
  }

  function render() {
    clear(root);
    if (doneState) {
      renderSummary();
      return;
    }
    if (idx >= CARDS.length) {
      renderEnd();
      return;
    }
    var card = CARDS[idx];
    var existing = decisions[card.id];

    var header = el("div", {}, [
      el("h1", {}, [
        document.createTextNode("Validation — "),
        el("span", { className: "deck-title", textContent: DECK_TITLE }),
      ]),
      el("p", { className: "progress",
                textContent: "Carte " + (idx + 1) + " / " + CARDS.length
                  + " · " + Object.keys(decisions).length + " décidée(s)" }),
    ]);

    var rectoNode, versoNode;
    if (editing) {
      rectoNode = el("textarea", { className: "content", value: card.recto });
      versoNode = el("textarea", { className: "content", value: card.verso });
    } else {
      rectoNode = el("div", { className: "content", textContent: card.recto });
      versoNode = el("div", { className: "content", textContent: card.verso });
    }

    var cardBox = el("div", { className: "card" }, [
      el("div", { className: "label", textContent: "Recto" }),
      rectoNode,
      el("div", { className: "label", textContent: "Verso" }),
      versoNode,
      card.source ? el("div", { className: "label", textContent: "Source" }) : null,
      card.source ? el("div", { className: "source", textContent: card.source }) : null,
    ]);

    var actions;
    if (editing) {
      actions = el("div", { className: "actions" }, [
        el("button", { className: "primary-accept", onClick: function () {
          submitDecision("accept", rectoNode.value, versoNode.value);
        }, textContent: "Accepter avec ces modifications" }),
        el("button", { className: "ghost", onClick: function () {
          editing = false; render();
        }, textContent: "Annuler" }),
      ]);
    } else {
      actions = el("div", { className: "actions" }, [
        el("button", { className: "primary-accept", onClick: function () {
          submitDecision("accept");
        }, textContent: "Accepter (A)" }),
        el("button", { className: "primary-reject", onClick: function () {
          submitDecision("reject");
        }, textContent: "Rejeter (R)" }),
        el("button", { className: "primary-edit", onClick: function () {
          editing = true; render();
        }, textContent: "Éditer (E)" }),
      ]);
    }

    var prevDisabled = idx === 0;
    var footer = el("div", { className: "footer" }, [
      el("button", { className: "ghost", disabled: prevDisabled, onClick: function () {
        if (idx > 0) { idx -= 1; editing = false; render(); }
      }, textContent: "← Précédente" }),
      el("button", { className: "ghost", onClick: function () {
        if (confirm("Quitter et appliquer les décisions prises jusqu'ici ?")) {
          finalize(true);
        }
      }, textContent: "Terminer" }),
      el("button", { className: "ghost", onClick: function () {
        if (idx < CARDS.length - 1) { idx += 1; editing = false; render(); }
        else renderEnd();
      }, textContent: "Suivante →" }),
    ]);

    var existingBadge = null;
    if (existing) {
      var cls = existing.decision === "accept" ? "accept" : "reject";
      var label = existing.decision === "accept" ? "Acceptée" : "Rejetée";
      existingBadge = el("p", { className: "hint" }, [
        el("span", { className: "badge " + cls, textContent: label }),
        document.createTextNode(" — tu peux changer d'avis en re-cliquant."),
      ]);
    }

    root.appendChild(header);
    root.appendChild(cardBox);
    if (existingBadge) root.appendChild(existingBadge);
    root.appendChild(actions);
    root.appendChild(footer);
  }

  function submitDecision(decision, recto, verso) {
    var card = CARDS[idx];
    var body = { id: card.id, decision: decision };
    if (typeof recto === "string") body.recto = recto;
    if (typeof verso === "string") body.verso = verso;
    postJson("/decide", body).then(function () {
      decisions[card.id] = { decision: decision, recto: recto, verso: verso };
      editing = false;
      if (idx < CARDS.length - 1) idx += 1;
      else { render(); renderEnd(); return; }
      render();
    });
  }

  function renderEnd() {
    clear(root);
    var pending = CARDS.length - Object.keys(decisions).length;
    var counts = { accept: 0, reject: 0 };
    for (var k in decisions) counts[decisions[k].decision] += 1;
    var box = el("div", { className: "summary" }, [
      el("h2", { textContent: "Tu as parcouru toutes les cartes." }),
      el("p", { className: "stats" }, [
        document.createTextNode("Acceptées : "),
        el("span", { className: "stat-num", textContent: String(counts.accept) }),
        document.createTextNode(" · Rejetées : "),
        el("span", { className: "stat-num", textContent: String(counts.reject) }),
        document.createTextNode(" · Non décidées : "),
        el("span", { className: "stat-num", textContent: String(pending) }),
      ]),
      el("div", { className: "actions" }, [
        el("button", { className: "primary-accept", onClick: function () { finalize(false); },
                       textContent: "Terminer et écrire le deck" }),
        el("button", { className: "ghost", onClick: function () { idx = 0; render(); },
                       textContent: "Revoir les cartes" }),
      ]),
      pending > 0 ? el("p", { className: "hint", textContent:
        "Les " + pending + " cartes non décidées resteront en attente (validated:false). Tu pourras y revenir avec revise_prepare_validate." }) : null,
    ]);
    root.appendChild(box);
  }

  function renderSummary() {
    clear(root);
    var box = el("div", { className: "summary" }, [
      el("h2", { textContent: "Validation enregistrée." }),
      el("p", { className: "stats", textContent: "Tu peux fermer cet onglet." }),
    ]);
    root.appendChild(box);
  }

  function finalize(aborted) {
    var path = aborted ? "/abort" : "/done";
    postJson(path, {}).then(function () { doneState = true; render(); });
  }

  document.addEventListener("keydown", function (e) {
    if (editing || doneState) return;
    if (idx >= CARDS.length) return;
    var k = e.key.toLowerCase();
    if (k === "a") submitDecision("accept");
    else if (k === "r") submitDecision("reject");
    else if (k === "e") { editing = true; render(); }
    else if (k === "arrowleft" && idx > 0) { idx -= 1; render(); }
    else if (k === "arrowright" && idx < CARDS.length - 1) { idx += 1; render(); }
  });

  render();
})();
</script>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
