import * as http from "node:http";
import { spawn } from "node:child_process";
import type { AddressInfo } from "node:net";

export type Question = {
  id: string;
  text: string;
  options: string[];
};

export type Answer = {
  id: string;
  question: string;
  choice_index: number;
  choice: string;
};

export type WaitInputResult = {
  status: "submitted";
  summary: string;
  answers: Answer[];
  url: string;
};

function buildSummary(answers: Answer[]): string {
  const lines = [
    "**L'utilisateur a SOUMIS les réponses suivantes via le navigateur (le formulaire est déjà fermé, ne lui demande pas de cliquer à nouveau) :**",
    "",
  ];
  for (const a of answers) {
    const shortQ = a.question.split("—").pop()?.trim() ?? a.question;
    lines.push(`- ${a.id} — ${shortQ} → **${a.choice}**`);
  }
  return lines.join("\n");
}

export type ProgressEvent = {
  answered: number;
  total: number;
  last_change: Answer | null;
};

// Lambda placeholder questions — 4 QCM with 4 options each.
// Edit this array to change what's asked. Indices 0..3 map to A..D in the page.
export const DEFAULT_QUESTIONS: Question[] = [
  {
    id: "q1",
    text: "Question 1/4 — Quelle couleur préfères-tu ?",
    options: ["Rouge", "Vert", "Bleu", "Jaune"],
  },
  {
    id: "q2",
    text: "Question 2/4 — Quel langage est ton préféré ?",
    options: ["Rust", "Go", "TypeScript", "Python"],
  },
  {
    id: "q3",
    text: "Question 3/4 — Quel système d'exploitation utilises-tu ?",
    options: ["macOS", "Linux", "Windows", "BSD"],
  },
  {
    id: "q4",
    text: "Question 4/4 — Quelle boisson choisirais-tu maintenant ?",
    options: ["Café", "Thé", "Eau", "Bière"],
  },
];

export type WaitInputOptions = {
  questions?: Question[];
  timeoutMs?: number;
  title?: string;
  onProgress?: (event: ProgressEvent) => void;
};

export async function wait_input(opts: WaitInputOptions = {}): Promise<WaitInputResult> {
  const questions = opts.questions ?? DEFAULT_QUESTIONS;
  const timeoutMs = opts.timeoutMs ?? 5 * 60 * 1000;
  const title = opts.title ?? "wait_input — questionnaire";

  return new Promise<WaitInputResult>((resolve, reject) => {
    let settled = false;
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // Let the response flush before tearing down the socket.
      setTimeout(() => server.close(), 50);
      fn();
    };

    const server = http.createServer((req, res) => {
      const url = req.url ?? "/";

      if (req.method === "GET" && (url === "/" || url === "/index.html")) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(buildPage(title, questions));
        return;
      }

      if (req.method === "POST" && url === "/progress") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
          if (body.length > 16 * 1024) req.destroy();
        });
        req.on("end", () => {
          // /progress is fire-and-forget — never throw, never block the page.
          try {
            const parsed = JSON.parse(body) as {
              changed_index?: unknown;
              choice_index?: unknown;
              selected?: unknown;
            };
            const ci = parsed.changed_index;
            const oi = parsed.choice_index;
            const sel = parsed.selected;
            if (
              typeof ci === "number" &&
              Number.isInteger(ci) &&
              ci >= 0 &&
              ci < questions.length &&
              typeof oi === "number" &&
              Number.isInteger(oi) &&
              oi >= 0 &&
              oi < questions[ci].options.length &&
              Array.isArray(sel)
            ) {
              const answered = sel.filter((v) => typeof v === "number" && v >= 0).length;
              const q = questions[ci];
              opts.onProgress?.({
                answered,
                total: questions.length,
                last_change: {
                  id: q.id,
                  question: q.text,
                  choice_index: oi,
                  choice: q.options[oi],
                },
              });
            }
          } catch {
            // ignore malformed progress pings
          }
          res.writeHead(204);
          res.end();
        });
        return;
      }

      if (req.method === "POST" && url === "/submit") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
          if (body.length > 64 * 1024) {
            req.destroy();
          }
        });
        req.on("end", () => {
          try {
            const parsed = JSON.parse(body) as { answers?: unknown };
            const answers = validateAnswers(parsed.answers, questions);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true }));
            settle(() =>
              resolve({
                status: "submitted",
                summary: buildSummary(answers),
                answers,
                url: serverUrl,
              }),
            );
          } catch (e) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
          }
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    const timer = setTimeout(() => {
      settle(() => reject(new Error(`wait_input: timed out after ${timeoutMs}ms`)));
    }, timeoutMs);

    let serverUrl = "";
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as AddressInfo | null;
      if (!addr) {
        settle(() => reject(new Error("wait_input: failed to bind server")));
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

function validateAnswers(raw: unknown, questions: Question[]): Answer[] {
  if (!Array.isArray(raw)) throw new Error("answers must be an array");
  if (raw.length !== questions.length) {
    throw new Error(`expected ${questions.length} answers, got ${raw.length}`);
  }
  const out: Answer[] = [];
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const a = raw[i] as { id?: unknown; choice_index?: unknown };
    if (!a || typeof a !== "object") throw new Error(`answer ${i} not an object`);
    if (a.id !== q.id) throw new Error(`answer ${i} has wrong id`);
    const idx = a.choice_index;
    if (typeof idx !== "number" || !Number.isInteger(idx) || idx < 0 || idx >= q.options.length) {
      throw new Error(`answer ${i} has invalid choice_index`);
    }
    out.push({
      id: q.id,
      question: q.text,
      choice_index: idx,
      choice: q.options[idx],
    });
  }
  return out;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;",
  );
}

