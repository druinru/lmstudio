import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { existsSync } from "node:fs";
import type { FetchedSource } from "./types";

function maybeMAIfetchBin(): string | null {
  const candidates = [
    `${homedir()}/.cargo/bin/mAIfetch`,
    "/usr/local/bin/mAIfetch",
    "/opt/homebrew/bin/mAIfetch",
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  return null;
}

function runCmd(cmd: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    const t = setTimeout(() => { p.kill("SIGKILL"); rej(new Error(`timeout after ${timeoutMs}ms`)); }, timeoutMs);
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("close", (code) => {
      clearTimeout(t);
      if (code === 0) res(stdout);
      else rej(new Error(`${cmd} exit ${code}: ${stderr.slice(0, 400)}`));
    });
    p.on("error", (e) => { clearTimeout(t); rej(e); });
  });
}

function parseFrontmatter(md: string): { meta: Record<string, string>; body: string } {
  const m = md.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) return { meta: {}, body: md };
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([a-z_]+):\s*(.*)$/i);
    if (kv) meta[kv[1].toLowerCase()] = kv[2].replace(/^['"]|['"]$/g, "");
  }
  return { meta, body: m[2] };
}

function stripHtml(html: string): string {
  // Naive HTML→text fallback used only when fetchBackend = http
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function fetchSource(opts: {
  url: string;
  backend: "mAIfetch" | "http";
  maxBytes: number;
  timeoutMs: number;
}): Promise<FetchedSource> {
  const now = new Date().toISOString();

  if (opts.backend === "mAIfetch") {
    const bin = maybeMAIfetchBin();
    if (bin) {
      const out = await runCmd(bin, [opts.url], opts.timeoutMs * 1000);
      const { meta, body } = parseFrontmatter(out);
      const truncated = body.length > opts.maxBytes;
      return {
        url: opts.url,
        title: meta.title ?? null,
        text: truncated ? body.slice(0, opts.maxBytes) : body,
        fetchedAt: meta.fetched_at ?? now,
        bytes: body.length,
        truncated,
      };
    }
  }

  // HTTP fallback
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeoutMs * 1000);
  try {
    const res = await fetch(opts.url, {
      signal: ctrl.signal,
      headers: { "user-agent": "Mozilla/5.0 (citation-verifier)", accept: "text/html,application/xhtml+xml" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ct = res.headers.get("content-type") ?? "";
    const raw = await res.text();
    const text = ct.includes("html") ? stripHtml(raw) : raw;
    const titleMatch = ct.includes("html") ? raw.match(/<title>([^<]+)<\/title>/i) : null;
    const truncated = text.length > opts.maxBytes;
    return {
      url: opts.url,
      title: titleMatch?.[1]?.trim() ?? null,
      text: truncated ? text.slice(0, opts.maxBytes) : text,
      fetchedAt: now,
      bytes: text.length,
      truncated,
    };
  } finally {
    clearTimeout(t);
  }
}
