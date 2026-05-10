// Local HTTP server that shows the validation report in the browser.
// Two entry modes:
//   1. text-already-validated: the tool ran annotate + factCheck before
//      opening the server, and we just render the report.
//   2. textarea: no text was passed, the page presents a textarea for
//      the user to paste; submission kicks off the pipeline server-side
//      and the page rerenders with the report when ready.
//
// Same single-page-app pattern as revise/sessionServer.ts and
// revise-prepare/validateServer.ts: `http.createServer().listen(0,
// "127.0.0.1")`, opens browser via `open` / `xdg-open` / `explorer`,
// blocks the caller until done / timeout / abort.

import * as http from "node:http";
import { spawn } from "node:child_process";
import type { AddressInfo } from "node:net";
import type { LLMDynamicHandle } from "@lmstudio/sdk";
import { annotateText, type Claim } from "./annotate";
import { factCheckAll, type FactCheckResult, type Verdict } from "./factCheck";

const TIMEOUT_MS = 30 * 60 * 1000;

export type ReportProgressEvent =
  | { kind: "ready"; url: string; mode: "with-text" | "textarea" }
  | { kind: "annotating" }
  | { kind: "fact-checking"; done: number; total: number; current: string }
  | { kind: "report-ready"; counts: VerdictCounts }
  | { kind: "done" }
  | { kind: "aborted" };

export type VerdictCounts = { confirmed: number; contradicted: number; inconclusive: number };

export type Report = {
  text: string;
  results: FactCheckResult[];
  high_confidence_claims: Claim[];
  counts: VerdictCounts;
};

export type ReportResult = {
  status: "complete" | "aborted" | "timeout";
  report?: Report;
  text_report: string;       // For the LLM to cite
  directive: string;
};

export type OpenReportOptions = {
  model: LLMDynamicHandle;
  initialText: string | null;     // null → textarea mode
  wikiLang: string;
  ddgRegion: string;
  concurrency: number;
  maxClaimsPerRun: number;
  depth: "quick" | "full";
  onProgress?: (ev: ReportProgressEvent) => void;
};

type ServerState =
  | { kind: "textarea-waiting" }
  | { kind: "annotating" }
  | { kind: "fact-checking"; done: number; total: number; current: string }
  | { kind: "report"; report: Report }
  | { kind: "error"; message: string };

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

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

function countVerdicts(results: FactCheckResult[]): VerdictCounts {
  const counts: VerdictCounts = { confirmed: 0, contradicted: 0, inconclusive: 0 };
  for (const r of results) counts[r.verdict] += 1;
  return counts;
}

function buildTextReport(report: Report, depth: "quick" | "full"): string {
  const c = report.counts;
  const total = report.results.length + report.high_confidence_claims.length;
  const lines = [
    `Validation terminée — ${total} assertion(s) analysée(s).`,
    `Niveau de profondeur : ${depth === "full" ? "complet (annotation + recherche web)" : "rapide (annotation seule)"}.`,
    `Confiance high (non vérifiées) : ${report.high_confidence_claims.length}`,
  ];
  if (depth === "full") {
    lines.push(`Confirmées : ${c.confirmed}`);
    lines.push(`Inconclusives : ${c.inconclusive}`);
    lines.push(`Contredites : ${c.contradicted}`);
  }
  if (c.contradicted > 0) {
    lines.push("");
    lines.push("Contradictions détectées :");
    for (const r of report.results) {
      if (r.verdict !== "contradicted") continue;
      lines.push(`  - « ${r.claim.text.slice(0, 120)} »`);
      if (r.evidence) lines.push(`    → ${r.evidence.slice(0, 200)}`);
    }
  }
  return lines.join("\n");
}

