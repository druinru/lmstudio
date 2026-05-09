export type Quality = 1 | 3 | 4 | 5;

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

export type HistoryEntry = {
  date: string;
  q: number;
  ef_after: number;
  interval_after: number;
};

export type CardState = {
  n: number;
  ef: number;
  interval: number;
  due: string;
  last_review: string | null;
  reps: number;
  lapses: number;
  history: HistoryEntry[];
  leech?: boolean;
};

export type DeckSettings = {
  ef_initial: number;
  ef_min: number;
  ef_max: number;
  interval_first_success: number;
  interval_second_success: number;
  hard_factor: number;
  lapse_resets_n: boolean;
  lapse_resets_interval_to: number;
};

export type DeckState = {
  schema_version: string;
  algorithm: "sm2";
  deck: {
    id: string;
    title: string;
    created: string;
    last_session: string | null;
    settings: DeckSettings;
  };
  cards: Record<string, CardState>;
};
