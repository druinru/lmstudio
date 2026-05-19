import { text, tool, type ToolsProviderController } from "@lmstudio/sdk";
import { z } from "zod";
import { configSchematics } from "./configSchematics";
import { searchSources } from "./core/search";
import { fetchSource } from "./core/fetch";
import { extractQuotes } from "./core/extract";
import { verifyConcordance } from "./core/verify";
import { extractFormulas, verifyFormulaConcordance, normalizeFormula, normalizeFormulaPattern } from "./core/formulas";
import { loadCorpus, resolveCorpusPath } from "./core/corpus";
import {
  BO_CHAPITRES_MATHS, THEOREMES_BO, findChapitreBo, findTheoremeBo,
  MATHS_PRIORITY_SITES, MATHS_BLACKLIST,
} from "./bo-data";
import { findCanonicalUrlsMaths } from "./canonical-urls";

function safeRun<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  return fn().catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) }));
}

export async function toolsProvider(ctl: ToolsProviderController) {
  const config = ctl.getPluginConfig(configSchematics);
  const corpusPath = resolveCorpusPath(config.get("corpusPath") || "~/maths-bac/verified.jsonl");
  const searchBackend = (config.get("searchBackend") === "duckduckgo" ? "duckduckgo" : "mAIsearch") as "mAIsearch" | "duckduckgo";
  const fetchBackend = (config.get("fetchBackend") === "http" ? "http" : "mAIfetch") as "mAIfetch" | "http";
  const extraBlacklist = (config.get("extraBlacklist") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const blacklist = [...MATHS_BLACKLIST, ...extraBlacklist];
  const minSources = Math.max(2, config.get("minSourcesForVerified"));
  const fuzzyThreshold = config.get("fuzzyMatchThreshold");
  const formulaTol = config.get("formulaFuzzyTolerance");
  const maxFetchBytes = config.get("maxFetchSize") * 1024;
  const fetchTimeoutSec = config.get("fetchTimeoutSec");

  // ─── BO meta ───────────────────────────────────────────────────────
  const listBoChapitresTool = tool({
    name: "list_bo_chapitres_maths",
    description: text`Liste les chapitres officiels du programme bac maths (terminale spécialité). Utile pour orienter l'élève vers les chapitres canoniques.`,
    parameters: {},
    implementation: () => safeRun(async () => ({ total: BO_CHAPITRES_MATHS.length, chapitres: BO_CHAPITRES_MATHS })),
  });

  const listTheoremesTool = tool({
    name: "list_theoremes_bac",
    description: text`Liste les théorèmes canoniquement attendus au bac maths terminale, avec leur énoncé de référence et leur formule clé.`,
    parameters: {
      domaine: z.enum(["analyse", "geometrie", "algebre", "probabilites"]).optional(),
    },
    implementation: (args) => safeRun(async () => {
      const filtered = args.domaine ? THEOREMES_BO.filter((t) => t.domaine === args.domaine) : THEOREMES_BO;
      return { total: filtered.length, theoremes: filtered };
    }),
  });

  const checkTheoremeTool = tool({
    name: "check_theoreme_bac",
    description: text`Vérifie qu'un théorème est dans le programme bac. Retourne l'énoncé canonique de référence si oui.`,
    parameters: { name: z.string().min(1) },
    implementation: (args) => safeRun(async () => {
      const t = findTheoremeBo(args.name);
      return t ? { canonical: true, theoreme: t } : { canonical: false, warning: `« ${args.name} » n'est pas un théorème explicitement listé dans le programme bac terminale.` };
    }),
  });

  // ─── Tools de vérif (formules + texte) ────────────────────────────
  const searchMathsSourcesTool = tool({
    name: "search_maths_sources",
    description: text`Recherche web spécialisée maths. Sites privilégiés : Wikipédia FR, culture-math.ens.fr, mathworld, Eduscol. Sites de devoirs corrigés blacklistés.`,
    parameters: {
      query: z.string().min(2),
      maxResults: z.number().int().min(1).max(20).optional(),
    },
    implementation: (args) => safeRun(async () => await searchSources({
      query: args.query,
      maxResults: args.maxResults ?? 8,
      backend: searchBackend,
      blacklist,
      prioritySites: MATHS_PRIORITY_SITES,
      timeoutMs: fetchTimeoutSec,
    })),
  });

  const fetchMathsSourceTool = tool({
    name: "fetch_maths_source",
    description: text`Fetch une URL et retourne son texte. Tronqué à ${maxFetchBytes / 1024} KB.`,
    parameters: { url: z.string().url() },
    implementation: (args) => safeRun(async () => await fetchSource({
      url: args.url, backend: fetchBackend, maxBytes: maxFetchBytes, timeoutMs: fetchTimeoutSec,
    })),
  });

  const extractFormulasTool = tool({
    name: "extract_formulas",
    description: text`Extrait les formules mathématiques (LaTeX $…$, \\(…\\), \\[…\\], Unicode E=mc²…) d'un texte. Pas d'appel LLM, regex pure. Normalise chaque formule pour comparaison ultérieure.`,
    parameters: {
      text: z.string().min(1),
      minLength: z.number().int().min(3).max(50).optional(),
    },
    implementation: (args) => safeRun(async () => {
      const formulas = extractFormulas(args.text, { minLength: args.minLength });
      return { total: formulas.length, formulas };
    }),
  });

  const normalizeFormulaTool = tool({
    name: "normalize_formula",
    description: text`Normalise une formule (mapping LaTeX→ASCII, exposants Unicode→^, suppression espaces, multiplication implicite). Utile pour comparer deux écritures.`,
    parameters: { formula: z.string().min(1) },
    implementation: (args) => safeRun(async () => ({
      input: args.formula, normalized: normalizeFormula(args.formula),
    })),
  });

  const verifyFormulaTool = tool({
    name: "verify_formula_concordance",
    description: text`Vérifie qu'une formule candidate est attestée par >= ${minSources} sources de hostnames distincts. Tolère les variations d'écriture (LaTeX vs Unicode vs multiplication implicite). C'est le rempart anti-hallucination pour les formules.`,
    parameters: {
      formula: z.string().min(2).describe("La formule candidate (LaTeX ou Unicode)."),
      sources: z.array(z.object({
        url: z.string().url(),
        text: z.string().min(1),
      })).min(2),
    },
    implementation: (args) => safeRun(async () => verifyFormulaConcordance({
      formula: args.formula,
      sources: args.sources,
      minSources,
      fuzzyTolerance: formulaTol,
    })),
  });

  const verifyStatementTool = tool({
    name: "verify_statement_concordance",
    description: text`Vérifie qu'un énoncé textuel (théorème en français) est attesté par >= ${minSources} sources. Pour l'énoncé d'un théorème, pas pour sa formule.`,
    parameters: {
      statement: z.string().min(15),
      sources: z.array(z.object({
        url: z.string().url(),
        text: z.string().min(1),
      })).min(2),
    },
    implementation: (args) => safeRun(async () => verifyConcordance({
      quote: args.statement,
      sources: args.sources,
      minSources,
      fuzzyThreshold,
    })),
  });

  // ─── Composite : find + verify pour théorème ou formule ───────────
  const findAndVerifyMathsTool = tool({
    name: "find_and_verify_maths",
    description: text`Composite : cherche sur le web une formule ou un énoncé de théorème, fetche les sources prioritaires, extrait les formules, vérifie la concordance multi-source. Privilégie les URLs canoniques (Wikipédia FR, culture-math) injectées automatiquement.`,
    parameters: {
      theoremeOuFormule: z.string().min(2).describe("Nom du théorème (« Pythagore ») ou la formule candidate (« E = mc² »)."),
      domaine: z.string().optional().describe("Domaine maths (analyse, géométrie, probabilités…) pour préciser la recherche."),
    },
    implementation: (args) => safeRun(async () => {
      const warnings: string[] = [];
      const theoremCheck = findTheoremeBo(args.theoremeOuFormule);
      if (theoremCheck) {
        warnings.push(`Théorème canonique BO trouvé : ${theoremCheck.nom}.`);
      }

      const query = [args.theoremeOuFormule, args.domaine, "mathématiques"].filter(Boolean).join(" ");
      const search = await searchSources({
        query, maxResults: 8, backend: searchBackend,
        blacklist, prioritySites: MATHS_PRIORITY_SITES,
        timeoutMs: fetchTimeoutSec,
      });

      const canonicalHits = findCanonicalUrlsMaths({ theoremeOuNotion: args.theoremeOuFormule });
      const dedupUrls = new Set<string>();
      const toFetch: { url: string; title?: string }[] = [];
      for (const c of canonicalHits) {
        if (dedupUrls.has(c.url)) continue;
        dedupUrls.add(c.url);
        toFetch.push({ url: c.url, title: "[canonical]" });
      }
      for (const h of search.hits) {
        if (dedupUrls.has(h.url)) continue;
        dedupUrls.add(h.url);
        toFetch.push(h);
        if (toFetch.length >= 4 + canonicalHits.length) break;
      }
      const canonicalUrlSet = new Set(canonicalHits.map((c) => c.url));

      const fetched = await Promise.allSettled(
        toFetch.map((h) => fetchSource({
          url: h.url, backend: fetchBackend, maxBytes: maxFetchBytes, timeoutMs: fetchTimeoutSec,
        })),
      );
      const sources = fetched
        .map((r) => r.status === "fulfilled" ? r.value : null)
        .filter((x): x is NonNullable<typeof x> => x !== null);

      // Détecte si la query ressemble à une formule (contient =, +, ², etc.)
      const isFormulaQuery = /[=+\-*/^²³√∫∑]/.test(args.theoremeOuFormule);

      let formulaCheck: ReturnType<typeof verifyFormulaConcordance> | null = null;
      let statementCheck: ReturnType<typeof verifyConcordance> | null = null;

      if (isFormulaQuery) {
        formulaCheck = verifyFormulaConcordance({
          formula: args.theoremeOuFormule,
          sources: sources.map((s) => ({ url: s.url, text: s.text })),
          minSources,
          fuzzyTolerance: formulaTol,
        });
      }
      // Si on a un théorème BO, on vérifie aussi son formule clé
      if (theoremCheck?.formuleCle) {
        formulaCheck = verifyFormulaConcordance({
          formula: theoremCheck.formuleCle,
          sources: sources.map((s) => ({ url: s.url, text: s.text })),
          minSources,
          fuzzyTolerance: formulaTol,
        });
      }
      // Et on extrait toutes les formules trouvées comme candidates
      const allFormulas: { formula: string; sourceUrl: string }[] = [];
      for (const s of sources) {
        const fs = extractFormulas(s.text);
        for (const f of fs) allFormulas.push({ formula: f.raw, sourceUrl: s.url });
      }

      // Group par PATTERN abstrait (V1²+V2²=V3²) : matche les formules
      // sémantiquement identiques même avec noms de variables différents
      // (a²+b²=c² ≡ AB²+CA²=BC² ≡ x²+y²=z²).
      const formulaGroups = new Map<string, { raw: string; urls: Set<string>; variants: Set<string> }>();
      for (const f of allFormulas) {
        const norm = normalizeFormula(f.formula);
        const pattern = normalizeFormulaPattern(norm);
        const key = pattern.length >= 5 ? pattern : norm;
        const g = formulaGroups.get(key);
        if (g) { g.urls.add(f.sourceUrl); g.variants.add(f.formula); }
        else formulaGroups.set(key, { raw: f.formula, urls: new Set([f.sourceUrl]), variants: new Set([f.formula]) });
      }
      const verifiedFormulas: { formula: string; sources: string[]; pattern: string; variants: string[] }[] = [];
      for (const [pat, g] of formulaGroups) {
        if (g.urls.size < minSources) continue;
        const hosts = new Set([...g.urls].map((u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } }));
        if (hosts.size < minSources) continue;
        verifiedFormulas.push({ formula: g.raw, pattern: pat, variants: [...g.variants].slice(0, 4), sources: [...g.urls] });
      }

      return {
        query,
        warnings,
        searchBackend: search.backendUsed,
        canonicalUrlsInjected: canonicalHits.length,
        sourcesFetched: sources.length,
        formulasExtracted: allFormulas.length,
        formulasVerified: verifiedFormulas,
        targetFormulaCheck: formulaCheck,
        instruction: verifiedFormulas.length === 0 && !formulaCheck?.ok
          ? "Aucune formule attestée par ≥2 hostnames distincts. Reformule la requête, élargis le domaine, ou accepte que cette formule n'est pas standard."
          : `${verifiedFormulas.length} formule(s) attestée(s). Tu peux les présenter à l'élève.`,
      };
    }),
  });

  const corpusStatusTool = tool({
    name: "maths_corpus_status",
    description: text`Stats du corpus local maths à ${corpusPath}.`,
    parameters: {},
    implementation: () => safeRun(async () => {
      const corpus = await loadCorpus(corpusPath, { minSources });
      return { corpusPath, total: corpus.length, chapitresBo: BO_CHAPITRES_MATHS.length, theoremesBo: THEOREMES_BO.length };
    }),
  });

  return [
    listBoChapitresTool,
    listTheoremesTool,
    checkTheoremeTool,
    searchMathsSourcesTool,
    fetchMathsSourceTool,
    extractFormulasTool,
    normalizeFormulaTool,
    verifyFormulaTool,
    verifyStatementTool,
    findAndVerifyMathsTool,
    corpusStatusTool,
  ];
}
