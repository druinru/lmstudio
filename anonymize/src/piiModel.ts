// ML-based PII detection — optional layer on top of regex+checksum.
//
// Model: onnx-community/multilang-pii-ner-ONNX (xlm-roberta-base fine-tuned on
// AI4Privacy CoNLL — EN/DE/IT/FR native). Loaded lazily via
// @huggingface/transformers (Node runtime, onnxruntime-node under the hood).
//
// Why we don't use the high-level token-classification pipeline:
// transformers.js v3 doesn't expose char-level start/end offsets via the
// pipeline, and its "simple" aggregation re-merges sub-tokens imperfectly
// (e.g. "Garibaldi" → ["Gar", "ibaldi"] as two entries). So we drive the
// tokenizer + model directly and do our own BIO decoding using
// `return_offset_mapping: true` — which gives the authoritative char ranges.

import type { Span, SpanType } from "./detectors";

export type PiiModelOptions = {
  detectNames?: boolean;
  detectAddresses?: boolean;
  detectDates?: boolean;
  detectIdDocs?: boolean;
  threshold?: number;
};

const DEFAULT_THRESHOLD = 0.5;
const MODEL_ID = "onnx-community/multilang-pii-ner-ONNX";

const LABEL_MAP: Record<string, { type: SpanType; option: keyof PiiModelOptions }> = {
  GIVENNAME: { type: "NOM", option: "detectNames" },
  SURNAME: { type: "NOM", option: "detectNames" },
  STREET: { type: "ADDRESS", option: "detectAddresses" },
  CITY: { type: "ADDRESS", option: "detectAddresses" },
  BUILDINGNUM: { type: "ADDRESS", option: "detectAddresses" },
  ZIPCODE: { type: "ADDRESS", option: "detectAddresses" },
  DATE: { type: "DATE", option: "detectDates" },
  TIME: { type: "DATE", option: "detectDates" },
  PASSPORTNUM: { type: "IDDOC", option: "detectIdDocs" },
  DRIVERLICENSENUM: { type: "IDDOC", option: "detectIdDocs" },
  IDCARDNUM: { type: "IDDOC", option: "detectIdDocs" },
};

type LoadedModel = {
  tokenizer: any;
  model: any;
  id2label: Record<string, string>;
};

let loadPromise: Promise<LoadedModel> | null = null;

async function load(): Promise<LoadedModel> {
  if (!loadPromise) {
    loadPromise = (async () => {
      const tx = await import("@huggingface/transformers");
      const tokenizer = await tx.AutoTokenizer.from_pretrained(MODEL_ID);
      const model = await tx.AutoModelForTokenClassification.from_pretrained(MODEL_ID);
      const id2label = model.config.id2label as Record<string, string>;
      return { tokenizer, model, id2label };
    })();
  }
  return loadPromise;
}

export async function detectWithModel(
  text: string,
  options: PiiModelOptions = {},
): Promise<Span[]> {
  const anyEnabled =
    options.detectNames || options.detectAddresses ||
    options.detectDates || options.detectIdDocs;
  if (!anyEnabled) return [];

  const { tokenizer, model, id2label } = await load();
  const threshold = options.threshold ?? DEFAULT_THRESHOLD;

  // transformers.js does not expose `return_offsets_mapping` on its
  // tokenizers, so we recover char offsets ourselves via cumulative decode.
  // For each token boundary i, the length of `decode(ids[0..i])` (with
  // `skip_special_tokens: true`) gives the end offset in the source text.
  // SentencePiece XLM-R decoders reconstruct the source faithfully for
  // typical Latin-script input, so this matches the original `text` offsets.
  const encoded = await tokenizer(text, { return_tensors: "pt" });

  const idsTensor: any = encoded.input_ids;
  const ids: number[] = (idsTensor.tolist
    ? idsTensor.tolist()[0]
    : Array.from(idsTensor.data as ArrayLike<number>)
  ).map((n: bigint | number) => Number(n));

  const offsets: number[][] = [];
  let prevLen = 0;
  for (let i = 0; i < ids.length; i++) {
    const decoded: string = tokenizer.decode(ids.slice(0, i + 1), {
      skip_special_tokens: true,
    });
    const curLen = decoded.length;
    offsets.push([prevLen, curLen]);
    prevLen = curLen;
  }

  const output = await model(encoded);
  const logits = output.logits;
  const dims = logits.dims as number[];
  const T = dims[1];
  const L = dims[2];
  const data = logits.data as Float32Array;

  type Tok = { label: string; score: number; start: number; end: number };
  const tokenLabels: Tok[] = [];
  for (let t = 0; t < T; t++) {
    let max = -Infinity;
    let argmax = 0;
    for (let l = 0; l < L; l++) {
      const v = data[t * L + l];
      if (v > max) { max = v; argmax = l; }
    }
    // Stable softmax for the score of the argmax class.
    let denom = 0;
    for (let l = 0; l < L; l++) denom += Math.exp(data[t * L + l] - max);
    const score = 1 / denom;
    const label = id2label[String(argmax)] ?? "O";
    const [s, e] = offsets[t] ?? [0, 0];
    tokenLabels.push({ label, score, start: s, end: e });
  }

  const spans: Span[] = [];
  let cur: { type: SpanType; start: number; end: number; minScore: number } | null = null;

  const flush = () => {
    if (!cur) return;
    if (cur.minScore >= threshold) {
      spans.push({
        start: cur.start,
        end: cur.end,
        type: cur.type,
        value: text.slice(cur.start, cur.end),
      });
    }
    cur = null;
  };

  for (const tok of tokenLabels) {
    // Special tokens (CLS, SEP, PAD) carry offsets [0, 0] — skip.
    if (tok.start === 0 && tok.end === 0) { flush(); continue; }
    const m = /^([BIE])-(.+)$/.exec(tok.label);
    if (!m) { flush(); continue; }
    const tag = m[1];
    const entityName = m[2];
    const mapped = LABEL_MAP[entityName];
    if (!mapped || !options[mapped.option]) { flush(); continue; }

    if (tag === "B" || !cur || cur.type !== mapped.type) {
      flush();
      cur = {
        type: mapped.type,
        start: tok.start,
        end: tok.end,
        minScore: tok.score,
      };
    } else {
      cur.end = tok.end;
      cur.minScore = Math.min(cur.minScore, tok.score);
    }
  }
  flush();

  // Post-process: trim whitespace at span edges (the cumulative-decode method
  // includes the SentencePiece word-separator space at the left of each new
  // word) and merge contiguous same-type spans that are only separated by
  // whitespace. This makes "Du" + "pont" → "Dupont", and a B-GIVENNAME
  // followed by B-SURNAME of the same person → one NOM span.
  for (const s of spans) {
    while (s.start < s.end && /\s/.test(text[s.start])) s.start++;
    while (s.end > s.start && /\s/.test(text[s.end - 1])) s.end--;
    s.value = text.slice(s.start, s.end);
  }
  const merged: Span[] = [];
  for (const s of spans) {
    if (s.start >= s.end) continue;
    const last = merged[merged.length - 1];
    if (last && last.type === s.type && /^\s*$/.test(text.slice(last.end, s.start))) {
      last.end = s.end;
      last.value = text.slice(last.start, last.end);
    } else {
      merged.push({ ...s });
    }
  }

  return merged;
}

export function _resetPipeline(): void {
  loadPromise = null;
}
