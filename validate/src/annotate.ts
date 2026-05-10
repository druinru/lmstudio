// Step 1 of validation: ask the LLM to break the input text into discrete
// factual claims, each tagged with a type and a self-assessed confidence
// level. The factCheck step then verifies the medium/low ones against
// the web. The LLM is instructed to err on the side of caution — a
// citation marked "high" but actually wrong defeats the whole pipeline.

import type { LLMDynamicHandle } from "@lmstudio/sdk";

export type ClaimType =
  | "citation_verbatim"     // A quote attributed to someone (« X dit "Y" »)
  | "attribution_doctrinale" // A doctrine attributed to a thinker / school
  | "fait_historique"       // A date, an event, a name
  | "definition_concept"    // A definition or technical meaning of a term
  | "autre";                // Something factual but doesn't fit above

export type Confidence = "high" | "medium" | "low";

export type Claim = {
  text: string;             // Verbatim from the input text where possible
  type: ClaimType;
  confidence: Confidence;
  reason: string;           // Why the LLM picked this confidence
  search_query: string;     // What query to run to verify this claim
};

const SYSTEM_PROMPT = [
  "Tu es un assistant de vérification factuelle. On te donne un texte produit par un autre LLM (souvent une synthèse, dissertation, ou explication).",
  "",
  "Ton travail : repérer chaque assertion factuelle vérifiable dans ce texte, et la classer.",
  "",
  "Une « assertion factuelle » est une affirmation qui peut être vraie ou fausse selon des sources externes. Exemples :",
  "  - Une citation verbatim attribuée à quelqu'un (« Aristote a dit \"...\" »).",
  "  - Une attribution doctrinale (« Pour Schopenhauer, le vouloir-vivre est… »).",
  "  - Une date, un événement, une personne, un lieu (« Né en 1788 »).",
  "  - Une définition technique d'un concept (« L'eudémonisme désigne… »).",
  "",
  "Ce qui n'est PAS une assertion factuelle (à ignorer) :",
  "  - Les opinions, jugements de valeur (« C'est un sujet ambitieux »).",
  "  - Les conseils méthodologiques (« Tu pourrais structurer en trois parties »).",
  "  - Les généralités non-vérifiables (« la vie est complexe »).",
  "  - La structure du texte lui-même (titres, plan).",
  "",
  "Pour chaque assertion, donne ces 5 champs :",
  "  - text : l'assertion EXACTE telle qu'elle apparaît dans le texte (verbatim).",
  "  - type : citation_verbatim | attribution_doctrinale | fait_historique | definition_concept | autre",
  "  - confidence : high | medium | low",
  "    * high   = banal, indiscutable, pas la peine de chercher (« Aristote était grec »).",
  "    * medium = plausible mais à confirmer (attribution doctrinale standard).",
  "    * low    = facilement faux, à vérifier IMPÉRATIVEMENT (toute citation verbatim,",
  "               toute date précise, toute attribution rare ou douteuse).",
  "    Règle d'or : sois STRICT. Une citation verbatim est TOUJOURS low ou medium.",
  "    Une attribution générique (« Kant parle d'autonomie ») peut être medium.",
  "    Une banalité connue (« Hugo a écrit Les Misérables ») peut être high.",
  "  - reason : une phrase courte expliquant le choix de confidence.",
  "  - search_query : la requête optimale (4-12 mots, en français de préférence)",
  "    qui permettrait à un moteur de recherche de vérifier l'assertion.",
  "    Pour une citation : inclure 4-6 mots du quote + l'auteur supposé.",
  "    Pour une attribution : inclure le concept + l'auteur.",
  "",
  "Output : EXACTEMENT un tableau JSON, rien d'autre. Pas de préambule, pas de bloc ```json.",
  "Pas plus de 30 assertions, mais ne saute pas les citations verbatim.",
].join("\n");

function buildUserPrompt(text: string): string {
  return [
    "Texte à analyser :",
    "----- DÉBUT TEXTE -----",
    text,
    "----- FIN TEXTE -----",
    "",
    "Output JSON :",
  ].join("\n");
}

// Reuse the stripping/scanning logic established in the other plugins.
function stripThinkingBlocks(s: string): string {
  let out = s;
  out = out.replace(/<\|channel\|>[a-zA-Z]+<\|message\|>[\s\S]*?<\|end\|>/g, "");
  out = out.replace(/<\|channel>[a-zA-Z]+\n[\s\S]*?(?=<\|end\|>|<\|start\|>|<channel\|>|\n\[|\n```|$)/g, "");
  out = out.replace(/<think>[\s\S]*?<\/think>/g, "");
  return out;
}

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

function extractObjectsFromArray(s: string): string[] | null {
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
    while (i < s.length && /[\s,]/.test(s[i])) i++;
    if (i >= s.length || s[i] === "]") break;
    if (s[i] !== "{") break;
    const end = scanBalanced(s, i, "{", "}");
    if (end === -1) break;
    objects.push(s.slice(i, end));
    i = end;
  }
  return objects;
}

const VALID_TYPES: ClaimType[] = ["citation_verbatim", "attribution_doctrinale", "fait_historique", "definition_concept", "autre"];
const VALID_CONFIDENCES: Confidence[] = ["high", "medium", "low"];

export function parseClaims(raw: string): Claim[] | null {
  const cleaned = stripThinkingBlocks(raw);
  const objStrings = extractObjectsFromArray(cleaned);
  if (!objStrings || objStrings.length === 0) return null;
  const out: Claim[] = [];
  for (const s of objStrings) {
    let parsed: unknown;
    try { parsed = JSON.parse(s); } catch { continue; }
    if (!parsed || typeof parsed !== "object") continue;
    const o = parsed as Record<string, unknown>;
    const text = typeof o.text === "string" ? o.text.trim() : "";
    const type = typeof o.type === "string" && (VALID_TYPES as string[]).includes(o.type) ? (o.type as ClaimType) : "autre";
    const confidence = typeof o.confidence === "string" && (VALID_CONFIDENCES as string[]).includes(o.confidence) ? (o.confidence as Confidence) : "medium";
    const reason = typeof o.reason === "string" ? o.reason.trim() : "";
    const search_query = typeof o.search_query === "string" ? o.search_query.trim() : text;
    if (text.length === 0) continue;
    out.push({ text, type, confidence, reason, search_query });
  }
  return out.length > 0 ? out : null;
}

export type AnnotateResult = {
  claims: Claim[];
  raw_response: string;
};

export async function annotateText(
  model: LLMDynamicHandle,
  text: string,
  signal?: AbortSignal,
): Promise<AnnotateResult> {
  const resp = await model.respond(
    [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(text) },
    ],
    { temperature: 0.2, maxTokens: 8192, signal },
  );
  const raw = resp.content ?? "";
  const claims = parseClaims(raw) ?? [];
  return { claims, raw_response: raw };
}
