import * as fs from "node:fs/promises";
import * as fsSync from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Card, DeckState, ParsedDeck, Quality } from "./types";
import { readCardsFile } from "./cardsFile";
import { readState, writeState, ensureCardEntry } from "./stateFile";
import { isDue, review, todayISO } from "./srs";

export type DeckPaths = {
  root: string;
  cardsPath: string;
  // Deported state location — kept separate from the deck source so that
  // bundled sample decks (read-only) don't pollute the install with state,
  // and so that cloud-sync of cards.md isn't dirtied with SRS scribbles.
  statePath: string;
  sessionPath: string;
  // Backward-compat: legacy location where state used to live next to
  // cards.md. Read fallback only — new writes always go to statePath.
  legacyStatePath: string;
  legacySessionPath: string;
};

// Walk up from __dirname to find the plugin's bundled `sample-decks/`
// directory. Works regardless of OS or install layout.
function findBundledSampleDecksDir(): string | null {
  let dir = __dirname;
  for (let i = 0; i < 10; i++) {
    const candidate = path.join(dir, "sample-decks");
    if (fsSync.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}

// State / session live under ~/.lmstudio/revise-state/<eleve>/<deck>/.
// Cross-platform via os.homedir() which gives `C:\Users\<user>` on Windows.
function deportedStateRoot(eleve: string, deck: string): string {
  return path.join(os.homedir(), ".lmstudio", "revise-state", eleve, deck);
}

// Returns the names of all decks available — user's, bundled samples, both.
// User decks take precedence on name collision (their cards.md beats the
// bundled version when the user has customised).
export async function listAvailableDeckNames(
  revisePath: string,
  eleve: string,
): Promise<string[]> {
  const names = new Set<string>();
  const userDecksDir = path.join(revisePath, eleve, "decks");
  try {
    const entries = await fs.readdir(userDecksDir, { withFileTypes: true });
    for (const e of entries) if (e.isDirectory()) names.add(e.name);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const bundled = findBundledSampleDecksDir();
  if (bundled) {
    try {
      const entries = fsSync.readdirSync(bundled, { withFileTypes: true });
      for (const e of entries) {
        if (e.isDirectory()) {
          // Only add if the bundled deck has cards.md (skip empty folders).
          if (fsSync.existsSync(path.join(bundled, e.name, "cards.md"))) {
            names.add(e.name);
          }
        }
      }
    } catch { /* bundled missing or unreadable: fine, just user decks */ }
  }
  return [...names].sort();
}

export type DeckSummary = {
  name: string;
  title: string;
  total_cards: number;
  cards_in_srs: number;
  due_today: number;
};

export type SessionFile = {
  started: string;
  deck: string;
  queue: string[];
  graded_count: number;
  total: number;
  tally: { again: number; hard: number; good: number; easy: number };
};

export function deckPaths(revisePath: string, eleve: string, deck: string): DeckPaths {
  const userRoot = path.join(revisePath, eleve, "decks", deck);
  const userCardsPath = path.join(userRoot, "cards.md");

  // Cards: user's deck wins; fall back to bundled sample-decks if user
  // doesn't have cards.md at that path.
  let cardsPath = userCardsPath;
  if (!fsSync.existsSync(userCardsPath)) {
    const bundled = findBundledSampleDecksDir();
    if (bundled) {
      const bundledCards = path.join(bundled, deck, "cards.md");
      if (fsSync.existsSync(bundledCards)) cardsPath = bundledCards;
    }
  }

  const stateRoot = deportedStateRoot(eleve, deck);
  return {
    root: userRoot,
    cardsPath,
    statePath: path.join(stateRoot, "state.json"),
    sessionPath: path.join(stateRoot, "session.json"),
    legacyStatePath: path.join(userRoot, "state.json"),
    legacySessionPath: path.join(userRoot, "session.json"),
  };
}

export async function resolveDeckName(
  revisePath: string,
  eleve: string,
  requested: string,
): Promise<{ resolved: string | null; available: string[] }> {
  const available = await listAvailableDeckNames(revisePath, eleve);

  // Fast path: exact match.
  if (available.includes(requested)) return { resolved: requested, available };

  // Normalise both sides aggressively: lowercase, strip diacritics, collapse
  // any run of whitespace / underscore / hyphen into a single hyphen, trim.
  // This makes "Capitales Européennes", "capitales_europeennes",
  // "capitales-europeennes", "capitales  européennes" all match the canonical
  // folder name.
  const normalize = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[\s_-]+/g, "-")
      .replace(/^-+|-+$/g, "");

  const target = normalize(requested);
  for (const d of available) {
    if (normalize(d) === target) return { resolved: d, available };
  }

  return { resolved: null, available };
}

export type FindCandidatesResult = {
  available: string[];
  exact: string | null;
  candidates: string[];
};

export async function findDeckCandidates(
  revisePath: string,
  eleve: string,
  query: string,
): Promise<FindCandidatesResult> {
  const r = await resolveDeckName(revisePath, eleve, query);
  if (r.resolved) {
    return { available: r.available, exact: r.resolved, candidates: [] };
  }

  const tokenize = (s: string): string[] =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(/[\s_\-,;.]+/)
      .filter((t) => t.length >= 2);

  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) {
    return { available: r.available, exact: null, candidates: [] };
  }

  // Score each deck by the number of overlapping tokens (substring match in
  // either direction, so "pythagore" matches a deck token "pythagore" and
  // also "geom-pythagore-thm").
  const scored: { name: string; score: number }[] = [];
  for (const d of r.available) {
    const deckTokens = tokenize(d);
    let score = 0;
    for (const qt of queryTokens) {
      for (const dt of deckTokens) {
        if (dt === qt || dt.includes(qt) || qt.includes(dt)) {
          score += 1;
          break;
        }
      }
    }
    if (score > 0) scored.push({ name: d, score });
  }
  scored.sort((a, b) => b.score - a.score);

  return {
    available: r.available,
    exact: null,
    candidates: scored.map((s) => s.name),
  };
}

export function eligibleCards(parsed: ParsedDeck): Card[] {
  // A card enters SRS unless validated is explicitly false.
  return parsed.cards.filter((c) => c.meta.validated !== false);
}

export function dueCardIds(cards: Card[], state: DeckState, today: string): string[] {
  const dueList: { id: string; due: string }[] = [];
  for (const c of cards) {
    const s = state.cards[c.meta.id];
    const due = s?.due ?? today;
    if (isDue(due, today)) {
      dueList.push({ id: c.meta.id, due });
    }
  }
  dueList.sort((a, b) => a.due.localeCompare(b.due));
  return dueList.map((d) => d.id);
}

export function findCard(parsed: ParsedDeck, cardId: string): Card | undefined {
  return parsed.cards.find((c) => c.meta.id === cardId);
}

export async function listDecks(
  revisePath: string,
  eleve: string,
): Promise<{ decks: DeckSummary[]; warnings: string[] }> {
  const warnings: string[] = [];
  const names = await listAvailableDeckNames(revisePath, eleve);
  if (names.length === 0) {
    const decksDir = path.join(revisePath, eleve, "decks");
    warnings.push(`No decks found at ${decksDir} or in the bundled sample-decks/.`);
    return { decks: [], warnings };
  }
  const today = todayISO();
  const decks: DeckSummary[] = [];
  for (const name of names) {
    const paths = deckPaths(revisePath, eleve, name);
    try {
      const parsed = await readCardsFile(paths.cardsPath);
      const state = await readState(
        paths.statePath,
        name,
        parsed.meta.deck_title ?? name,
        today,
        paths.legacyStatePath,
      );
      const eligible = eligibleCards(parsed);
      const ids = dueCardIds(eligible, state, today);
      decks.push({
        name,
        title: parsed.meta.deck_title ?? name,
        total_cards: eligible.length,
        cards_in_srs: Object.keys(state.cards).length,
        due_today: ids.length,
      });
      for (const w of parsed.warnings) {
        warnings.push(`[${name}] ${w}`);
      }
    } catch (err) {
      warnings.push(
        `[${name}] could not load: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  decks.sort((a, b) => a.name.localeCompare(b.name));
  return { decks, warnings };
}

export async function readSession(
  sessionPath: string,
  legacyPath?: string,
): Promise<SessionFile | null> {
  try {
    const text = await fs.readFile(sessionPath, "utf-8");
    return JSON.parse(text) as SessionFile;
  } catch (e: unknown) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    // Backwards-compat fallback (see readState comment).
    if (legacyPath) {
      try {
        const text = await fs.readFile(legacyPath, "utf-8");
        return JSON.parse(text) as SessionFile;
      } catch (e2: unknown) {
        if ((e2 as NodeJS.ErrnoException).code !== "ENOENT") throw e2;
      }
    }
    return null;
  }
}

export async function writeSession(sessionPath: string, session: SessionFile): Promise<void> {
  await fs.mkdir(path.dirname(sessionPath), { recursive: true });
  await fs.writeFile(sessionPath, JSON.stringify(session, null, 2) + "\n", "utf-8");
}

export async function clearSession(sessionPath: string): Promise<void> {
  try {
    await fs.unlink(sessionPath);
  } catch (e: unknown) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
}

export async function startSession(
  revisePath: string,
  eleve: string,
  deck: string,
  cap: number,
): Promise<{
  deck_title: string;
  total_due: number;
  capped_to: number;
  position: number;
  current: { card_id: string; recto: string; verso: string; tags: string[] } | null;
  warnings: string[];
}> {
  const paths = deckPaths(revisePath, eleve, deck);
  const parsed = await readCardsFile(paths.cardsPath);
  const today = todayISO();
  const state = await readState(
    paths.statePath,
    deck,
    parsed.meta.deck_title ?? deck,
    today,
  paths.legacyStatePath,
  );
  const eligible = eligibleCards(parsed);
  const allDue = dueCardIds(eligible, state, today);
  const queue = allDue.slice(0, cap);

  if (queue.length === 0) {
    await clearSession(paths.sessionPath);
    return {
      deck_title: parsed.meta.deck_title ?? deck,
      total_due: 0,
      capped_to: 0,
      position: 0,
      current: null,
      warnings: parsed.warnings,
    };
  }

  const session: SessionFile = {
    started: new Date().toISOString(),
    deck,
    queue,
    graded_count: 0,
    total: queue.length,
    tally: { again: 0, hard: 0, good: 0, easy: 0 },
  };
  await writeSession(paths.sessionPath, session);

  const first = findCard(parsed, queue[0])!;
  return {
    deck_title: parsed.meta.deck_title ?? deck,
    total_due: allDue.length,
    capped_to: queue.length,
    position: 1,
    current: {
      card_id: first.meta.id,
      recto: first.recto,
      verso: first.verso,
      tags: first.meta.tags ?? [],
    },
    warnings: parsed.warnings,
  };
}

export type GradeResult =
  | {
      kind: "next";
      position: number;
      total: number;
      next: { card_id: string; recto: string; verso: string; tags: string[] };
      graded: { card_id: string; quality: Quality; new_interval: number; due: string };
    }
  | {
      kind: "complete";
      total: number;
      tally: SessionFile["tally"];
      graded: { card_id: string; quality: Quality; new_interval: number; due: string };
    };

export async function gradeCurrent(
  revisePath: string,
  eleve: string,
  deck: string,
  cardId: string,
  quality: Quality,
): Promise<GradeResult> {
  const paths = deckPaths(revisePath, eleve, deck);
  const parsed = await readCardsFile(paths.cardsPath);
  const today = todayISO();
  const state = await readState(
    paths.statePath,
    deck,
    parsed.meta.deck_title ?? deck,
    today,
  paths.legacyStatePath,
  );

  const card = findCard(parsed, cardId);
  if (!card) {
    throw new Error(
      `Card "${cardId}" not found in deck "${deck}". Pass the exact card_id returned by the previous tool call.`,
    );
  }

  const before = ensureCardEntry(state, cardId, today);
  const after = review(before, quality, today, state.deck.settings);
  state.cards[cardId] = after;
  state.deck.last_session = today;
  await writeState(paths.statePath, state);

  const session = await readSession(paths.sessionPath, paths.legacySessionPath);
  if (session) {
    // Drop the graded card from the queue (whether or not it was at the front).
    session.queue = session.queue.filter((id) => id !== cardId);
    session.graded_count += 1;
    if (quality === 1) session.tally.again += 1;
    else if (quality === 3) session.tally.hard += 1;
    else if (quality === 4) session.tally.good += 1;
    else if (quality === 5) session.tally.easy += 1;

    if (session.queue.length === 0) {
      await clearSession(paths.sessionPath);
      return {
        kind: "complete",
        total: session.total,
        tally: session.tally,
        graded: {
          card_id: cardId,
          quality,
          new_interval: after.interval,
          due: after.due,
        },
      };
    }

    await writeSession(paths.sessionPath, session);
    const next = findCard(parsed, session.queue[0])!;
    return {
      kind: "next",
      position: session.graded_count + 1,
      total: session.total,
      next: {
        card_id: next.meta.id,
        recto: next.recto,
        verso: next.verso,
        tags: next.meta.tags ?? [],
      },
      graded: {
        card_id: cardId,
        quality,
        new_interval: after.interval,
        due: after.due,
      },
    };
  }

  // Graded outside a session — still valid, just no queue context.
  return {
    kind: "complete",
    total: 1,
    tally: {
      again: quality === 1 ? 1 : 0,
      hard: quality === 3 ? 1 : 0,
      good: quality === 4 ? 1 : 0,
      easy: quality === 5 ? 1 : 0,
    },
    graded: {
      card_id: cardId,
      quality,
      new_interval: after.interval,
      due: after.due,
    },
  };
}

export type DeckProgress = {
  deck: string;
  title: string;
  total_cards: number;
  in_srs: number;
  due_today: number;
  new_unseen: number;
  learning: number;
  mature: number;
  total_reps: number;
  total_lapses: number;
  leeches: number;
};

export async function deckProgress(
  revisePath: string,
  eleve: string,
  deck: string,
): Promise<DeckProgress> {
  const paths = deckPaths(revisePath, eleve, deck);
  const parsed = await readCardsFile(paths.cardsPath);
  const today = todayISO();
  const state = await readState(
    paths.statePath,
    deck,
    parsed.meta.deck_title ?? deck,
    today,
  paths.legacyStatePath,
  );
  const eligible = eligibleCards(parsed);
  let due = 0;
  let unseen = 0;
  let learning = 0;
  let mature = 0;
  let reps = 0;
  let lapses = 0;
  let leeches = 0;
  for (const c of eligible) {
    const s = state.cards[c.meta.id];
    if (!s) {
      unseen += 1;
      due += 1;
      continue;
    }
    reps += s.reps;
    lapses += s.lapses;
    if (s.leech) leeches += 1;
    if (isDue(s.due, today)) due += 1;
    if (s.interval >= 21) mature += 1;
    else if (s.n > 0) learning += 1;
  }
  return {
    deck,
    title: parsed.meta.deck_title ?? deck,
    total_cards: eligible.length,
    in_srs: Object.keys(state.cards).length,
    due_today: due,
    new_unseen: unseen,
    learning,
    mature,
    total_reps: reps,
    total_lapses: lapses,
    leeches,
  };
}
