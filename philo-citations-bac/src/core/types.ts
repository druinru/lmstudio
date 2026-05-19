export type SearchHit = {
  title: string;
  url: string;
  snippet?: string;
};

export type FetchedSource = {
  url: string;
  title: string | null;
  text: string;
  fetchedAt: string; // ISO date
  bytes: number;
  truncated: boolean;
};

export type Quote = {
  raw: string;
  normalized: string;
  attributedTo: string | null;
  index: number;
};

export type SourceRef = {
  url: string;
  kind?: string;
  extract?: string;
  fetched?: string;
};

export type Citation = {
  id?: string;
  auteur: string;
  auteur_slug?: string;
  oeuvre: string;
  partie?: string | null;
  reference?: string | null;
  annee_publication?: number | null;
  texte_fr: string;
  texte_original?: string | null;
  langue_originale?: string | null;
  traducteur_canonique?: string | null;
  aliases?: string[];
  notions?: string[];
  auteur_canonique_bo?: boolean;
  sources: SourceRef[];
  confidence?: number;
  notes?: string;
};

export type ConcordanceResult = {
  ok: boolean;
  reason?: string;
  matchedHosts: string[];
  matchedSources: { url: string; extractSample: string }[];
  bestSimilarity?: number;
};

export type CorpusLookupHit = {
  id: string;
  similarity: number; // 0 = identical, 1 = no match
  citation: Citation;
};
