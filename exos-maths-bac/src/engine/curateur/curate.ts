// Orchestration : fiche déterministe → habillage LLM exo-par-exo → markdown.

import { chat, type ChatResult } from "./client";
import {
  SYSTEM_HABILLAGE,
  SYSTEM_INTRO_FICHE,
  buildUserPrompt,
  buildIntroPrompt,
} from "./prompts";
import { verifyExoIntegrity, type Issue } from "./verify";
import type { Exo, Fiche } from "../types";

export interface CurateOpts {
  model?: string;
  baseUrl?: string;
  maxTokens?: number;
  temperature?: number;
  concurrency?: number;
}

export interface CurateExoResult {
  md: string | null;
  usage?: ChatResult["usage"];
  fallback: boolean;
  reason?: string;
  issues?: Issue[];
  error?: string;
}

export interface CurateIntroResult {
  md: string | null;
  usage?: ChatResult["usage"];
  error?: string;
}

export interface CurateFicheResult {
  markdown: string;
  stats: {
    exos: number;
    curated: number;
    fallback: number;
    totalTokens: number;
    fallbackReasons: Record<string, number>;
  };
}

function renderExoFallback(e: Exo, idx: number): string {
  let out = `### Exercice ${idx + 1} — ${e.type}\n\n`;
  out += `${e.enonce}\n\n`;
  out += `**Méthode :** $${e.corrige.formule_cle}$\n\n`;
  out += `**Solution :**\n\n`;
  for (const etape of e.corrige.etapes) out += `- ${etape}\n`;
  out += `\n**Réponse :** $${e.corrige.reponse_latex}$\n`;
  return out;
}

export async function curateExo(exo: Exo, opts: CurateOpts = {}): Promise<CurateExoResult> {
  try {
    const r = await chat({
      system: SYSTEM_HABILLAGE,
      user: buildUserPrompt(exo),
      maxTokens: opts.maxTokens ?? 2000,
      temperature: opts.temperature ?? 0.2,
      model: opts.model,
      baseUrl: opts.baseUrl,
    });
    const content = r.content.trim();
    if (!content) return { md: null, usage: r.usage, fallback: true, reason: "empty" };

    const verif = verifyExoIntegrity(exo, content);
    if (!verif.ok) {
      return {
        md: null,
        usage: r.usage,
        fallback: true,
        reason: "integrity",
        issues: verif.issues,
      };
    }
    return { md: content, usage: r.usage, fallback: false, issues: verif.issues };
  } catch (err) {
    return {
      md: null,
      error: err instanceof Error ? err.message : String(err),
      fallback: true,
      reason: "exception",
    };
  }
}

export async function curateIntro(
  chapitre: string,
  nExos: number,
  types: string[],
  opts: CurateOpts = {},
): Promise<CurateIntroResult> {
  try {
    const r = await chat({
      system: SYSTEM_INTRO_FICHE,
      user: buildIntroPrompt(chapitre, nExos, types),
      maxTokens: opts.maxTokens ?? 800,
      temperature: opts.temperature ?? 0.3,
      model: opts.model,
      baseUrl: opts.baseUrl,
    });
    return { md: r.content.trim() || null, usage: r.usage };
  } catch (err) {
    return { md: null, error: err instanceof Error ? err.message : String(err) };
  }
}

async function pMap<T, R>(items: T[], fn: (item: T, i: number) => Promise<R>, limit: number): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]!, i);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, worker);
  await Promise.all(workers);
  return results;
}

export async function curateFiche(
  fiche: Fiche,
  { chapitre, concurrency = 3, ...opts }: CurateOpts & { chapitre: string },
): Promise<CurateFicheResult> {
  const types = [...new Set(fiche.exos.map((e) => e.type))];

  const introP = curateIntro(chapitre, fiche.exos.length, types, opts);
  const exosP = pMap(fiche.exos, (exo) => curateExo(exo, opts), concurrency);

  const [intro, exosR] = await Promise.all([introP, exosP]);

  const blocs: string[] = [];
  const stats = {
    exos: fiche.exos.length,
    curated: 0,
    fallback: 0,
    totalTokens: 0,
    fallbackReasons: {} as Record<string, number>,
  };

  for (let i = 0; i < fiche.exos.length; i++) {
    const exo = fiche.exos[i]!;
    const r = exosR[i]!;
    if (r.fallback || !r.md) {
      blocs.push(renderExoFallback(exo, i));
      stats.fallback++;
      const reason = r.reason ?? "unknown";
      stats.fallbackReasons[reason] = (stats.fallbackReasons[reason] ?? 0) + 1;
    } else {
      blocs.push(r.md);
      stats.curated++;
    }
    if (r.usage?.total_tokens) stats.totalTokens += r.usage.total_tokens;
  }
  if (intro.usage?.total_tokens) stats.totalTokens += intro.usage.total_tokens;

  let md = `# Fiche d'exercices — ${chapitre}\n\n`;
  md += `*Seed : ${fiche.seed} · ${fiche.exos.length} exercices · curateur LLM*\n\n`;
  if (intro.md) md += intro.md + "\n\n";
  md += "---\n\n";
  md += blocs.join("\n\n---\n\n");
  return { markdown: md, stats };
}
