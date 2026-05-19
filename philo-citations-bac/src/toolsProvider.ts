import { text, tool, type ToolsProviderController } from "@lmstudio/sdk";
import { z } from "zod";
import { configSchematics } from "./configSchematics";
import { searchSources } from "./core/search";
import { fetchSource } from "./core/fetch";
import { extractQuotes } from "./core/extract";
import { verifyConcordance } from "./core/verify";
import {
  appendToCorpus,
  computeConfirmToken,
  deriveId,
  loadCorpus,
  lookupCorpus,
  resolveCorpusPath,
} from "./core/corpus";
import type { Citation } from "./core/types";
import {
  BO_NOTIONS,
  BO_AUTEURS,
  isCanonicalBoAuthor,
  isCanonicalBoNotion,
  findNotionBo,
  PHILO_BLACKLIST,
  PHILO_PRIORITY_SITES,
} from "./bo-data";
import { findCanonicalUrls, countCanonicalEntries } from "./canonical-urls";

function safeRun<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  return fn().catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) }));
}

export async function toolsProvider(ctl: ToolsProviderController) {
  const config = ctl.getPluginConfig(configSchematics);
  const corpusPath = resolveCorpusPath(config.get("corpusPath") || "~/philo-citations/verified.jsonl");
  const searchBackend = (config.get("searchBackend") === "duckduckgo" ? "duckduckgo" : "mAIsearch") as "mAIsearch" | "duckduckgo";
  const fetchBackend = (config.get("fetchBackend") === "http" ? "http" : "mAIfetch") as "mAIfetch" | "http";
  const extraBlacklist = (config.get("extraBlacklist") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const blacklist = [...PHILO_BLACKLIST, ...extraBlacklist];
  const minSources = Math.max(2, config.get("minSourcesForVerified"));
  const fuzzyThreshold = config.get("fuzzyMatchThreshold");
  const maxFetchBytes = config.get("maxFetchSize") * 1024;
  const fetchTimeoutSec = config.get("fetchTimeoutSec");

  // Enrichit la requête de recherche avec un hint de sites prioritaires philo
  function philoQuery(q: string): string {
    return q; // pas de hack site:, on garde simple ; le blacklist suffit
  }

  // ─── BO meta-tools ─────────────────────────────────────────────────────

  const listBoNotionsTool = tool({
    name: "list_bo_notions",
    description: text`
      Returns the 17 canonical notions of the French baccalauréat philosophy
      programme (arrêté du 19-7-2019). Each notion has a slug, a title, and
      its perspective(s). Call this first when a user asks "what topics can
      I work on for the bac?" or "is X a real bac topic?".

      CRITICAL: only these 17 notions can ground a dissertation subject.
      Le désir, la mémoire, l'autrui, la mort, etc. are NOT on this list
      and cannot be the main topic of a bac dissertation.
    `,
    parameters: {},
    implementation: () =>
      safeRun(async () => ({ total: BO_NOTIONS.length, notions: BO_NOTIONS })),
  });

  const checkBoNotionTool = tool({
    name: "check_bo_notion",
    description: text`
      Check whether a given word is one of the 17 canonical bac notions.
      Returns { canonical: true/false } with a warning when it's a
      common-but-non-canonical pseudo-notion (le désir, la mémoire…).

      USE this BEFORE you accept to write a dissertation plan on a topic
      a user proposes — if it's not canonical, redirect them to a real
      notion that captures their interest (e.g. "le désir" → "le bonheur"
      or "la liberté").
    `,
    parameters: {
      name: z.string().min(1).describe("Notion name (e.g. 'liberté', 'la conscience', 'desir')."),
    },
    implementation: (args) =>
      safeRun(async () => isCanonicalBoNotion(args.name)),
  });

  const listBoAuthorsTool = tool({
    name: "list_bo_authors",
    description: text`
      Returns the ~80 canonical authors of the bac philosophy programme,
      grouped by period (Antiquité, Moderne, Contemporaine). Étudier UNE
      œuvre d'un de ces auteurs est obligatoire au bac.

      Authors NOT on this list (Lacan, Deleuze, Derrida, Habermas…) can be
      mentioned in paraphrase but should NEVER be quoted verbatim between
      guillemets in a bac dissertation.
    `,
    parameters: {
      periode: z.enum(["antiquite_et_moyen_age", "moderne", "contemporaine"]).optional().describe("Filter by period. Omit to get all."),
    },
    implementation: (args) =>
      safeRun(async () => {
        const filtered = args.periode ? BO_AUTEURS.filter((a) => a.periode === args.periode) : BO_AUTEURS;
        return { total: filtered.length, auteurs: filtered.map((a) => ({ nom: a.nom, periode: a.periode })) };
      }),
  });

  const checkBoAuthorTool = tool({
    name: "check_bo_author",
    description: text`
      Check whether a given name is a canonical bac author (in the programme
      officiel). Returns { canonical: true/false } with details.

      USE this BEFORE accepting to quote an author verbatim in a bac
      dissertation. Lacan, Deleuze, etc. → canonical=false → paraphrase
      only.
    `,
    parameters: {
      name: z.string().min(1).describe("Author name (e.g. 'Spinoza', 'Lacan', 'Hannah Arendt')."),
    },
    implementation: (args) =>
      safeRun(async () => isCanonicalBoAuthor(args.name)),
  });

  // ─── Citation verifier tools (core), specialized for philo ─────────────

  const searchPhiloSourcesTool = tool({
    name: "search_philo_sources",
    description: text`
      Web search specialized for bac philosophy. Returns candidate URLs,
      filtered through a blacklist of citation-aggregator sites (Babelio,
      Dicocitations, social media). Prioritizes academic philo sources
      (Wikisource, palimpsestes.fr, philolog.fr, etc.).

      Use this first when you need fresh citations. Then call
      fetch_philo_source on the top hits, and verify_philo_concordance on
      the quotes you extract.
    `,
    parameters: {
      query: z.string().min(2).describe("Search query, free-form. Include author + work + notion for precision."),
      maxResults: z.number().int().min(1).max(20).optional().describe("Number of results. Default 8."),
    },
    implementation: (args) =>
      safeRun(async () => {
        return await searchSources({
          query: philoQuery(args.query),
          maxResults: args.maxResults ?? 8,
          backend: searchBackend,
          blacklist,
          prioritySites: PHILO_PRIORITY_SITES,
          timeoutMs: fetchTimeoutSec,
        });
      }),
  });

  const fetchPhiloSourceTool = tool({
    name: "fetch_philo_source",
    description: text`
      Fetch a single URL and return its text (truncated to ${maxFetchBytes / 1024} KB).
      Use after search_philo_sources to read what each page actually says.
    `,
    parameters: {
      url: z.string().url(),
    },
    implementation: (args) =>
      safeRun(async () => await fetchSource({
        url: args.url,
        backend: fetchBackend,
        maxBytes: maxFetchBytes,
        timeoutMs: fetchTimeoutSec,
      })),
  });

  const extractPhiloQuotesTool = tool({
    name: "extract_philo_quotes",
    description: text`
      Deterministic regex pass that pulls verbatim quotes from a text and
      attempts to attribute each to a CANONICAL BAC AUTHOR (recognized
      from the BO programme).

      No LLM is invoked — pure regex. If a page contains no guillemets,
      nothing is returned. If a quote is attributed to a non-canonical
      author (Lacan, etc.), it's still returned, with a warning.
    `,
    parameters: {
      text: z.string().min(1),
      authorFilter: z.string().optional().describe("Restrict to quotes attributed to this author."),
    },
    implementation: (args) =>
      safeRun(async () => {
        const quotes = extractQuotes(args.text, { authorFilter: args.authorFilter });
        const enriched = quotes.map((q) => {
          if (!q.attributedTo) return { ...q, authorIsCanonical: null as boolean | null };
          const check = isCanonicalBoAuthor(q.attributedTo);
          return { ...q, authorIsCanonical: check.canonical, authorWarning: check.warning };
        });
        return { quotes: enriched, total: enriched.length };
      }),
  });

  const verifyPhiloConcordanceTool = tool({
    name: "verify_philo_concordance",
    description: text`
      The anti-hallucination gate. Returns ok=true ONLY if the citation
      appears in >= ${minSources} sources with DISTINCT hostnames and
      similar enough wording (Levenshtein <= ${fuzzyThreshold}).

      Run this on EVERY citation before declaring it usable for a bac
      dissertation. The bac grader will fact-check, and a hallucinated
      Kant quote is an instant red flag.
    `,
    parameters: {
      quote: z.string().min(15),
      sources: z.array(z.object({
        url: z.string().url(),
        text: z.string().min(1),
      })).min(2),
    },
    implementation: (args) =>
      safeRun(async () => verifyConcordance({
        quote: args.quote,
        sources: args.sources,
        minSources,
        fuzzyThreshold,
      })),
  });

  const lookupPhiloCorpusTool = tool({
    name: "lookup_philo_corpus",
    description: text`
      Search the local verified bac-philo citations at:
        ${corpusPath}

      Filter by notion (one of the 17 bac notions), by author (canonical
      or otherwise), or by free-text query (fuzzy match). Use this FIRST
      before going to the web — if the citation is already verified, just
      quote it.
    `,
    parameters: {
      query: z.string().optional(),
      notion: z.string().optional().describe("Notion slug (e.g. 'liberte'). Use list_bo_notions to see options."),
      auteur: z.string().optional(),
      limit: z.number().int().min(1).max(50).optional(),
    },
    implementation: (args) =>
      safeRun(async () => {
        // Si notion fournie, validation préalable
        let notionWarning: string | undefined;
        if (args.notion) {
          const check = isCanonicalBoNotion(args.notion);
          if (!check.canonical) notionWarning = check.warning;
        }
        const hits = await lookupCorpus({
          path: corpusPath,
          query: args.query,
          notion: findNotionBo(args.notion ?? "")?.slug,
          auteur: args.auteur,
          minSources,
          fuzzyThreshold,
          limit: args.limit ?? 10,
        });
        return { corpusPath, hits, total: hits.length, notionWarning };
      }),
  });

  const addPhiloToCorpusTool = tool({
    name: "add_philo_to_corpus",
    description: text`
      Append a new bac-verified citation. Two-step (call once for preview
      + token, call again with token to write).

      Enforces:
        • Author must be canonical BO (warning otherwise).
        • Notions must be in the 17 (filtered if not).
        • >= ${minSources} sources with distinct hostnames.
        • No duplicate id.
    `,
    parameters: {
      citation: z.object({
        id: z.string().optional(),
        auteur: z.string().min(2),
        auteur_slug: z.string().optional(),
        oeuvre: z.string().min(1),
        partie: z.string().optional().nullable(),
        reference: z.string().optional().nullable(),
        annee_publication: z.number().int().optional().nullable(),
        texte_fr: z.string().min(15),
        texte_original: z.string().optional().nullable(),
        langue_originale: z.string().optional().nullable(),
        traducteur_canonique: z.string().optional().nullable(),
        aliases: z.array(z.string()).optional(),
        notions: z.array(z.string()).optional(),
        auteur_canonique_bo: z.boolean().optional(),
        sources: z.array(z.object({
          url: z.string().url(),
          kind: z.string().optional(),
          extract: z.string().optional(),
          fetched: z.string().optional(),
        })).min(2),
        notes: z.string().optional(),
      }),
      confirmToken: z.string().optional(),
    },
    implementation: (args) =>
      safeRun(async () => {
        const c = args.citation as Citation;
        const warnings: string[] = [];

        // Validation BO author
        const authorCheck = isCanonicalBoAuthor(c.auteur);
        if (!authorCheck.canonical && authorCheck.warning) warnings.push(authorCheck.warning);

        // Filtre notions canoniques
        const validNotions = (c.notions || []).filter((n) => findNotionBo(n) !== null);
        if (c.notions && c.notions.length !== validNotions.length) {
          warnings.push(`Notions non-canoniques filtrées : ${c.notions.filter((n) => !validNotions.includes(n)).join(", ")}`);
        }

        const hosts = new Set(c.sources.map((s) => {
          try { return new URL(s.url).hostname.replace(/^www\./, ""); } catch { return s.url; }
        }));
        if (hosts.size < minSources) {
          return { error: `Citation refusée : ${hosts.size} hostname(s) distinct(s), minimum requis = ${minSources}.`, warnings };
        }

        const stamped: Citation = {
          ...c,
          notions: validNotions.length ? validNotions : c.notions,
          auteur_canonique_bo: authorCheck.canonical,
        };
        const expectedId = stamped.id || deriveId(stamped);
        const token = computeConfirmToken({ ...stamped, id: expectedId }, corpusPath);

        if (!args.confirmToken) {
          return {
            preview: {
              id: expectedId,
              auteur: stamped.auteur,
              auteur_canonique_bo: stamped.auteur_canonique_bo,
              oeuvre: stamped.oeuvre,
              texte_fr: stamped.texte_fr,
              notions: stamped.notions,
              sources: stamped.sources.map((s) => s.url),
              distinctHosts: [...hosts],
              corpusPath,
            },
            warnings,
            confirmToken: token,
            instruction: "Affiche la preview à l'utilisateur, signale les warnings, puis rappelle add_philo_to_corpus avec confirmToken=" + token + " pour écrire.",
          };
        }
        if (args.confirmToken !== token) {
          return { error: "confirmToken mismatch. Rappelle sans token pour obtenir le bon.", warnings };
        }
        const r = await appendToCorpus({ path: corpusPath, citation: { ...stamped, id: expectedId } });
        return { ok: true, ...r, corpusPath, warnings };
      }),
  });

  const findAndVerifyPhiloTool = tool({
    name: "find_and_verify_philo",
    description: text`
      Composite: search + fetch + extract + concordance, specialized for
      bac philo. Returns a list of citations attested by >= ${minSources}
      distinct hostnames.

      Pre-flight: validates that 'notion' and 'auteur' are canonical BO.
      If not, surfaces a warning before running.
    `,
    parameters: {
      auteur: z.string().min(2).describe("Author (canonical BO recommended)."),
      notion: z.string().optional().describe("Notion (one of the 17 BO)."),
      oeuvre: z.string().optional().describe("Specific work, if known."),
      maxResults: z.number().int().min(2).max(15).optional(),
      maxFetch: z.number().int().min(2).max(6).optional(),
    },
    implementation: (args) =>
      safeRun(async () => {
        const warnings: string[] = [];
        const authorCheck = isCanonicalBoAuthor(args.auteur);
        if (!authorCheck.canonical && authorCheck.warning) warnings.push(authorCheck.warning);
        if (args.notion) {
          const notionCheck = isCanonicalBoNotion(args.notion);
          if (!notionCheck.canonical && notionCheck.warning) warnings.push(notionCheck.warning);
        }

        const query = [args.auteur, args.oeuvre, args.notion, "citation"].filter(Boolean).join(" ");
        const search = await searchSources({
          query,
          maxResults: args.maxResults ?? 6,
          backend: searchBackend,
          blacklist,
          prioritySites: PHILO_PRIORITY_SITES,
          timeoutMs: fetchTimeoutSec,
        });

        // Étape clé : on AJOUTE les URLs canoniques connues (Wikisource etc.)
        // aux URLs trouvées par la recherche. Garantit qu'au moins une source
        // académique de référence sera consultée pour ce (auteur, œuvre).
        const canonicalHits = findCanonicalUrls({
          auteur: args.auteur,
          oeuvre: args.oeuvre,
        });
        const dedupUrls = new Set<string>();
        const toFetch: { url: string; title?: string }[] = [];
        for (const c of canonicalHits) {
          if (dedupUrls.has(c.url)) continue;
          dedupUrls.add(c.url);
          toFetch.push({ url: c.url, title: `[canonical] ${c.traducteur ?? "edition de référence"}` });
        }
        for (const h of search.hits) {
          if (dedupUrls.has(h.url)) continue;
          dedupUrls.add(h.url);
          toFetch.push(h);
          if (toFetch.length >= (args.maxFetch ?? 4) + canonicalHits.length) break;
        }
        // On marque les URLs canoniques pour l'extraction "sans filtre auteur"
        const canonicalUrlSet = new Set(canonicalHits.map((c) => c.url));
        const fetched = await Promise.allSettled(
          toFetch.map((h) => fetchSource({
            url: h.url, backend: fetchBackend, maxBytes: maxFetchBytes, timeoutMs: fetchTimeoutSec,
          })),
        );
        const sources = fetched
          .map((r) => r.status === "fulfilled" ? r.value : null)
          .filter((x): x is NonNullable<typeof x> => x !== null);

        const allQuotes: { quote: string; sourceUrl: string }[] = [];
        for (const s of sources) {
          const isCanonical = canonicalUrlSet.has(s.url);
          // Sur les pages canoniques (texte primaire de l'auteur), pas
          // d'authorFilter — le texte EST par cet auteur, on extrait tout.
          // Sur les pages secondaires (aggrégateurs), on garde le filtre
          // pour éviter le bruit multi-auteur.
          const qs = extractQuotes(s.text, isCanonical ? {} : { authorFilter: args.auteur });
          for (const q of qs) allQuotes.push({ quote: q.raw, sourceUrl: s.url });
        }

        const groups = new Map<string, { quote: string; urls: Set<string> }>();
        for (const q of allQuotes) {
          const key = q.quote.toLowerCase().replace(/\s+/g, " ").slice(0, 60);
          const g = groups.get(key);
          if (g) g.urls.add(q.sourceUrl);
          else groups.set(key, { quote: q.quote, urls: new Set([q.sourceUrl]) });
        }

        const candidates: { quote: string; sources: string[]; concordance: ReturnType<typeof verifyConcordance> }[] = [];
        for (const g of groups.values()) {
          if (g.urls.size < minSources) continue;
          const sourcesForCheck = sources.filter((s) => g.urls.has(s.url)).map((s) => ({ url: s.url, text: s.text }));
          const conc = verifyConcordance({
            quote: g.quote, sources: sourcesForCheck, minSources, fuzzyThreshold,
          });
          if (conc.ok) candidates.push({ quote: g.quote, sources: [...g.urls], concordance: conc });
        }

        return {
          query,
          warnings,
          searchBackend: search.backendUsed,
          searchWarnings: search.warnings,
          canonicalUrlsInjected: canonicalHits.length,
          sourcesFetched: sources.length,
          quotesFound: allQuotes.length,
          candidates,
          instruction: candidates.length === 0
            ? "Aucune citation attestée. Élargis la requête ou essaie une autre œuvre."
            : `${candidates.length} citation(s) attestée(s). Tu peux passer chacune à add_philo_to_corpus.`,
        };
      }),
  });

  const corpusStatusTool = tool({
    name: "philo_corpus_status",
    description: text`Overview of the local bac-philo corpus at ${corpusPath}.`,
    parameters: {},
    implementation: () =>
      safeRun(async () => {
        const corpus = await loadCorpus(corpusPath, { minSources });
        const byAuteur: Record<string, number> = {};
        const byNotion: Record<string, number> = {};
        for (const c of corpus) {
          byAuteur[c.auteur] = (byAuteur[c.auteur] ?? 0) + 1;
          for (const n of c.notions || ["(none)"]) byNotion[n] = (byNotion[n] ?? 0) + 1;
        }
        return {
          corpusPath,
          total: corpus.length,
          byAuteur: Object.fromEntries(Object.entries(byAuteur).sort((a, b) => b[1] - a[1])),
          byNotion: Object.fromEntries(Object.entries(byNotion).sort((a, b) => b[1] - a[1])),
          coverage: {
            notionsCovered: Object.keys(byNotion).filter((n) => findNotionBo(n)).length,
            totalNotions: BO_NOTIONS.length,
            authorsCovered: Object.keys(byAuteur).length,
            totalAuthorsBo: BO_AUTEURS.length,
          },
        };
      }),
  });

  return [
    listBoNotionsTool,
    checkBoNotionTool,
    listBoAuthorsTool,
    checkBoAuthorTool,
    searchPhiloSourcesTool,
    fetchPhiloSourceTool,
    extractPhiloQuotesTool,
    verifyPhiloConcordanceTool,
    lookupPhiloCorpusTool,
    addPhiloToCorpusTool,
    findAndVerifyPhiloTool,
    corpusStatusTool,
  ];
}
