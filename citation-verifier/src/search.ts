import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { existsSync } from "node:fs";
import type { SearchHit } from "./types";

// All external commands are invoked with spawn() and args passed as an array
// (no shell, no interpolation, no injection). We only invoke mAIsearch which
// is a trusted local Rust binary the user installed themselves.

function maybeMAIsearchBin(): string | null {
  const candidates = [
    `${homedir()}/.cargo/bin/mAIsearch`,
    "/usr/local/bin/mAIsearch",
    "/opt/homebrew/bin/mAIsearch",
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  return null;
}

function runCmd(cmd: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    const t = setTimeout(() => { p.kill("SIGKILL"); rej(new Error(`timeout after ${timeoutMs}ms`)); }, timeoutMs);
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("close", (code) => {
      clearTimeout(t);
      if (code === 0) res(stdout);
      else rej(new Error(`${cmd} returned ${code}: ${stderr.slice(0, 400)}`));
    });
    p.on("error", (e) => { clearTimeout(t); rej(e); });
  });
}

function parseMAIsearchMarkdown(md: string): SearchHit[] {
  const hits: SearchHit[] = [];
  const re = /^##\s*\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md)) !== null) {
    const snippetMatch = md.slice(m.index, m.index + 1200).match(/\n\n([^\n]+(?:\n[^\n]+)?)/);
    hits.push({
      title: m[1].trim(),
      url: m[2],
      snippet: snippetMatch?.[1]?.replace(/^\*[^*]+\*/, "").trim().slice(0, 300),
    });
  }
  return hits;
}

function applyBlacklist(hits: SearchHit[], blacklist: string[]): SearchHit[] {
  return hits.filter((h) => !blacklist.some((d) => h.url.includes(d)));
}

async function ddgFallback(query: string, timeoutMs: number, max: number): Promise<SearchHit[]> {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "user-agent": "Mozilla/5.0 (citation-verifier)" },
    });
    if (!res.ok) throw new Error(`DDG ${res.status}`);
    const html = await res.text();
    const hits: SearchHit[] = [];
    const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([^<]+)<\/a>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null && hits.length < max) {
      let href = m[1];
      const real = href.match(/uddg=([^&]+)/);
      if (real) href = decodeURIComponent(real[1]);
      hits.push({ title: m[2].trim(), url: href });
    }
    return hits;
  } finally {
    clearTimeout(t);
  }
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}

// Quand prioritySites est fourni, on fait DEUX recherches en parallèle :
//   1. requête standard
//   2. requête restreinte : "<query> (site:A OR site:B OR ...)"
// Les hits de la 2e passe sont placés EN TÊTE après dédup. Garantit que si
// la source canonique (Wikisource, palimpsestes...) existe pour ce sujet,
// elle remonte avant les aggrégateurs.
async function ddgWithPriority(query: string, prioritySites: string[], timeoutMs: number, max: number): Promise<SearchHit[]> {
  if (prioritySites.length === 0) return ddgFallback(query, timeoutMs, max);
  const siteFilter = `(${prioritySites.map((s) => `site:${s}`).join(" OR ")})`;
  const priorityQuery = `${query} ${siteFilter}`;
  const [generalRes, priorityRes] = await Promise.allSettled([
    ddgFallback(query, timeoutMs, max),
    ddgFallback(priorityQuery, timeoutMs, max),
  ]);
  const general = generalRes.status === "fulfilled" ? generalRes.value : [];
  const priority = priorityRes.status === "fulfilled" ? priorityRes.value : [];
  const seen = new Set<string>();
  const merged: SearchHit[] = [];
  for (const list of [priority, general]) {
    for (const h of list) {
      if (seen.has(h.url)) continue;
      seen.add(h.url);
      merged.push(h);
    }
  }
  // Aussi : si une URL n'est pas dans `priority` mais que son hostname est dans
  // prioritySites, on la promeut au début (l'ordre DDG général peut déjà
  // contenir Wikisource sans avoir besoin du site: filter).
  const prioritySet = new Set(prioritySites);
  merged.sort((a, b) => {
    const aPriority = prioritySet.has(hostOf(a.url)) ? 0 : 1;
    const bPriority = prioritySet.has(hostOf(b.url)) ? 0 : 1;
    return aPriority - bPriority;
  });
  return merged;
}

export async function searchSources(opts: {
  query: string;
  maxResults: number;
  backend: "mAIsearch" | "duckduckgo";
  blacklist: string[];
  prioritySites?: string[];
  timeoutMs: number;
}): Promise<{ hits: SearchHit[]; backendUsed: string; warnings: string[] }> {
  const warnings: string[] = [];
  const prioritySites = opts.prioritySites ?? [];

  if (opts.backend === "mAIsearch") {
    const bin = maybeMAIsearchBin();
    if (bin) {
      try {
        // mAIsearch ne supporte pas nativement le site: filter ; on fait juste
        // la requête standard et on trie les prioritySites en tête.
        const out = await runCmd(bin, [opts.query, "-n", String(Math.max(opts.maxResults, 10))], opts.timeoutMs * 1000);
        const all = parseMAIsearchMarkdown(out);
        const filtered = applyBlacklist(all, opts.blacklist);
        if (prioritySites.length > 0) {
          const prioritySet = new Set(prioritySites);
          filtered.sort((a, b) => {
            const aP = prioritySet.has(hostOf(a.url)) ? 0 : 1;
            const bP = prioritySet.has(hostOf(b.url)) ? 0 : 1;
            return aP - bP;
          });
        }
        const top = filtered.slice(0, opts.maxResults);
        if (top.length === 0 && all.length > 0) {
          warnings.push(`Tous les ${all.length} résultats mAIsearch sont blacklistés.`);
        }
        return { hits: top, backendUsed: "mAIsearch", warnings };
      } catch (e) {
        warnings.push(`mAIsearch failed (${(e as Error).message}), fallback DDG`);
      }
    } else {
      warnings.push("mAIsearch binary not found, fallback DuckDuckGo");
    }
  }

  const ddgHits = await ddgWithPriority(opts.query, prioritySites, opts.timeoutMs * 1000, Math.max(opts.maxResults, 10));
  const filtered = applyBlacklist(ddgHits, opts.blacklist).slice(0, opts.maxResults);
  if (filtered.length === 0 && ddgHits.length > 0) {
    warnings.push(`Tous les ${ddgHits.length} résultats DDG sont blacklistés.`);
  }
  return { hits: filtered, backendUsed: "duckduckgo", warnings };
}
