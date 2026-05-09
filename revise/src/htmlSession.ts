import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { spawn } from "node:child_process";

export type HtmlCard = {
  id: string;
  recto: string;
  verso: string;
  tags: string[];
};

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === "&"
      ? "&amp;"
      : c === "<"
        ? "&lt;"
        : c === ">"
          ? "&gt;"
          : c === '"'
            ? "&quot;"
            : "&#39;",
  );
}

export function buildHtml(deckTitle: string, cards: HtmlCard[]): string {
  // Page is fully self-contained: queue inline, no network calls.
  // Markdown rendering uses textContent + createElement throughout: untrusted
  // card content cannot inject DOM. Spike (1): no persistence.
  const queueJson = JSON.stringify(cards);
  const title = escapeHtml(deckTitle);
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Révision — ${title}</title>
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
  html, body { margin: 0; padding: 0; height: 100%; background: var(--bg); color: var(--ink); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }
  body { display: flex; flex-direction: column; align-items: center; padding: 24px 16px; }
  .progress { width: 100%; max-width: 720px; display: flex; align-items: center; gap: 12px; font-size: 13px; color: var(--muted); margin-bottom: 16px; }
  .progress-bar { flex: 1; height: 4px; background: var(--line); border-radius: 4px; overflow: hidden; }
  .progress-fill { height: 100%; background: var(--ink); transition: width .25s ease; }
  .card { width: 100%; max-width: 720px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 32px 28px; box-shadow: 0 1px 3px rgba(0,0,0,.04); }
  .tags { font-size: 12px; color: var(--muted); margin-bottom: 12px; text-transform: uppercase; letter-spacing: .04em; }
  .recto, .verso { font-size: 19px; line-height: 1.55; }
  .recto p, .verso p { margin: 0 0 .9em 0; }
  .recto p:last-child, .verso p:last-child { margin-bottom: 0; }
  .verso { margin-top: 24px; padding-top: 24px; border-top: 1px dashed var(--line); color: #2c2c2c; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .92em; padding: 1px 5px; background: var(--line); border-radius: 4px; }
  .actions { width: 100%; max-width: 720px; margin-top: 24px; display: flex; gap: 8px; }
  .actions button { flex: 1; padding: 14px 8px; font: inherit; font-weight: 600; font-size: 15px; border: 0; border-radius: 8px; color: white; cursor: pointer; transition: opacity .15s; }
  .actions button:hover { opacity: .85; }
  .btn-flip { background: var(--ink); }
  .btn-again { background: var(--again); }
  .btn-hard { background: var(--hard); }
  .btn-good { background: var(--good); }
  .btn-easy { background: var(--easy); }
  .hint { width: 100%; max-width: 720px; margin-top: 12px; font-size: 13px; color: var(--muted); text-align: center; }
  .summary { width: 100%; max-width: 720px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 32px 28px; }
  .summary h2 { margin: 0 0 16px 0; font-size: 22px; }
  .summary .row { display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid var(--line); font-size: 16px; }
  .summary .row:last-child { border-bottom: 0; }
  .summary .label { color: var(--muted); }
  .summary .label.again { color: var(--again); }
  .summary .label.hard  { color: var(--hard); }
  .summary .label.good  { color: var(--good); }
  .summary .label.easy  { color: var(--easy); }
  .summary .value { font-variant-numeric: tabular-nums; font-weight: 600; }
  .summary .note { margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--line); font-size: 13px; color: var(--muted); line-height: 1.5; }
</style>
</head>
<body>
<main id="app"></main>
<script>
"use strict";
const queue = ${queueJson};
const tally = { 1: 0, 3: 0, 4: 0, 5: 0 };
let index = 0;
let revealed = false;

// Markdown subset, DOM-safe: paragraphs, **bold**, *italic*, \`code\`,
// in-paragraph line breaks. Uses createElement + textContent only.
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
      if (k === "class") node.className = attrs[k];
      else if (k === "onclick") node.addEventListener("click", attrs[k]);
      else if (k === "style") node.setAttribute("style", attrs[k]);
      else node.setAttribute(k, attrs[k]);
    }
  }
  for (const c of children) {
    if (c == null || c === false) continue;
    if (typeof c === "string") node.appendChild(document.createTextNode(c));
    else node.appendChild(c);
  }
  return node;
}

