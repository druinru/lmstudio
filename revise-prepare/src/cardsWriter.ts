// Write/append cards.md. Generated cards always land with validated:false
// so they don't enter the SRS until the parent has reviewed them via the
// browser UI. The actual flip to validated:true happens in
// validateServer.ts after the parent clicks Accept.

import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as crypto from "node:crypto";
import type { Card, DeckMeta, ParsedDeck } from "./types";
import { parseCardsFile, serializeCardsFile } from "./cardsFile";
import type { ProposedCard } from "./generate";
import type { Source } from "./search";

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

// 6-hex IDs match the convention used by the revise plugin and its
// sample decks. Random over crypto.randomBytes; collisions checked
// against existing IDs in the deck.
function genId(existing: Set<string>): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    const id = crypto.randomBytes(3).toString("hex"); // 6 hex chars
    if (!existing.has(id)) return id;
  }
  throw new Error("Couldn't generate a unique 6-hex card id after 100 tries — deck must be huge.");
}

function slugify(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export async function deckExists(revisePath: string, eleve: string, deck: string): Promise<boolean> {
  const cardsPath = path.join(revisePath, eleve, "decks", deck, "cards.md");
  try {
    await fs.stat(cardsPath);
    return true;
  } catch {
    return false;
  }
}

export function makeDeckSlug(topic: string): string {
  const slug = slugify(topic);
  if (slug.length === 0) {
    throw new Error(`Impossible de construire un nom de deck à partir de « ${topic} ».`);
  }
  return slug;
}

export type WriteResult = {
  deck: string;
  cards_path: string;
  added_ids: string[];
};

export async function createDeckWithProposedCards(
  revisePath: string,
  eleve: string,
  deckSlug: string,
  deckTitle: string,
  proposed: ProposedCard[],
  source: Source,
): Promise<WriteResult> {
  const deckDir = path.join(revisePath, eleve, "decks", deckSlug);
  const cardsPath = path.join(deckDir, "cards.md");
  await fs.mkdir(deckDir, { recursive: true });
  // Refuse to overwrite an existing deck — append path goes through
  // appendProposedCardsToDeck instead.
  try {
    await fs.stat(cardsPath);
    throw new Error(`Deck « ${deckSlug} » existe déjà — utilise revise_prepare_add_cards pour ajouter des cartes.`);
  } catch (e) {
    if (e instanceof Error && e.message.includes("existe déjà")) throw e;
    // ENOENT — good, proceed.
  }

  const today = todayISO();
  const meta: DeckMeta = {
    deck: deckSlug,
    deck_title: deckTitle,
    schema_version: 1,
    created: today,
    last_updated: today,
    description: `Deck généré par revise-prepare. Source : ${source.citation}`,
  };

  const cards: Card[] = [];
  const ids = new Set<string>();
  const addedIds: string[] = [];
  for (const p of proposed) {
    const id = genId(ids);
    ids.add(id);
    addedIds.push(id);
    cards.push({
      meta: {
        id,
        source: p.source || source.title,
        created: today,
        generated_by: "llm",
        validated: false,
      },
      recto: p.recto,
      verso: p.verso,
    });
  }

  await fs.writeFile(cardsPath, serializeCardsFile(meta, cards), "utf-8");
  return { deck: deckSlug, cards_path: cardsPath, added_ids: addedIds };
}

export async function appendProposedCardsToDeck(
  revisePath: string,
  eleve: string,
  deckSlug: string,
  proposed: ProposedCard[],
  source: Source,
): Promise<WriteResult> {
  const cardsPath = path.join(revisePath, eleve, "decks", deckSlug, "cards.md");
  const text = await fs.readFile(cardsPath, "utf-8");
  const parsed: ParsedDeck = parseCardsFile(text);
  const today = todayISO();

  const ids = new Set(parsed.cards.map((c) => c.meta.id));
  const addedIds: string[] = [];
  for (const p of proposed) {
    const id = genId(ids);
    ids.add(id);
    addedIds.push(id);
    parsed.cards.push({
      meta: {
        id,
        source: p.source || source.title,
        created: today,
        generated_by: "llm",
        validated: false,
      },
      recto: p.recto,
      verso: p.verso,
    });
  }
  parsed.meta.last_updated = today;

  await fs.writeFile(cardsPath, serializeCardsFile(parsed.meta, parsed.cards), "utf-8");
  return { deck: deckSlug, cards_path: cardsPath, added_ids: addedIds };
}

// Apply the parent's decisions from the validation UI: accepted cards
// flip to validated:true, rejected cards are removed from the file.
// Cards not in either list are left untouched (e.g. older validated
// cards from previous generations).
export type ApplyDecisionsResult = {
  accepted: number;
  rejected: number;
  edited: number;
};

export async function applyValidationDecisions(
  revisePath: string,
  eleve: string,
  deckSlug: string,
  decisions: Map<string, { decision: "accept" | "reject"; recto?: string; verso?: string }>,
): Promise<ApplyDecisionsResult> {
  const cardsPath = path.join(revisePath, eleve, "decks", deckSlug, "cards.md");
  const text = await fs.readFile(cardsPath, "utf-8");
  const parsed = parseCardsFile(text);
  const today = todayISO();

  let accepted = 0;
  let rejected = 0;
  let edited = 0;
  const kept: Card[] = [];
  for (const c of parsed.cards) {
    const d = decisions.get(c.meta.id);
    if (!d) {
      kept.push(c);
      continue;
    }
    if (d.decision === "reject") {
      rejected += 1;
      continue; // drop card
    }
    // accept
    let nextRecto = c.recto;
    let nextVerso = c.verso;
    if (typeof d.recto === "string" && d.recto !== c.recto) {
      nextRecto = d.recto;
      edited += 1;
    }
    if (typeof d.verso === "string" && d.verso !== c.verso) {
      nextVerso = d.verso;
      edited += 1;
    }
    accepted += 1;
    kept.push({
      meta: { ...c.meta, validated: true },
      recto: nextRecto,
      verso: nextVerso,
    });
  }
  parsed.meta.last_updated = today;
  await fs.writeFile(cardsPath, serializeCardsFile(parsed.meta, kept), "utf-8");
  return { accepted, rejected, edited };
}

// Read all currently un-validated cards in a deck (for the validation UI).
export async function readPendingCards(
  revisePath: string,
  eleve: string,
  deckSlug: string,
): Promise<{ deck_title: string; cards: Card[] }> {
  const cardsPath = path.join(revisePath, eleve, "decks", deckSlug, "cards.md");
  const text = await fs.readFile(cardsPath, "utf-8");
  const parsed = parseCardsFile(text);
  const pending = parsed.cards.filter((c) => c.meta.validated === false);
  return { deck_title: parsed.meta.deck_title ?? deckSlug, cards: pending };
}
