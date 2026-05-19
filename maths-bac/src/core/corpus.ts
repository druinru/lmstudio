import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
import { normalize } from "./extract";
import { levenshteinNorm } from "./verify";
import type { Citation, CorpusLookupHit } from "./types";

export function expandTilde(p: string): string {
  if (!p) return p;
  if (p === "~") return homedir();
  if (p.startsWith("~/")) return homedir() + p.slice(1);
  return p;
}

export function resolveCorpusPath(raw: string): string {
  const trimmed = (raw || "").trim();
  const path = trimmed || `${homedir()}/citations/verified.jsonl`;
  return expandTilde(path);
}

export async function loadCorpus(path: string, opts: { minSources?: number } = {}): Promise<Citation[]> {
  if (!existsSync(path)) return [];
  const minSources = opts.minSources ?? 2;
  const raw = await readFile(path, "utf8");
  const out: Citation[] = [];
  for (const line of raw.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("//")) continue;
    try {
      const c = JSON.parse(t) as Citation;
      if (!c || !c.texte_fr || !Array.isArray(c.sources)) continue;
      if (c.sources.length < minSources) continue;
      out.push(c);
    } catch { /* skip malformed line */ }
  }
  return out;
}

export async function lookupCorpus(opts: {
  path: string;
  query?: string;
  notion?: string;
  auteur?: string;
  minSources: number;
  fuzzyThreshold: number;
  limit: number;
}): Promise<CorpusLookupHit[]> {
  const corpus = await loadCorpus(opts.path, { minSources: opts.minSources });
  const hits: CorpusLookupHit[] = [];

  for (const c of corpus) {
    if (opts.notion && c.notions && !c.notions.includes(opts.notion)) continue;
    if (opts.auteur) {
      const wantNorm = normalize(opts.auteur);
      const candidatesAuteur = [c.auteur, c.auteur_slug || ""].map(normalize);
      if (!candidatesAuteur.some((a) => a.includes(wantNorm))) continue;
    }
    let similarity = 0;
    if (opts.query && opts.query.trim()) {
      const qNorm = normalize(opts.query);
      const candidates = [c.texte_fr, ...(c.aliases || [])];
      // Substring match first: if the user query appears verbatim inside
      // the citation (or vice versa), similarity = 0 (perfect partial match).
      // Otherwise, Levenshtein on the best-aligned window of length |qNorm|.
      let best = 1.0;
      for (const t of candidates) {
        const tNorm = normalize(t);
        if (tNorm.includes(qNorm) || qNorm.includes(tNorm)) { best = 0; break; }
        // Sliding window comparison: scan tNorm for the best window of size |qNorm|
        if (tNorm.length >= qNorm.length) {
          const step = Math.max(1, Math.floor(qNorm.length / 4));
          for (let i = 0; i + qNorm.length <= tNorm.length; i += step) {
            const d = levenshteinNorm(qNorm, tNorm.slice(i, i + qNorm.length));
            if (d < best) best = d;
            if (best === 0) break;
          }
        }
        // Also try the global distance for very short citations
        const global = levenshteinNorm(qNorm, tNorm);
        if (global < best) best = global;
      }
      similarity = best;
      if (similarity > opts.fuzzyThreshold * 3) continue;
    } else {
      // Pas de query → on liste seulement
      similarity = 0;
    }
    hits.push({ id: c.id || c.auteur + "/" + c.oeuvre, similarity, citation: c });
  }

  hits.sort((a, b) => a.similarity - b.similarity);
  return hits.slice(0, opts.limit);
}

function slugify(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function deriveId(c: Citation): string {
  const auteur = slugify(c.auteur_slug || c.auteur);
  const oeuvre = slugify(c.oeuvre);
  const partie = c.partie ? "-" + slugify(c.partie) : "";
  const ref = c.reference ? "-" + slugify(c.reference) : "";
  return `${auteur}-${oeuvre}${partie}${ref}`.slice(0, 80);
}

export function computeConfirmToken(citation: Citation, corpusPath: string): string {
  const h = createHash("sha256");
  h.update(corpusPath);
  h.update(citation.texte_fr);
  h.update(citation.auteur);
  h.update(citation.oeuvre);
  for (const s of citation.sources) h.update(s.url);
  return h.digest("hex").slice(0, 16);
}

export async function appendToCorpus(opts: {
  path: string;
  citation: Citation;
}): Promise<{ id: string; total: number }> {
  const path = opts.path;
  const dir = dirname(path);
  if (!existsSync(dir)) await mkdir(dir, { recursive: true });

  const id = opts.citation.id || deriveId(opts.citation);
  const stamped: Citation = {
    id,
    confidence: 1.0,
    ...opts.citation,
  };

  // Préviens les doublons d'id
  const existing = await loadCorpus(path, { minSources: 1 });
  if (existing.some((c) => c.id === id)) {
    throw new Error(`Citation id "${id}" déjà présente dans ${path}. Choisis un id explicite différent.`);
  }

  const line = JSON.stringify(stamped) + "\n";
  await writeFile(path, line, { flag: "a" });
  return { id, total: existing.length + 1 };
}
