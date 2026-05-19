import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { CardState, DeckState } from "./types";
import { DEFAULT_SETTINGS, newCardState } from "./srs";

export async function readState(
  statePath: string,
  deckId: string,
  deckTitle: string,
  today: string,
  legacyPath?: string,
): Promise<DeckState> {
  let text: string;
  let sourcePath = statePath;
  try {
    text = await fs.readFile(statePath, "utf-8");
  } catch (e: unknown) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") {
      // Backwards-compat: state moved from <deck>/state.json (alongside
      // cards.md) to ~/.lmstudio/revise-state/. If the new path has no
      // state yet, fall back to reading the legacy path.
      if (legacyPath) {
        try {
          text = await fs.readFile(legacyPath, "utf-8");
          sourcePath = legacyPath;
        } catch (e2: unknown) {
          if ((e2 as NodeJS.ErrnoException).code !== "ENOENT") throw e2;
          return freshDeckState(deckId, deckTitle, today);
        }
      } else {
        return freshDeckState(deckId, deckTitle, today);
      }
    } else {
      throw e;
    }
  }
  const parsed = JSON.parse(text!) as DeckState;
  if (parsed.algorithm !== "sm2") {
    throw new Error(
      `Unsupported algorithm "${parsed.algorithm}" in ${sourcePath}. Plugin v1 supports sm2 only.`,
    );
  }
  return parsed;
}

function freshDeckState(deckId: string, deckTitle: string, today: string): DeckState {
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