async function runPipeline(
  text: string,
  opts: OpenReportOptions,
  setState: (s: ServerState) => void,
): Promise<Report> {
  setState({ kind: "annotating" });
  opts.onProgress?.({ kind: "annotating" });
  const annot = await annotateText(opts.model, text);
  if (annot.claims.length === 0) {
    return {
      text,
      results: [],
      high_confidence_claims: [],
      counts: { confirmed: 0, contradicted: 0, inconclusive: 0 },
    };
  }
  // Split high vs medium/low. Only fact-check the latter (and respect cap).
  const highClaims: Claim[] = [];
  const checkable: Claim[] = [];
  for (const c of annot.claims) {
    if (c.confidence === "high") highClaims.push(c);
    else checkable.push(c);
  }
  const toCheck = opts.depth === "full"
    ? checkable.slice(0, opts.maxClaimsPerRun)
    : [];
  if (toCheck.length === 0) {
    const report: Report = {
      text,
      results: [],
      high_confidence_claims: [...highClaims, ...checkable],
      counts: { confirmed: 0, contradicted: 0, inconclusive: 0 },
    };
    setState({ kind: "report", report });
    opts.onProgress?.({ kind: "report-ready", counts: report.counts });
    return report;
  }

  setState({ kind: "fact-checking", done: 0, total: toCheck.length, current: toCheck[0].text.slice(0, 80) });
  const results = await factCheckAll(opts.model, toCheck, {
    wikiLang: opts.wikiLang,
    ddgRegion: opts.ddgRegion,
    concurrency: opts.concurrency,
    onProgress: (done, total, current) => {
      setState({ kind: "fact-checking", done, total, current: current.text.slice(0, 80) });
      opts.onProgress?.({ kind: "fact-checking", done, total, current: current.text.slice(0, 80) });
    },
  });
  const report: Report = {
    text,
    results,
    high_confidence_claims: highClaims,
    counts: countVerdicts(results),
  };
  setState({ kind: "report", report });
  opts.onProgress?.({ kind: "report-ready", counts: report.counts });
  return report;
}

export async function openValidationReport(opts: OpenReportOptions): Promise<ReportResult> {
  let state: ServerState = opts.initialText !== null
    ? { kind: "annotating" }
    : { kind: "textarea-waiting" };
  const setState = (s: ServerState) => { state = s; };
  let resolveOuter!: (r: ReportResult) => void;
  let timeoutHandle: NodeJS.Timeout | null = null;
  const result = new Promise<ReportResult>((res) => { resolveOuter = res; });

  const finish = (status: "complete" | "aborted" | "timeout"): void => {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    if (state.kind === "report") {
      opts.onProgress?.({ kind: status === "complete" ? "done" : "aborted" });
      resolveOuter({
        status,
        report: state.report,
        text_report: buildTextReport(state.report, opts.depth),
        directive: status === "complete"
          ? "Cite le text_report verbatim. Le navigateur est fermé. Si l'élève demande des détails sur une assertion, mentionne qu'il peut survoler les highlights dans le rapport."
          : "Cite le text_report verbatim. La validation a été interrompue.",
      });
    } else {
      opts.onProgress?.({ kind: "aborted" });
      resolveOuter({
        status,
        text_report: state.kind === "error"
          ? `Validation interrompue : ${state.message}.`
          : "Validation interrompue avant la fin.",
        directive: "Cite le text_report verbatim. Pas d'analyse à fournir car la validation n'a pas abouti.",
      });
    }
  };

  // If text was passed up front, kick off pipeline immediately so that
  // when the browser opens, results may already be ready (or in flight).
  let pipelinePromise: Promise<void> | null = null;
  if (opts.initialText !== null) {
    pipelinePromise = (async () => {
      try {
        await runPipeline(opts.initialText!, opts, setState);
      } catch (e) {
        setState({ kind: "error", message: e instanceof Error ? e.message : String(e) });
      }
    })();
  }

  const server = http.createServer(async (req, res) => {
    const url = req.url ?? "/";
    try {
      if (req.method === "GET" && (url === "/" || url === "/index.html")) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(renderShell());
        return;
      }
      if (req.method === "GET" && url === "/state") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(serializeState(state)));
        return;
      }
      if (req.method === "POST" && url === "/submit") {
        if (state.kind !== "textarea-waiting") {
          res.writeHead(409, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "validation already running" }));
          return;
        }
        const body = await readBody(req);
        const data = JSON.parse(body) as { text?: string };
        const text = (data.text ?? "").trim();
        if (text.length < 30) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Texte trop court (minimum 30 caractères)." }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        // Fire off the pipeline; do not await.
        pipelinePromise = (async () => {
          try {
            await runPipeline(text, opts, setState);
          } catch (e) {
            setState({ kind: "error", message: e instanceof Error ? e.message : String(e) });
          }
        })();
        return;
      }
      if (req.method === "POST" && url === "/done") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        server.close();
        finish("complete");
        return;
      }
      if (req.method === "POST" && url === "/abort") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        server.close();
        finish("aborted");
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
  opts.onProgress?.({ kind: "ready", url, mode: opts.initialText !== null ? "with-text" : "textarea" });

  timeoutHandle = setTimeout(() => {
    server.close();
    finish("timeout");
  }, TIMEOUT_MS);

  // Touch the var so TS doesn't complain about it being unused in some
  // branches (we don't await it; the server polls state).
  void pipelinePromise;
  return result;
}

