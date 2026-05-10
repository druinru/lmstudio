// Three source adapters that all return a unified Source object the
// generator can feed to the LLM. Each adapter caps content at MAX_CHARS
// to keep prompts manageable.

const MAX_CHARS = 18_000;
const FETCH_TIMEOUT_MS = 15_000;

export type SourceKind = "wiki" | "url" | "text";

export type Source = {
  kind: SourceKind;
  title: string;       // human-readable label, used in card meta `source:`
  citation: string;    // longer attribution string saved with the deck
  content: string;     // plain text fed to the LLM
  fetched_at: string;  // ISO date, useful for citation freshness
};

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function cap(s: string): string {
  if (s.length <= MAX_CHARS) return s;
  return s.slice(0, MAX_CHARS) + "\n[…tronqué]";
}

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

// --- Wikipedia adapter ----------------------------------------------------

type WikiSearchHit = { title: string; pageid: number };

async function wikiSearch(lang: string, query: string): Promise<WikiSearchHit[]> {
  const url =
    `https://${encodeURIComponent(lang)}.wikipedia.org/w/api.php?` +
    new URLSearchParams({
      action: "query",
      list: "search",
      srsearch: query,
      srlimit: "3",
      format: "json",
      origin: "*",
    }).toString();
  const resp = await fetchWithTimeout(url, {
    headers: { "User-Agent": "lms-plugin-revise-prepare/0.1 (https://github.com/ScanderiaFR/lmstudio-plugins)" },
  });
  if (!resp.ok) throw new Error(`Wikipedia search HTTP ${resp.status}`);
  const json = (await resp.json()) as { query?: { search?: WikiSearchHit[] } };
  return json.query?.search ?? [];
}

async function wikiExtract(lang: string, title: string): Promise<string> {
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
    headers: { "User-Agent": "lms-plugin-revise-prepare/0.1 (https://github.com/ScanderiaFR/lmstudio-plugins)" },
  });
  if (!resp.ok) throw new Error(`Wikipedia extract HTTP ${resp.status}`);
  const json = (await resp.json()) as {
    query?: { pages?: Record<string, { title?: string; extract?: string }> };
  };
  const pages = json.query?.pages ?? {};
  const first = Object.values(pages)[0];
  return first?.extract ?? "";
}

export async function fetchWikiSource(lang: string, query: string): Promise<Source> {
  const hits = await wikiSearch(lang, query);
  if (hits.length === 0) {
    throw new Error(`Aucun résultat Wikipedia (${lang}) pour la requête « ${query} ».`);
  }
  const title = hits[0].title;
  const extract = await wikiExtract(lang, title);
  if (!extract || extract.trim().length < 100) {
    throw new Error(`Article Wikipedia « ${title} » trop court ou vide pour générer des cartes.`);
  }
  const today = todayISO();
  const url = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
  return {
    kind: "wiki",
    title,
    citation: `Wikipédia — « ${title} » — ${url} (consulté le ${today})`,
    content: cap(extract),
    fetched_at: today,
  };
}

// --- URL adapter ----------------------------------------------------------

function stripHtml(html: string): string {
  // Drop <script> and <style> blocks, then strip tags. Naive but enough
  // for cleanish article pages. Decode the most common entities.
  let s = html;
  s = s.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ");
  s = s.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ");
  s = s.replace(/<[^>]+>/g, " ");
  s = s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
       .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  s = s.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n");
  return s.trim();
}

export async function fetchUrlSource(rawUrl: string): Promise<Source> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`URL invalide : « ${rawUrl} ».`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Protocole non supporté : ${url.protocol} (seul http/https est accepté).`);
  }
  const resp = await fetchWithTimeout(url.toString(), {
    headers: {
      "User-Agent": "lms-plugin-revise-prepare/0.1",
      "Accept": "text/html,text/plain,application/xhtml+xml;q=0.9,*/*;q=0.5",
    },
  });
  if (!resp.ok) throw new Error(`URL HTTP ${resp.status} : ${url.toString()}`);
  const ctype = (resp.headers.get("content-type") ?? "").toLowerCase();
  if (ctype.includes("application/pdf")) {
    throw new Error(`URL pointe sur un PDF — non supporté en v1, colle plutôt le texte ou utilise une page HTML.`);
  }
  const raw = await resp.text();
  const text = ctype.includes("text/html") || ctype.includes("xhtml") ? stripHtml(raw) : raw;
  if (text.trim().length < 100) {
    throw new Error(`Contenu trop court pour générer des cartes (${text.trim().length} caractères).`);
  }
  // Try to extract a title for the citation
  const titleMatch = raw.match(/<title>([^<]{1,200})<\/title>/i);
  const title = titleMatch ? titleMatch[1].trim() : url.hostname;
  const today = todayISO();
  return {
    kind: "url",
    title,
    citation: `${title} — ${url.toString()} (consulté le ${today})`,
    content: cap(text),
    fetched_at: today,
  };
}

// --- Pasted text adapter --------------------------------------------------

export function makeTextSource(text: string, label?: string): Source {
  if (text.trim().length < 100) {
    throw new Error(`Texte trop court pour générer des cartes (${text.trim().length} caractères, minimum 100).`);
  }
  const today = todayISO();
  const title = (label?.trim() || "Texte fourni par le parent");
  return {
    kind: "text",
    title,
    citation: `${title} (texte collé le ${today})`,
    content: cap(text),
    fetched_at: today,
  };
}