function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function render() {
  const app = document.getElementById("app");
  clear(app);

  if (index >= queue.length) {
    const total = queue.length;
    const summary = el("div", { class: "summary" },
      el("h2", null, "Session terminée — " + total + " carte(s)"),
      el("div", { class: "row" },
        el("span", { class: "label again" }, "Encore"),
        el("span", { class: "value" }, String(tally[1])),
      ),
      el("div", { class: "row" },
        el("span", { class: "label hard" }, "Difficile"),
        el("span", { class: "value" }, String(tally[3])),
      ),
      el("div", { class: "row" },
        el("span", { class: "label good" }, "Bien"),
        el("span", { class: "value" }, String(tally[4])),
      ),
      el("div", { class: "row" },
        el("span", { class: "label easy" }, "Facile"),
        el("span", { class: "value" }, String(tally[5])),
      ),
      el("p", { class: "note" },
        "Cette session est un test visuel — les notes ne sont PAS enregistrées dans state.json. " +
        "Pour persister une vraie session, utilise revise_start_session + revise_grade dans le chat LM Studio.",
      ),
    );
    app.appendChild(summary);
    return;
  }

  const card = queue[index];
  const total = queue.length;
  const pct = Math.round(((index + (revealed ? 0.5 : 0)) / total) * 100);
  const tags = (card.tags || []).join(" · ");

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
  if (revealed) {
    const verso = el("div", { class: "verso" });
    verso.appendChild(buildMarkdown(card.verso));
    cardEl.appendChild(verso);
  }

  let actions, hint;
  if (revealed) {
    actions = el("div", { class: "actions" },
      el("button", { class: "btn-again", onclick: () => grade(1) }, "Encore (1)"),
      el("button", { class: "btn-hard",  onclick: () => grade(3) }, "Difficile (2)"),
      el("button", { class: "btn-good",  onclick: () => grade(4) }, "Bien (3)"),
      el("button", { class: "btn-easy",  onclick: () => grade(5) }, "Facile (4)"),
    );
    hint = el("div", { class: "hint" }, "Touches : 1 = Encore · 2 = Difficile · 3 = Bien · 4 = Facile");
  } else {
    actions = el("div", { class: "actions" },
      el("button", { class: "btn-flip", onclick: reveal }, "Voir la réponse (espace)"),
    );
    hint = el("div", { class: "hint" }, "Réfléchis, puis appuie sur espace ou clique pour voir la réponse");
  }

  app.appendChild(progress);
  app.appendChild(cardEl);
  app.appendChild(actions);
  app.appendChild(hint);
}

function reveal() {
  revealed = true;
  render();
}

function grade(q) {
  tally[q] += 1;
  index += 1;
  revealed = false;
  render();
}

document.addEventListener("keydown", (e) => {
  if (index >= queue.length) return;
  if (!revealed && (e.key === " " || e.key === "Enter")) {
    e.preventDefault();
    reveal();
  } else if (revealed) {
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

export async function writeAndOpen(
  html: string,
  deckName: string,
): Promise<{ path: string; opener: string }> {
  // Sanitize deckName so it cannot escape the temp dir via path traversal.
  const safeDeck = deckName.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64) || "deck";
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `revise-${safeDeck}-${ts}.html`;
  const filepath = path.join(os.tmpdir(), filename);
  await fs.writeFile(filepath, html, "utf-8");

  // spawn(command, args[]) — array form, no shell. Safe from injection.
  const opener =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
        ? "explorer"
        : "xdg-open";
  spawn(opener, [filepath], { detached: true, stdio: "ignore" }).unref();

  return { path: filepath, opener };
}