function serializeState(state: ServerState): object {
  switch (state.kind) {
    case "textarea-waiting":
      return { kind: "textarea-waiting" };
    case "annotating":
      return { kind: "annotating" };
    case "fact-checking":
      return { kind: "fact-checking", done: state.done, total: state.total, current: state.current };
    case "error":
      return { kind: "error", message: state.message };
    case "report": {
      const r = state.report;
      return {
        kind: "report",
        text: r.text,
        counts: r.counts,
        results: r.results.map((x) => ({
          claim: x.claim,
          verdict: x.verdict,
          evidence: x.evidence,
          source_url: x.source_url,
        })),
        high_confidence_claims: r.high_confidence_claims,
      };
    }
  }
}

function renderShell(): string {
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Validation</title>
<style>
  :root {
    --bg: #0f1419; --panel: #1a2027; --text: #e6e6e6; --muted: #8a99a8;
    --accent: #5dade2; --green: #2ecc71; --amber: #f39c12; --red: #e74c3c;
    --blue: #5dade2; --border: #2a3340;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 0; background: var(--bg); color: var(--text);
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    line-height: 1.55; min-height: 100vh; display: flex; flex-direction: column;
  }
  header {
    background: var(--panel); border-bottom: 1px solid var(--border);
    padding: 14px 20px; display: flex; justify-content: space-between; align-items: center;
    flex-wrap: wrap; gap: 12px;
  }
  header h1 { margin: 0; font-size: 18px; font-weight: 600; }
  header .counts { display: flex; gap: 14px; font-size: 13px; }
  header .count { display: inline-flex; align-items: center; gap: 6px; }
  header .dot { width: 10px; height: 10px; border-radius: 50%; }
  header .dot.green { background: var(--green); }
  header .dot.amber { background: var(--amber); }
  header .dot.red { background: var(--red); }
  header .dot.blue { background: var(--blue); }
  main { flex: 1; display: flex; }
  .text-pane {
    flex: 1; padding: 24px 28px; overflow-y: auto; max-width: 880px; margin: 0 auto;
  }
  .side-pane {
    width: 360px; background: var(--panel); border-left: 1px solid var(--border);
    padding: 18px; overflow-y: auto;
  }
  .text-pane .doc { white-space: pre-wrap; font-size: 16px; line-height: 1.7; }
  .hl {
    border-radius: 3px; padding: 1px 3px; cursor: pointer; transition: background 0.1s;
    border-bottom: 2px solid transparent;
  }
  .hl.confirmed   { background: rgba(46,204,113,0.18);  border-bottom-color: var(--green); }
  .hl.contradicted{ background: rgba(231,76,60,0.22);   border-bottom-color: var(--red); }
  .hl.inconclusive{ background: rgba(243,156,18,0.18);  border-bottom-color: var(--amber); }
  .hl.high        { background: rgba(93,173,226,0.12);  border-bottom-color: var(--blue); }
  .hl:hover { filter: brightness(1.2); }
  .hl.selected { outline: 2px solid var(--accent); outline-offset: 1px; }
  .side-card {
    background: var(--bg); border: 1px solid var(--border); border-radius: 6px;
    padding: 14px; margin-bottom: 12px; font-size: 13px;
  }
  .side-card .verdict {
    display: inline-block; padding: 2px 8px; border-radius: 3px; font-size: 11px;
    text-transform: uppercase; font-weight: 600; letter-spacing: 0.04em; margin-bottom: 8px;
  }
  .verdict.confirmed   { background: var(--green); color: #0a0e13; }
  .verdict.contradicted{ background: var(--red);   color: white; }
  .verdict.inconclusive{ background: var(--amber); color: #0a0e13; }
  .verdict.high        { background: var(--blue);  color: #0a0e13; }
  .side-card .claim-text { font-style: italic; color: var(--muted); margin-bottom: 8px; font-size: 13px; }
  .side-card .evidence { background: rgba(255,255,255,0.03); padding: 8px 10px; border-radius: 4px;
                         border-left: 3px solid var(--accent); margin-bottom: 8px; }
  .side-card a { color: var(--accent); word-break: break-all; }
  .empty { color: var(--muted); font-style: italic; padding: 18px; text-align: center; }
  .input-shell {
    max-width: 720px; margin: 60px auto; padding: 24px;
    background: var(--panel); border: 1px solid var(--border); border-radius: 8px;
  }
  .input-shell h2 { margin-top: 0; }
  .input-shell textarea {
    width: 100%; min-height: 220px; background: var(--bg); color: var(--text);
    border: 1px solid var(--border); border-radius: 6px; padding: 12px; font-family: inherit;
    font-size: 14px; line-height: 1.5; resize: vertical;
  }
  button {
    padding: 10px 18px; border: 1px solid var(--border); border-radius: 6px;
    background: var(--panel); color: var(--text); cursor: pointer;
    font-size: 14px; font-weight: 500;
  }
  button.primary { background: var(--accent); color: #0a0e13; border-color: var(--accent); }
  button.danger  { background: var(--red);    color: white;   border-color: var(--red); }
  button:hover { filter: brightness(1.1); }
  .footer-bar {
    border-top: 1px solid var(--border); padding: 10px 20px;
    display: flex; justify-content: space-between; align-items: center;
    background: var(--panel);
  }
  .progress {
    text-align: center; padding: 60px 20px; color: var(--muted);
  }
  .progress .big { font-size: 18px; color: var(--text); margin-bottom: 8px; }
  .progress .small { font-size: 13px; }
  .actions { display: flex; gap: 10px; }
</style>
</head>
<body>
<header id="hdr">
  <h1>Validation</h1>
  <div class="counts" id="counts"></div>
</header>
<main id="main"></main>
<div class="footer-bar">
  <span class="counts" id="footer-meta"></span>
  <div class="actions">
    <button id="btn-abort" class="danger">Annuler</button>
    <button id="btn-done" class="primary">Terminer</button>
  </div>
</div>
<script>
"use strict";
(function () {
  var state = null;
  var selectedClaimIdx = null;

  function el(tag, props, children) {
    var n = document.createElement(tag);
    if (props) {
      for (var k in props) {
        if (k === "className") n.className = props[k];
        else if (k === "textContent") n.textContent = props[k];
        else if (k === "value") n.value = props[k];
        else if (k.indexOf("on") === 0) n.addEventListener(k.slice(2).toLowerCase(), props[k]);
        else if (k === "disabled") { if (props[k]) n.setAttribute("disabled", ""); }
        else n.setAttribute(k, props[k]);
      }
    }
    if (children) {
      for (var i = 0; i < children.length; i++) {
        var c = children[i];
        if (c == null || c === false) continue;
        if (typeof c === "string") n.appendChild(document.createTextNode(c));
        else n.appendChild(c);
      }
    }
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function postJson(path, body) {
    return fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); });
  }

  function renderTextarea() {
    var main = document.getElementById("main");
    clear(main);
    var ta = el("textarea", { id: "input-ta", placeholder: "Colle ici le texte à valider (minimum 30 caractères)…" });
    var btn = el("button", { className: "primary", onClick: function () {
      var text = ta.value.trim();
      if (text.length < 30) { alert("Texte trop court."); return; }
      btn.setAttribute("disabled", "");
      btn.textContent = "Validation en cours…";
      postJson("/submit", { text: text }).then(function (r) {
        if (!r.ok) alert("Erreur : " + (r.body.error || "soumission rejetée"));
      });
    }, textContent: "Valider" });
    var shell = el("div", { className: "input-shell" }, [
      el("h2", { textContent: "Coller un texte à valider" }),
      el("p", { textContent: "Le plugin va extraire les assertions factuelles et vérifier chaque citation, attribution doctrinale, date, ou définition contre Wikipédia et le web." }),
      ta,
      el("div", { style: "margin-top: 14px" }, [btn]),
    ]);
    main.appendChild(shell);
  }

  function renderProgress(stateObj) {
    var main = document.getElementById("main");
    clear(main);
    var msg, sub;
    if (stateObj.kind === "annotating") {
      msg = "Extraction des assertions factuelles…";
      sub = "Le LLM analyse le texte et identifie les citations, attributions, dates et concepts.";
    } else if (stateObj.kind === "fact-checking") {
      msg = "Vérification " + stateObj.done + " / " + stateObj.total;
      sub = stateObj.current ? "En cours : " + stateObj.current : "";
    } else if (stateObj.kind === "error") {
      msg = "Erreur";
      sub = stateObj.message;
    } else {
      msg = "Chargement…";
      sub = "";
    }
    var box = el("div", { className: "progress" }, [
      el("div", { className: "big", textContent: msg }),
      el("div", { className: "small", textContent: sub }),
    ]);
    main.appendChild(box);
  }

  function findOccurrence(text, needle) {
    var trimmed = needle.replace(/^[«""'\\s]+/, "").replace(/[»""'\\s]+$/, "");
    if (trimmed.length < 8) trimmed = needle;
    var idx = text.indexOf(needle);
    if (idx === -1) idx = text.indexOf(trimmed);
    if (idx === -1) {
      var firstChunk = needle.split(/\\s+/).slice(0, 6).join(" ");
      if (firstChunk.length >= 12) idx = text.indexOf(firstChunk);
    }
    return idx === -1 ? null : { start: idx, length: needle.length };
  }

  function buildAnnotations(report) {
    // Each annotation has start, end, kind (verdict or "high"), idx (claim index)
    var anns = [];
    var allClaims = []; // unified list for side-pane indexing
    function pushClaim(c, kind, payload) {
      var idx = allClaims.length;
      allClaims.push({ kind: kind, claim: c, payload: payload });
      var occ = findOccurrence(report.text, c.text);
      if (occ) anns.push({ start: occ.start, end: occ.start + occ.length, kind: kind, idx: idx });
    }
    for (var i = 0; i < report.results.length; i++) {
      var r = report.results[i];
      pushClaim(r.claim, r.verdict, r);
    }
    for (var j = 0; j < report.high_confidence_claims.length; j++) {
      pushClaim(report.high_confidence_claims[j], "high", null);
    }
    // Sort and deduplicate overlaps (keep first)
    anns.sort(function (a, b) { return a.start - b.start; });
    var keep = [];
    var prevEnd = -1;
    for (var k = 0; k < anns.length; k++) {
      if (anns[k].start >= prevEnd) {
        keep.push(anns[k]);
        prevEnd = anns[k].end;
      }
    }
    return { annotations: keep, allClaims: allClaims };
  }

  function renderReport(stateObj) {
    var main = document.getElementById("main");
    clear(main);
    var built = buildAnnotations(stateObj);
    var anns = built.annotations;
    var allClaims = built.allClaims;

    var doc = el("div", { className: "doc" });
    var text = stateObj.text;
    var cursor = 0;
    for (var i = 0; i < anns.length; i++) {
      var a = anns[i];
      if (a.start > cursor) doc.appendChild(document.createTextNode(text.slice(cursor, a.start)));
      var span = el("span", {
        className: "hl " + a.kind,
        "data-idx": String(a.idx),
        onClick: (function (idx) { return function () { selectClaim(idx, allClaims); }; })(a.idx),
      }, [text.slice(a.start, a.end)]);
      doc.appendChild(span);
      cursor = a.end;
    }
    if (cursor < text.length) doc.appendChild(document.createTextNode(text.slice(cursor)));

    var textPane = el("div", { className: "text-pane" }, [doc]);

    var sidePane = el("div", { className: "side-pane", id: "side-pane" }, [
      el("div", { className: "empty", textContent: "Clique sur un passage surligné pour voir le verdict détaillé." }),
    ]);

    main.appendChild(textPane);
    main.appendChild(sidePane);

    // Render orphan claims (didn't match in the text) at the bottom
    var orphans = [];
    var matchedIdx = {};
    for (var m = 0; m < anns.length; m++) matchedIdx[anns[m].idx] = true;
    for (var n = 0; n < allClaims.length; n++) {
      if (!matchedIdx[n]) orphans.push({ idx: n, c: allClaims[n] });
    }
    if (orphans.length > 0) {
      var orphSection = el("div", { style: "max-width: 880px; margin: 30px auto; padding: 0 28px;" }, [
        el("h3", { textContent: "Assertions non localisées dans le texte" }),
        el("p", { className: "empty", style: "text-align: left", textContent:
          "Ces assertions ont été extraites mais leur formulation diffère trop pour être surlignée." }),
      ]);
      for (var p = 0; p < orphans.length; p++) {
        var o = orphans[p];
        orphSection.appendChild(renderSideCard(o.c, /*compact*/ false));
      }
      textPane.appendChild(orphSection);
    }

    renderHeader(stateObj.counts, stateObj.results.length, stateObj.high_confidence_claims.length);
  }

  function selectClaim(idx, allClaims) {
    var sp = document.getElementById("side-pane");
    if (!sp) return;
    clear(sp);
    var c = allClaims[idx];
    sp.appendChild(renderSideCard(c, false));
  }

  function renderSideCard(entry, compact) {
    var c = entry.claim;
    var kind = entry.kind;
    var payload = entry.payload;
    var verdictLabel = kind === "high" ? "haute confiance"
      : kind === "confirmed" ? "confirmée"
      : kind === "contradicted" ? "contredite"
      : "inconclusive";
    var card = el("div", { className: "side-card" }, [
      el("span", { className: "verdict " + kind, textContent: verdictLabel }),
      el("div", { className: "claim-text", textContent: "« " + c.text + " »" }),
      el("div", { style: "color: var(--muted); font-size: 12px; margin-bottom: 8px" }, [
        document.createTextNode("Type : " + c.type.replace(/_/g, " ") + " · Confiance LLM : " + c.confidence),
      ]),
      c.reason ? el("div", { style: "color: var(--muted); font-size: 12px; margin-bottom: 8px" }, [
        document.createTextNode("Justification : " + c.reason),
      ]) : null,
    ]);
    if (payload) {
      if (payload.evidence) {
        card.appendChild(el("div", { className: "evidence", textContent: payload.evidence }));
      }
      if (payload.source_url) {
        card.appendChild(el("div", {}, [
          el("a", { href: payload.source_url, target: "_blank", rel: "noopener", textContent: payload.source_url }),
        ]));
      }
    }
    return card;
  }

  function renderHeader(counts, totalChecked, highCount) {
    var box = document.getElementById("counts");
    clear(box);
    function pill(cls, label, num) {
      return el("span", { className: "count" }, [
        el("span", { className: "dot " + cls }),
        document.createTextNode(label + " : " + num),
      ]);
    }
    box.appendChild(pill("green", "confirmées", counts.confirmed));
    box.appendChild(pill("amber", "inconclusives", counts.inconclusive));
    box.appendChild(pill("red", "contredites", counts.contradicted));
    box.appendChild(pill("blue", "haute confiance", highCount));
    var meta = document.getElementById("footer-meta");
    if (meta) meta.textContent = totalChecked + " assertion(s) vérifiée(s) · " + highCount + " haute confiance non vérifiées";
  }

  function tick() {
    fetch("/state").then(function (r) { return r.json(); }).then(function (s) {
      // Check for state-kind transitions and rerender accordingly.
      if (s.kind === "textarea-waiting") renderTextarea();
      else if (s.kind === "annotating" || s.kind === "fact-checking" || s.kind === "error") renderProgress(s);
      else if (s.kind === "report") {
        if (state == null || state.kind !== "report") renderReport(s);
      }
      state = s;
    }).catch(function () {});
  }

  document.getElementById("btn-done").addEventListener("click", function () {
    postJson("/done", {}).then(function () {
      var main = document.getElementById("main");
      clear(main);
      main.appendChild(el("div", { className: "progress" }, [
        el("div", { className: "big", textContent: "Validation enregistrée." }),
        el("div", { className: "small", textContent: "Tu peux fermer cet onglet." }),
      ]));
    });
  });
  document.getElementById("btn-abort").addEventListener("click", function () {
    if (!confirm("Annuler la validation ?")) return;
    postJson("/abort", {});
  });

  tick();
  setInterval(tick, 1500);
})();
</script>
</body>
</html>`;
}
