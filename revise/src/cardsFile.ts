import * as fs from "node:fs/promises";
import type { Card, CardMeta, DeckMeta, ParsedDeck } from "./types";

const CANONICAL_DECK_KEYS: ReadonlyArray<keyof DeckMeta> = [
  "deck",
  "schema_version",
  "deck_title",
  "created",
  "last_updated",
  "program_ref",
];

const CANONICAL_CARD_KEYS: ReadonlyArray<keyof CardMeta> = [
  "id",
  "tags",
  "source",
  "created",
  "generated_by",
  "validated",
];

const HEADER_BLOCKQUOTE = [
  "> Fichier géré par le plugin `revise`. Modifiez librement le contenu des cartes",
  "> (recto, verso, tags, source). Ne touchez pas aux blocs `<!-- card-meta ... -->`",
  "> ni aux identifiants — ils sont la référence machine pour `state.json`.",
];

type YamlValue = string | number | boolean | null | string[];

function unquote(s: string): string {
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    return s.slice(1, -1);
  }
  return s;
}

function parseYamlScalar(raw: string): YamlValue {
  const v = raw.trim();
  if (v === "" || v === "null" || v === "~") return null;
  if (v === "true") return true;
  if (v === "false") return false;
  if (/^-?\d+$/.test(v)) return parseInt(v, 10);
  if (/^-?\d+\.\d+$/.test(v)) return parseFloat(v);
  if (v.startsWith("[") && v.endsWith("]")) {
    const inner = v.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(",").map((s) => unquote(s.trim()));
  }
  return unquote(v);
}

function parseSimpleYaml(text: string): Record<string, YamlValue> {
  const out: Record<string, YamlValue> = {};
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const m = line.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1];
    const rawValue = m[2];
    if (rawValue.trim() === "|") {
      // Multiline block scalar; consume indented lines following.
      const buf: string[] = [];
      let j = i + 1;
      while (j < lines.length && (lines[j].startsWith("  ") || lines[j].trim() === "")) {
        buf.push(lines[j].replace(/^ {0,2}/, ""));
        j++;
      }
      out[key] = buf.join("\n").replace(/\s+$/, "");
      i = j - 1;
    } else {
      out[key] = parseYamlScalar(rawValue);
    }
  }
  return out;
}

function formatYamlScalar(v: YamlValue): string {
  if (v === null) return "";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return String(v);
  if (Array.isArray(v)) {
    return "[" + v.map((s) => formatYamlScalar(s)).join(", ") + "]";
  }
  // String. Quote if it contains characters that would break YAML scanning.
  if (/^[\s]|[\s]$|[:,\[\]{}#&*!|>'"%@`]/.test(v)) {
    return JSON.stringify(v);
  }
  return v;
}

export function parseCardsFile(text: string): ParsedDeck {
  const warnings: string[] = [];
  const lines = text.split("\n");

  if (lines[0]?.trim() !== "---") {
    throw new Error("cards.md must start with --- (deck frontmatter).");
  }
  let endFront = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === "---") {
      endFront = i;
      break;
    }
  }
  if (endFront === -1) {
    throw new Error("Unterminated deck frontmatter — no closing --- line.");
  }

  const frontmatterText = lines.slice(1, endFront).join("\n");
  const deckRaw = parseSimpleYaml(frontmatterText);
  if (typeof deckRaw.deck !== "string") {
    throw new Error("Deck frontmatter is missing the required `deck` field.");
  }
  if (typeof deckRaw.schema_version !== "number") {
    throw new Error("Deck frontmatter is missing the required `schema_version` field.");
  }
  const meta = deckRaw as unknown as DeckMeta;

  // Split body on lines that are exactly --- (card separators).
  const bodyLines = lines.slice(endFront + 1);
  const segments: string[][] = [[]];
  for (const line of bodyLines) {
    if (line.trim() === "---") {
      segments.push([]);
    } else {
      segments[segments.length - 1].push(line);
    }
  }

  const cards: Card[] = [];
  const seenIds = new Set<string>();

  for (const segLines of segments) {
    const segText = segLines.join("\n");
    if (!segText.trim()) continue;
    const metaMatch = segText.match(/<!--\s*card-meta\s*\n([\s\S]*?)\n\s*-->/);
    if (!metaMatch) {
      if (/##\s*Recto/i.test(segText)) {
        warnings.push(
          "Found a `## Recto` section without a preceding `<!-- card-meta -->` block. Card skipped.",
        );
      }
      continue;
    }
    const cardMetaRaw = parseSimpleYaml(metaMatch[1]);
    if (typeof cardMetaRaw.id !== "string") {
      warnings.push("Card without an `id` field skipped.");
      continue;
    }
    if (seenIds.has(cardMetaRaw.id)) {
      warnings.push(
        `Duplicate card id "${cardMetaRaw.id}" — second occurrence skipped.`,
      );
      continue;
    }
    seenIds.add(cardMetaRaw.id);

    const after = segText.slice((metaMatch.index ?? 0) + metaMatch[0].length);
    const rectoMatch = after.match(/##\s*Recto\s*\n([\s\S]*?)(?=\n##\s*Verso|$)/i);
    const versoMatch = after.match(/##\s*Verso\s*\n([\s\S]*)$/i);
    if (!rectoMatch || !versoMatch) {
      warnings.push(
        `Card ${cardMetaRaw.id} is missing a Recto or Verso section. Skipped.`,
      );
      continue;
    }
    cards.push({
      meta: cardMetaRaw as unknown as CardMeta,
      recto: rectoMatch[1].trim(),
      verso: versoMatch[1].trim(),
    });
  }

  return { meta, cards, warnings };
}

export function serializeCardsFile(meta: DeckMeta, cards: Card[]): string {
  const out: string[] = [];
  out.push("---");
  for (const key of CANONICAL_DECK_KEYS) {
    const v = (meta as Record<string, unknown>)[key];
    if (v == null) continue;
    out.push(`${key}: ${formatYamlScalar(v as YamlValue)}`);
  }
  if (meta.description) {
    out.push("description: |");
    for (const ln of meta.description.split("\n")) out.push(`  ${ln}`);
  }
  out.push("---");
  out.push("");
  if (meta.deck_title) {
    out.push(`# ${meta.deck_title}`);
    out.push("");
  }
  for (const ln of HEADER_BLOCKQUOTE) out.push(ln);
  out.push("");

  for (const card of cards) {
    out.push("<!-- card-meta");
    for (const key of CANONICAL_CARD_KEYS) {
      const v = (card.meta as Record<string, unknown>)[key];
      if (v == null) continue;
      out.push(`${key}: ${formatYamlScalar(v as YamlValue)}`);
    }
    out.push("-->");
    out.push("## Recto");
    out.push("");
    out.push(card.recto);
    out.push("");
    out.push("## Verso");
    out.push("");
    out.push(card.verso);
    out.push("");
    out.push("---");
    out.push("");
  }

  return out.join("\n");
}

export async function readCardsFile(path: string): Promise<ParsedDeck> {
  const text = await fs.readFile(path, "utf-8");
  return parseCardsFile(text);
}

export async function writeCardsFile(
  path: string,
  meta: DeckMeta,
  cards: Card[],
): Promise<void> {
  const text = serializeCardsFile(meta, cards);
  await fs.writeFile(path, text, "utf-8");
}
