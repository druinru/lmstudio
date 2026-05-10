// Two search backends used by factCheck.ts:
//  - DuckDuckGo HTML scrape (no API key, no auth)
//  - Wikipedia REST (concept lookup with full extract)

const FETCH_TIMEOUT_MS = 12_000;

export type SearchHit = {
  title: string;
  url: string;
  snippet: string;
};

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

// --- DuckDuckGo HTML --------------------------------------------------------

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&#x2F;/g, "/");
}

function stripTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim());
}

// DDG redirects search-result links through a uddg= wrapper. Unwrap it.
function unwrapDdgUrl(href: string): string {
  if (!href) return href;
  if (href.startsWith("//")) href = "https:" + href;
  try {
    const u = new URL(href, "https://duckduckgo.com");
    if (u.hostname.includes("duckduckgo.com")) {
      const real = u.searchParams.get("uddg");
      if (real) return decodeURIComponent(real);
    }
    return u.toString();
  } catch {
    return href;
  }
}

export async function searchDuckDuckGo(query: string, region = "wt-wt", limit = 5): Promise<SearchHit[]> {
  const params = new URLSearchParams({ q: query, kl: region });
  const url = `https://html.duckduckgo.com/html/?${params.toString()}`;
  const resp = await fetchWithTimeout(url, {
    method: "POST",
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; lms-plugin-validate/0.1)",
      "Accept": "text/html,*/*;q=0.5",
      "Accept-Language": "fr,en;q=0.7",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });
  if (!resp.ok) throw new Error(`DuckDuckGo HTML HTTP ${resp.status}`);
  const html = await resp.text();
  const hits: SearchHit[] = [];
  // Each result block: <div class="result results_links results_links_deep web-result">
  // with <a class="result__a" href="..."> and <a class="result__snippet" ...>
  const blocks = html.split(/<div\s+class="result\b[^"]*"/i).slice(1);
  for (const block of blocks) {
    if (hits.length >= limit) break;
    const titleMatch = block.match(/<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!titleMatch) continue;
    const url = unwrapDdgUrl(decodeEntities(titleMatch[1]));
    const title = stripTags(titleMatch[2]);
    const snippetMatch =
      block.match(/<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i) ||
      block.match(/<div[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/div>/i);
    const snippet = snippetMatch ? stripTags(snippetMatch[1]) : "";
    if (url && title) hits.push({ title, url, snippet });
  }
  return hits;
}

// --- Wikipedia REST ---------------------------------------------------------

type WikiSearchHit = { title: string; pageid: number; snippet?: string };

async function wikiSearch(lang: string, query: string, limit = 3): Promise<WikiSearchHit[]> {
  const url =
    `https://${encodeURIComponent(lang)}.wikipedia.org/w/api.php?` +
    new URLSearchParams({
      action: "query",
      list: "search",
      srsearch: query,
      srlimit: String(limit),
      format: "json",
      origin: "*",
    }).toString();
  const resp = await fetchWithTimeout(url, {
    headers: { "User-Agent": "lms-plugin-validate/0.1" },
  });
  if (!resp.ok) throw new Error(`Wikipedia search HTTP ${resp.status}`);
  const json = (await resp.json()) as { query?: { search?: WikiSearchHit[] } };
  return json.query?.search ?? [];
}

async function wikiExtract(lang: string, title: string, maxChars = 4000): Promise<string> {
  const url =
    `https://${encodeURIComponent(lang)}.wikipedia.org/w/api.php?` +
    new URLSearchParams({
      action: "query",
      prop: "extracts",
      explaintext: "1",
      exsectionformat: "plain",
      titles: title,
      format: "json",
      redirects: "1",
      origin: "*",
    }).toString();
  const resp = await fetchWithTimeout(url, {
    headers: { "User-Agent": "lms-plugin-validate/0.1" },
  });
  if (!resp.ok) return "";
  const json = (await resp.json()) as {
    query?: { pages?: Record<string, { title?: string; extract?: string }> };
  };
  const pages = json.query?.pages ?? {};
  const first = Object.values(pages)[0];
  const extract = first?.extract ?? "";
  return extract.length > maxChars ? extract.slice(0, maxChars) + "\n[…tronqué]" : extract;
}

export async function searchWikipedia(lang: string, query: string, limit = 2): Promise<SearchHit[]> {
  const hits = await wikiSearch(lang, query, limit);
  const out: SearchHit[] = [];
  for (const h of hits) {
    const extract = await wikiExtract(lang, h.title);
    if (!extract) continue;
    out.push({
      title: `Wikipédia (${lang}) — ${h.title}`,
      url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(h.title.replace(/ /g, "_"))}`,
      snippet: extract,
    });
  }
  return out;
}

// --- Combined --------------------------------------------------------------

export async function searchCombined(
  query: string,
  opts: { wikiLang: string; ddgRegion: string; ddgLimit?: number; wikiLimit?: number },
): Promise<SearchHit[]> {
  const ddgLimit = opts.ddgLimit ?? 4;
  const wikiLimit = opts.wikiLimit ?? 1;
  const [ddg, wiki] = await Promise.allSettled([
    searchDuckDuckGo(query, opts.ddgRegion, ddgLimit),
    searchWikipedia(opts.wikiLang, query, wikiLimit),
  ]);
  const hits: SearchHit[] = [];
  if (wiki.status === "fulfilled") hits.push(...wiki.value);
  if (ddg.status === "fulfilled") hits.push(...ddg.value);
  return hits;
}