function buildPage(title: string, questions: Question[]): string {
  // Page is self-contained, all data inlined as JSON, no external requests.
  // Rendering uses textContent + createElement only — untrusted question text
  // (if ever passed by config) cannot inject DOM.
  const qjson = JSON.stringify(questions);
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root {
    --bg: #f7f5ef;
    --card: #ffffff;
    --ink: #1f1f1f;
    --muted: #6b6b6b;
    --line: #e5e1d6;
    --accent: #1565c0;
    --good: #2e7d32;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; min-height: 100%; background: var(--bg); color: var(--ink);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }
  body { display: flex; flex-direction: column; align-items: center; padding: 32px 16px; }
  h1 { font-size: 22px; margin: 0 0 24px 0; max-width: 720px; width: 100%; }
  .question { width: 100%; max-width: 720px; background: var(--card); border: 1px solid var(--line);
    border-radius: 12px; padding: 24px; margin-bottom: 16px; }
  .question h2 { font-size: 17px; margin: 0 0 14px 0; font-weight: 600; }
  .options { display: flex; flex-direction: column; gap: 8px; }
  .option { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border: 1px solid var(--line);
    border-radius: 8px; cursor: pointer; transition: background .12s, border-color .12s; font-size: 15px; }
  .option:hover { background: #fafaf6; }
  .option input { margin: 0; cursor: pointer; }
  .option.selected { border-color: var(--accent); background: #eaf2fb; }
  .actions { width: 100%; max-width: 720px; margin-top: 8px; }
  button.submit { width: 100%; padding: 14px; font: inherit; font-weight: 600; font-size: 15px;
    border: 0; border-radius: 8px; color: white; background: var(--ink); cursor: pointer; transition: opacity .15s; }
  button.submit:disabled { opacity: .35; cursor: not-allowed; }
  button.submit:not(:disabled):hover { opacity: .85; }
  .done { width: 100%; max-width: 720px; background: var(--card); border: 1px solid var(--line);
    border-radius: 12px; padding: 32px; text-align: center; }
  .done h2 { margin: 0 0 12px 0; color: var(--good); }
  .done p { margin: 0; color: var(--muted); font-size: 14px; }
</style>
</head>
<body>
<main id="app"></main>
<script>
"use strict";
const QUESTIONS = ${qjson};
const selected = new Array(QUESTIONS.length).fill(-1);
let submitting = false;
let done = false;

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const k of Object.keys(attrs)) {
      if (k === "class") node.className = attrs[k];
      else if (k.startsWith("on") && typeof attrs[k] === "function") {
        node.addEventListener(k.slice(2), attrs[k]);
      } else node.setAttribute(k, String(attrs[k]));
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

  if (done) {
    app.appendChild(el("div", { class: "done" },
      el("h2", null, "Réponses envoyées"),
      el("p", null, "Tu peux fermer cet onglet — le LLM a reçu tes réponses."),
    ));
    return;
  }

  app.appendChild(el("h1", null, ${JSON.stringify(title)}));

  QUESTIONS.forEach((q, qi) => {
    const block = el("div", { class: "question" });
    block.appendChild(el("h2", null, q.text));
    const opts = el("div", { class: "options" });
    q.options.forEach((opt, oi) => {
      const isSelected = selected[qi] === oi;
      const row = el("label", { class: "option" + (isSelected ? " selected" : "") });
      const input = el("input", {
        type: "radio",
        name: "q-" + q.id,
        value: String(oi),
        onchange: () => {
          selected[qi] = oi;
          notifyProgress(qi, oi);
          render();
        },
      });
      if (isSelected) input.setAttribute("checked", "checked");
      row.appendChild(input);
      row.appendChild(document.createTextNode(opt));
      opts.appendChild(row);
    });
    block.appendChild(opts);
    app.appendChild(block);
  });

  const allAnswered = selected.every((s) => s >= 0);
  const btn = el("button", {
    class: "submit",
    type: "button",
    onclick: submit,
  }, submitting ? "Envoi…" : "Envoyer mes réponses");
  if (!allAnswered || submitting) btn.setAttribute("disabled", "disabled");

  app.appendChild(el("div", { class: "actions" }, btn));
}

function notifyProgress(changedIndex, choiceIndex) {
  // Fire-and-forget — must never block UI or break submission.
  fetch("/progress", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      changed_index: changedIndex,
      choice_index: choiceIndex,
      selected: selected.slice(),
    }),
  }).catch(() => {});
}

async function submit() {
  if (submitting) return;
  submitting = true;
  render();
  const payload = {
    answers: QUESTIONS.map((q, i) => ({ id: q.id, choice_index: selected[i] })),
  };
  try {
    const res = await fetch("/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: "submit failed" }));
      submitting = false;
      alert("Erreur : " + (err.error || res.statusText));
      render();
      return;
    }
    done = true;
    submitting = false;
    render();
  } catch (e) {
    submitting = false;
    alert("Erreur réseau : " + e);
    render();
  }
}

render();
</script>
</body>
</html>
`;
}
