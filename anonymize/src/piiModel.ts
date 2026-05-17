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
  // Called with human-readable status updates during model load and inference
  // (e.g. "Downloading model.onnx 45%", "Model ready", "Running inference").
  // Plumb this to ctx.status() from the LM Studio tool implementation so the
  // chat reflects what is happening.
  onProgress?: (message: string) => void;
};

// transformers.js progress_callback payload shape.
type LoadProgress = {
  status: "initiate" | "download" | "progress" | "done" | "ready";
  name?: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
};

function formatProgress(p: LoadProgress): string | null {
  switch (p.status) {
    case "initiate":
      return p.file ? `Preparing ${p.file}…` : "Preparing model files…";
    case "download":
      return p.file ? `Downloading ${p.file}…` : "Downloading model…";
    case "progress": {
      if (!p.file) return null;
      const pct = typeof p.progress === "number" ? Math.floor(p.progress) : null;
      const mb = typeof p.loaded === "number" ? (p.loaded / 1_048_576).toFixed(1) : null;
      const total = typeof p.total === "number" ? (p.total / 1_048_576).toFixed(1) : null;
      if (pct !== null && mb && total) return `Downloading ${p.file}: ${pct}% (${mb}/${total} MB)`;
      if (pct !== null) return `Downloading ${p.file}: ${pct}%`;
      return `Downloading ${p.file}…`;
    }
    case "done":
      return p.file ? `Loaded ${p.file}` : "Loaded";
    case "ready":
      return "Model ready";
    default:
      return null;
  }
}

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
// Held outside the singleton promise so a second call before load finishes
// can still receive progress updates by registering its own listener.
const progressListeners: Set<(msg: string) => void> = new Set();

function emit(msg: string): void {
  for (const cb of progressListeners) {
    try { cb(msg); } catch { /* swallow — never let a UI callback break load */ }
  }
}

async function load(onProgress?: (message: string) => void): Promise<LoadedModel> {
  if (onProgress) progressListeners.add(onProgress);
  try {
    if (!loadPromise) {
      emit("Loading PII model…");
      loadPromise = (async () => {
        const tx = await import("@huggingface/transformers");
        // Throttle download progress: keep only initiate / done / ready, and
        // emit "progress" events at most once per 10% per file. Otherwise the
        // chat status bar would be hit ~100× per file download.
        const lastPctByFile: Record<string, number> = {};
        const progressCb = (raw: LoadProgress) => {
          if (raw.status === "progress") {
            const file = raw.file ?? "";
            const pct = typeof raw.progress === "number" ? Math.floor(raw.progress / 10) * 10 : 0;
            if (lastPctByFile[file] === pct) return;
            lastPctByFile[file] = pct;
          }
          const msg = formatProgress(raw);
          if (msg) emit(msg);
        };
        const tokenizer = await tx.AutoTokenizer.from_pretrained(MODEL_ID, {
          progress_callback: progressCb,
        } as any);
        const model = await tx.AutoModelForTokenClassification.from_pretrained(MODEL_ID, {
          progress_callback: progressCb,
        } as any);
        const id2label = model.config.id2label as Record<string, string>;
        emit("Model ready");
        return { tokenizer, model, id2label };
      })();
    } else {
      // Already-loaded (cache) or in-flight: surface the right status to
      // the caller so the chat doesn't go silent on the fast path.
      emit("Using cached PII model");
    }
    return await loadPromise;
  } finally {
    if (onProgress) progressListeners.delete(onProgress);
  }
}

export async function detectWithModel(
  text: string,
  options: PiiModelOptions = {},
): Promise<Span[]> {
  const anyEnabled =
    options.detectNames || options.detectAddresses ||
    options.detectDates || options.detectIdDocs;
  if (!anyEnabled) return [];

  const { tokenizer, model, id2label } = await load(options.onProgress);
  const threshold = options.threshold ?? DEFAULT_THRESHOLD;
  options.onProgress?.("Running PII inference…");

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
