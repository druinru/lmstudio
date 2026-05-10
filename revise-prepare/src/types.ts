// Subset of the revise plugin's types — duplicated for plugin isolation.
// Must stay schema-compatible with revise/src/types.ts.

export type CardMeta = {
  id: string;
  tags?: string[];
  source?: string;
  created?: string;
  generated_by?: "llm" | "parent" | "imported";
  validated?: boolean;
};

export type Card = {
  meta: CardMeta;
  recto: string;
  verso: string;
};

export type DeckMeta = {
  deck: string;
  deck_title?: string;
  schema_version: number;
  created?: string;
  last_updated?: string;
  program_ref?: string;
  description?: string;
};

export type ParsedDeck = {
  meta: DeckMeta;
  cards: Card[];
  warnings: string[];
};
