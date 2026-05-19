import { text, tool, type ToolsProviderController } from "@lmstudio/sdk";
import { z } from "zod";
import { configSchematics } from "./configSchematics";
import { searchSources } from "./search";
import { fetchSource } from "./fetch";
import { extractQuotes } from "./extract";
import { verifyConcordance } from "./verify";
import {
  appendToCorpus,
  computeConfirmToken,
  deriveId,
  loadCorpus,
  lookupCorpus,
  resolveCorpusPath,
} from "./corpus";
import type { Citation } from "./types";

function safeRun<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  return fn().catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) }));
}

export async function toolsProvider(ctl: ToolsProviderController) {
  const config = ctl.getPluginConfig(configSchematics);
  const corpusPathRaw = config.get("corpusPath");
  const corpusPath = resolveCorpusPath(corpusPathRaw);
  const searchBackend = (config.get("searchBackend") === "duckduckgo" ? "duckduckgo" : "mAIsearch") as "mAIsearch" | "duckduckgo";
  const fetchBackend = (config.get("fetchBackend") === "http" ? "http" : "mAIfetch") as "mAIfetch" | "http";
  const blacklist = (config.get("domainBlacklist") || "")
    .split(",").map((s) => s.trim()).filter(Boolean);
  const minSources = Math.max(2, config.get("minSourcesForVerified"));
  const fuzzyThreshold = config.get("fuzzyMatchThreshold");
  const maxFetchBytes = config.get("maxFetchSize") * 1024;
  const fetchTimeoutSec = config.get("fetchTimeoutSec");

  // ─── 1. SEARCH ─────────────────────────────────────────────────────────
  const searchSourcesTool = tool({
    name: "search_sources",
    description: text`
      Web-search step. Returns up to N candidate URLs that may contain
      verbatim quotes of an author on a topic. Results are filtered through
      a blacklist of unreliable citation-aggregator domains (Babelio,
      Dicocitations, social media, etc.) — these sites paraphrase freely and
      a citation found ONLY there should never be considered "verified".

      Use this first when the user asks for citations you don't already
      know. Then pick the most promising URLs and call **fetch_source** on
      each. Aim for >= ${minSources} DIFFERENT hostnames if you intend to
      verify a citation downstream.

      Backend: ${searchBackend} (configurable). If mAIsearch is unavailable,
      falls back to a direct DuckDuckGo HTML query (no setup needed).

      **You DO have web search access through this tool.** Use it whenever
      you need fresh evidence — don't refuse claiming "I cannot browse".
    `,
    parameters: {
      query: z.string().min(2).describe("Search query, free-form. Include author + work + topic for best precision."),
      maxResults: z.number().int().min(1).max(20).optional().describe("Number of hits to return after blacklist filtering. Default 8."),
    },
    implementation: (args) =>
      safeRun(async () => {
        const r = await searchSources({
          query: args.query,
          maxResults: args.maxResults ?? 8,
          backend: searchBackend,
          blacklist,
          timeoutMs: fetchTimeoutSec,
        });
        return r;
      }),
  });

  // ─── 2. FETCH ──────────────────────────────────────────────────────────
  const fetchSourceTool = tool({
    name: "fetch_source",
    description: text`
      Fetch a single URL and return its text content as markdown. Used after
      **search_sources** to actually read what each URL says before deciding
      whether a citation is attested.

      Backend: ${fetchBackend} (configurable). mAIfetch handles JS-heavy
      pages, Twitter/X (with auth), and YouTube transcripts. The 'http'
      backend is a static-HTML fallback.

      Output is truncated to ${maxFetchBytes / 1024} KB (configurable). The
      'truncated' flag tells you if there was more.
    `,
    parameters: {
      url: z.string().url().describe("Full URL to fetch."),
    },
    implementation: (args) =>
      safeRun(async () => {
        return await fetchSource({
          url: args.url,
          backend: fetchBackend,
          maxBytes: maxFetchBytes,
          timeoutMs: fetchTimeoutSec,
        });
      }),
  });

  // ─── 3. EXTRACT QUOTES ─────────────────────────────────────────────────
  const extractQuotesTool = tool({
    name: "extract_quotes",
    description: text`
      Deterministic regex pass that pulls out all verbatim quotes between
      typographic ('«…»') or straight ('"…"') quote marks from a text. For
      each quote, attempts to detect the **attribution** (which author
      announced it just before).

      Useful right after **fetch_source** to know what concrete formulations
      a page contains, before deciding which one to try to verify.

      This step is deterministic and runs LOCALLY in the plugin — it does
      NOT call any LLM and never invents content. If a page contains no
      quotes between guillemets, none are returned.
    `,
    parameters: {
      text: z.string().min(1).describe("Source text (typically the .text field returned by fetch_source)."),
      authorFilter: z.string().optional().describe("If set, only return quotes attributed (via author name within 120 chars before) to that author."),
      minLength: z.number().int().min(5).max(200).optional().describe("Min quote length in characters. Default 15."),
      maxLength: z.number().int().min(50).max(2000).optional().describe("Max quote length. Default 400."),
    },
    implementation: (args) =>
      safeRun(async () => {
        const quotes = extractQuotes(args.text, {
          minLength: args.minLength,
          maxLength: args.maxLength,
          authorFilter: args.authorFilter,
        });
        return { quotes, total: quotes.length };
      }),
  });

  // ─── 4. VERIFY CONCORDANCE ─────────────────────────────────────────────
  const verifyConcordanceTool = tool({
    name: "verify_concordance",
    description: text`
      The anti-hallucination gate. Takes a candidate citation and an array
      of fetched sources (each {url, text}), and returns ok=true ONLY if:
      - The citation's normalized signature is found verbatim in
        >= ${minSources} sources with DISTINCT hostnames.
      - The best fuzzy match has Levenshtein distance <= ${fuzzyThreshold}.

      If ok=false, the result explains why (not enough distinct hosts,
      no verbatim match found, formulation too different). This is the
      tool you call before declaring a citation safe to use or to store in
      the corpus.

      **Never trust an LLM's claim that a citation exists without running
      this tool against actual fetched pages.** The LLM (any LLM, including
      you) may have memorised a paraphrase as if it were verbatim — only
      multi-source concordance proves the wording.
    `,
    parameters: {
      quote: z.string().min(15).describe("Candidate citation, exactly as you'd want to print it."),
      sources: z.array(z.object({
        url: z.string().url(),
        text: z.string().min(1).describe("Full or truncated text of the source page (typically from fetch_source)."),
      })).min(2).describe("At least 2 source pages to check against. The pages must come from DIFFERENT hostnames for the check to pass."),
    },
    implementation: (args) =>
      safeRun(async () => verifyConcordance({
        quote: args.quote,
        sources: args.sources,
        minSources,
        fuzzyThreshold,
      })),
  });

  // ─── 5. LOOKUP CORPUS ──────────────────────────────────────────────────
  const lookupCorpusTool = tool({
    name: "lookup_corpus",
    description: text`
      Search the local verified-citations corpus at:
        ${corpusPath}

      Returns up to N hits matching the optional query/notion/author. Use
      this BEFORE going to the web — if the citation is already in the
      corpus, you can quote it directly with full provenance.

      The corpus is JSONL; only entries with >= ${minSources} sources are
      surfaced (a citation with fewer sources is considered untrusted).
    `,
    parameters: {
      query: z.string().optional().describe("Fuzzy text match against texte_fr and aliases (Levenshtein-tolerant)."),
      notion: z.string().optional().describe("Filter by notion slug (e.g. 'liberte', 'conscience')."),
      auteur: z.string().optional().describe("Filter by author name or slug substring (case-insensitive)."),
      limit: z.number().int().min(1).max(50).optional().describe("Max hits to return. Default 10."),
    },
    implementation: (args) =>
      safeRun(async () => {
        const hits = await lookupCorpus({
          path: corpusPath,
          query: args.query,
          notion: args.notion,
          auteur: args.auteur,
          minSources,
          fuzzyThreshold,
          limit: args.limit ?? 10,
        });
        return { corpusPath, hits, total: hits.length };
      }),
  });

  // ─── 6. ADD TO CORPUS (two-step confirm) ───────────────────────────────
  const addToCorpusTool = tool({
    name: "add_to_corpus",
    description: text`
      Append a new verified citation to the local corpus. **Two-step**:
      call once WITHOUT confirmToken to get a preview + a token tied to
      the exact citation+path, then call AGAIN with that confirmToken to
      actually write.

      Hard rules enforced at write time:
        • citation.sources must contain >= ${minSources} URLs with
          DISTINCT hostnames.
        • id is auto-derived from author/work/section if not provided.
        • duplicate id → refusal.

      **You DO have corpus write access through this tool.** The two-step
      confirm exists to give the user a chance to review the exact entry
      before it lands on disk — it is not a refusal, it's a checkpoint.
      Show the preview to the user, then call again with the token.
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
      }).describe("The citation record. Must already have >= 2 sources with distinct hostnames."),
      confirmToken: z.string().optional().describe("Required on the second call. Match exactly the token returned by the first (preview) call."),
    },
    implementation: (args) =>
      safeRun(async () => {
        const c = args.citation as Citation;
        const hosts = new Set(c.sources.map((s) => {
          try { return new URL(s.url).hostname.replace(/^www\./, ""); } catch { return s.url; }
        }));
        if (hosts.size < minSources) {
          return { error: `Citation refusée : sources fournies = ${c.sources.length} mais hostnames distincts = ${hosts.size}, minimum requis = ${minSources}.` };
        }
        const expectedId = c.id || deriveId(c);
        const token = computeConfirmToken({ ...c, id: expectedId }, corpusPath);
        if (!args.confirmToken) {
          return {
            preview: {
              id: expectedId,
              auteur: c.auteur,
              oeuvre: c.oeuvre,
              texte_fr: c.texte_fr,
              sources: c.sources.map((s) => s.url),
              distinctHosts: [...hosts],
              corpusPath,
            },
            confirmToken: token,
            instruction: "Préviens l'utilisateur de ce qui va être écrit, puis rappelle add_to_corpus avec confirmToken=" + token + " pour valider.",
          };
        }
        if (args.confirmToken !== token) {
          return { error: `confirmToken mismatch. Le token a été calculé sur un contenu différent de celui-ci. Recommence sans confirmToken pour obtenir le bon token.` };
        }
        const r = await appendToCorpus({ path: corpusPath, citation: { ...c, id: expectedId } });
        return { ok: true, ...r, corpusPath };
      }),
  });

  // ─── 7. COMPOSITE : ONE-SHOT find+verify ───────────────────────────────
  const findAndVerifyTool = tool({
    name: "find_and_verify",
    description: text`
      Composite convenience tool: runs search_sources → fetch_source (top
      N in parallel) → extract_quotes (per source) → identifies quotes that
      appear in >= ${minSources} sources with distinct hostnames, and
      returns them as candidates.

      Use this when the user just wants "find me reliable Spinoza quotes
      on freedom" without orchestrating the steps yourself. The output is
      a list of candidate citations you can then refine and pass to
      add_to_corpus (with confirm) for permanent storage.

      This tool does NOT call any LLM — only deterministic regex + fuzzy
      matching. It is incapable of inventing.
    `,
    parameters: {
      query: z.string().min(3).describe("Search query (e.g. 'Spinoza liberté Éthique')."),
      auteur: z.string().optional().describe("Restrict extracted quotes to those attributed to this author (recommended)."),
      maxResults: z.number().int().min(2).max(15).optional().describe("Max URLs to search. Default 6."),
      maxFetch: z.number().int().min(2).max(6).optional().describe("Max URLs to actually fetch. Default 4."),
    },
    implementation: (args) =>
      safeRun(async () => {
        const search = await searchSources({
          query: args.query,
          maxResults: args.maxResults ?? 6,
          backend: searchBackend,
          blacklist,
          timeoutMs: fetchTimeoutSec,
        });
        const toFetch = search.hits.slice(0, args.maxFetch ?? 4);
        const fetched = await Promise.allSettled(
          toFetch.map((h) => fetchSource({
            url: h.url, backend: fetchBackend, maxBytes: maxFetchBytes, timeoutMs: fetchTimeoutSec,
          })),
        );
        const sources = fetched
          .map((r) => r.status === "fulfilled" ? r.value : null)
          .filter((x): x is NonNullable<typeof x> => x !== null);

        // Extract per source
        const allQuotes: { quote: string; sourceUrl: string }[] = [];
        for (const s of sources) {
          const qs = extractQuotes(s.text, { authorFilter: args.auteur });
          for (const q of qs) allQuotes.push({ quote: q.raw, sourceUrl: s.url });
        }

        // Group by normalized form and verify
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
          // Run verify_concordance against fetched source texts
          const sourcesForCheck = sources.filter((s) => g.urls.has(s.url)).map((s) => ({ url: s.url, text: s.text }));
          const conc = verifyConcordance({
            quote: g.quote, sources: sourcesForCheck, minSources, fuzzyThreshold,
          });
          if (conc.ok) candidates.push({ quote: g.quote, sources: [...g.urls], concordance: conc });
        }

        return {
          searchBackend: search.backendUsed,
          searchWarnings: search.warnings,
          sourcesFetched: sources.length,
          quotesFound: allQuotes.length,
          candidates,
          instruction: candidates.length === 0
            ? "Aucune citation attestée par >= " + minSources + " hostnames distincts dans ces sources. Élargis la requête, change de sources, ou accepte que cette citation soit incertaine."
            : `${candidates.length} citation(s) attestée(s). Tu peux les passer à add_to_corpus pour les conserver.`,
        };
      }),
  });

  // ─── 8. CORPUS STATUS ──────────────────────────────────────────────────
  const corpusStatusTool = tool({
    name: "corpus_status",
    description: text`
      Quick overview of the local corpus at ${corpusPath}: total citations,
      breakdown by author and by notion. Useful to orient yourself before
      doing extensive work.
    `,
    parameters: {},
    implementation: () =>
      safeRun(async () => {
        const corpus = await loadCorpus(corpusPath, { minSources });
        const byAuteur: Record<string, number> = {};
        const byNotion: Record<string, number> = {};
        for (const c of corpus) {
          byAuteur[c.auteur] = (byAuteur[c.auteur] ?? 0) + 1;
          for (const n of c.notions || ["(unspecified)"]) byNotion[n] = (byNotion[n] ?? 0) + 1;
        }
        return {
          corpusPath,
          total: corpus.length,
          byAuteur: Object.fromEntries(Object.entries(byAuteur).sort((a, b) => b[1] - a[1])),
          byNotion: Object.fromEntries(Object.entries(byNotion).sort((a, b) => b[1] - a[1])),
          minSourcesEnforced: minSources,
        };
      }),
  });

  return [
    searchSourcesTool,
    fetchSourceTool,
    extractQuotesTool,
    verifyConcordanceTool,
    lookupCorpusTool,
    addToCorpusTool,
    findAndVerifyTool,
    corpusStatusTool,
  ];
}
