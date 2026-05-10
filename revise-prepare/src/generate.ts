// LLM-as-author pipeline. Takes a Source (wiki/url/text content) and a
// requested count, returns an array of proposed cards. The plugin then
// writes them to cards.md with validated:false; the parent reviews them
// in the browser UI.

import type { LLMDynamicHandle } from "@lmstudio/sdk";
import type { Source } from "./search";

export type ProposedCard = {
  recto: string;
  verso: string;
  source: string;
};

const SYSTEM_PROMPT = [
  "Tu es un auteur de flashcards pour un élève (collège/lycée/licence selon le sujet).",
  "On te donne une source documentaire (extrait de Wikipédia, page web, ou texte collé) et un nombre de cartes à produire.",
  "",
  "Règles strictes :",
  "  1. Ne produis QUE des cartes dont la réponse est explicitement présente dans la source.",
  "     N'invente jamais de fait, de date ou de nom qui ne figure pas dans la source.",
  "  2. Chaque carte est une question (recto) avec une réponse courte et factuelle (verso).",
  "     Pas de question vague (« parlez-moi de… »), pas de réponse en paragraphe.",
  "     Cible : 5-25 mots pour le recto, 1 phrase courte pour le verso.",
  "  3. Varie les types : définition, date, lieu, cause, conséquence, exemple, formule.",
  "  4. Pour chaque carte, donne un champ `source` court qui pointe vers la sous-partie",
  "     ou la phrase de la source d'où vient l'info. Format conseillé : « <titre source>",
  "     — <section ou indice court> » (ex. « Wikipédia Henri IV — section Politique »).",
  "  5. Markdown léger autorisé dans recto/verso : LaTeX inline avec $...$, listes courtes, gras.",
  "  6. Pas d'emoji, pas de décoration.",
  "",
  "Output : EXACTEMENT un tableau JSON sur plusieurs lignes (jolie indentation OK), rien d'autre.",
  "Pas de préambule, pas de phrase d'intro, pas de bloc ```json — juste le tableau.",
  "",
  "Schéma de chaque élément :",
  "  { \"recto\": \"<question>\", \"verso\": \"<réponse>\", \"source\": \"<pointeur court>\" }",
].join("\n");

function buildUserPrompt(source: Source, topic: string, count: number): string {
  return [
    `Sujet demandé par le parent : ${topic}`,
    `Nombre de cartes attendu : ${count}`,
    `Source principale : ${source.title}`,
    `Citation complète (à NE PAS recopier dans les champs "source" des cartes — ces champs sont des pointeurs courts) : ${source.citation}`,
    "",
    "Contenu de la source :",
    "----- DÉBUT SOURCE -----",
    source.content,
    "----- FIN SOURCE -----",
    "",
    `Produis maintenant le tableau JSON de ${count} cartes.`,
  ].join("\n");
}

// Walk a string starting at `start` (a `{` or `[`) and return the index
// just past its matching closing brace, or -1 if the input is truncated.
function scanBalanced(s: string, start: number, open: string, close: string): number {
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (escape) escape = false;
      else if (c === "\\") escape = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; continue; }
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

// Extract every balanced {...} object from inside an array `[...`. Stops
// at the first object that doesn't close (truncation), returning what
// could be parsed so far. This makes the parser tolerant of model output
// that exceeds maxTokens mid-array.
function extractObjectsFromArray(s: string): string[] | null {
  // Locate the first '[' outside of strings.
  let arrStart = -1;
  let inString = false;
  let escape = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (escape) escape = false;
      else if (c === "\\") escape = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; continue; }
    if (c === "[") { arrStart = i; break; }
  }
  if (arrStart === -1) return null;
  const objects: string[] = [];
  let i = arrStart + 1;
  while (i < s.length) {
    // Skip whitespace and commas.
    while (i < s.length && /[\s,]/.test(s[i])) i++;
    if (i >= s.length) break;
    if (s[i] === "]") break; // end of array
    if (s[i] !== "{") {
      // Garbage between objects — bail with whatever we have.
      break;
    }
    const end = scanBalanced(s, i, "{", "}");
    if (end === -1) break; // truncated mid-object
    objects.push(s.slice(i, end));
    i = end;
  }
  return objects;
}

// Some chat templates leak the model's reasoning channel into the content
// stream (e.g. Gemma's `<|channel>thought\n...<|end|>`, gpt-oss's
// `<|channel|>analysis<|message|>...<|end|>`). Strip these before parsing
// so they don't eat the balanced-bracket scanner's attention or cause
// false positives.
function stripThinkingBlocks(s: string): string {
  let out = s;
  // gpt-oss / harmony-style channels
  out = out.replace(/<\|channel\|>[a-zA-Z]+<\|message\|>[\s\S]*?<\|end\|>/g, "");
  // Gemma-style truncated channels (single-pipe, no <|message|>)
  out = out.replace(/<\|channel>[a-zA-Z]+\n[\s\S]*?(?=<\|end\|>|<\|start\|>|\n\[|\n```|$)/g, "");
  // Generic <think>...</think> blocks
  out = out.replace(/<think>[\s\S]*?<\/think>/g, "");
  return out;
}

export function parseProposedCards(raw: string): ProposedCard[] | null {
  const cleaned = stripThinkingBlocks(raw);
  const objectStrings = extractObjectsFromArray(cleaned);
  if (!objectStrings || objectStrings.length === 0) return null;
  const out: ProposedCard[] = [];
  for (const obj of objectStrings) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(obj);
    } catch {
      continue; // skip individual malformed entry
    }
    if (!parsed || typeof parsed !== "object") continue;
    const o = parsed as Record<string, unknown>;
    const recto = typeof o.recto === "string" ? o.recto.trim() : "";
    const verso = typeof o.verso === "string" ? o.verso.trim() : "";
    const source = typeof o.source === "string" ? o.source.trim() : "";
    if (recto.length === 0 || verso.length === 0) continue;
    out.push({ recto, verso, source });
  }
  return out.length > 0 ? out : null;
}

export type GenerateResult = {
  cards: ProposedCard[];
  raw_response: string;
};

export async function generateCards(
  model: LLMDynamicHandle,
  source: Source,
  topic: string,
  count: number,
  signal?: AbortSignal,
): Promise<GenerateResult> {
  const resp = await model.respond(
    [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(source, topic, count) },
    ],
    {
      temperature: 0.4,
      // Rough budget: each card ~80 tokens of JSON × 30 cards = ~2400, but
      // small/reasoning models (Gemma, DeepSeek-R1, etc.) emit several
      // thousand tokens of analysis BEFORE the JSON starts. We need to
      // accommodate both, so the budget is generous.
      maxTokens: 8000,
      signal,
    },
  );
  const raw = resp.content ?? "";
  const cards = parseProposedCards(raw) ?? [];
  return { cards, raw_response: raw };
}
