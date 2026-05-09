import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { CardState, DeckState } from "./types";
import { DEFAULT_SETTINGS, newCardState } from "./srs";

export async function readState(
  statePath: string,
  deckId: string,
  deckTitle: string,
  today: string,
): Promise<DeckState> {
  let text: string;
  try {
    text = await fs.readFile(statePath, "utf-8");
  } catch (e: unknown) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") {
      return {
        schema_version: "1.0",
        algorithm: "sm2",
        deck: {
          id: deckId,
          title: deckTitle,
          created: today,
          last_session: null,
          settings: { ...DEFAULT_SETTINGS },
        },
        cards: {},
      };
    }
    throw e;
  }
  const parsed = JSON.parse(text) as DeckState;
  if (parsed.algorithm !== "sm2") {
    throw new Error(
      `Unsupported algorithm "${parsed.algorithm}" in ${statePath}. Plugin v1 supports sm2 only.`,
    );
  }
  return parsed;
}

export async function writeState(statePath: string, state: DeckState): Promise<void> {
  await fs.mkdir(path.dirname(statePath), { recursive: true });
  await fs.writeFile(statePath, JSON.stringify(state, null, 2) + "\n", "utf-8");
}

export function ensureCardEntry(
  state: DeckState,
  cardId: string,
  today: string,
): CardState {
  let entry = state.cards[cardId];
  if (!entry) {
    entry = newCardState(today, state.deck.settings);
    state.cards[cardId] = entry;
  }
  return entry;
}
