// Vérificateur de non-régression LaTeX.

import type { Exo } from "../types";

const MATH_INLINE = /\$([^$]+)\$/g;

export type Issue =
  | { level: "error"; kind: "missing_reponse"; expected: string; curated: string[] }
  | { level: "warn"; kind: "dropped_expression"; expression: string }
  | { level: "error"; kind: "stripped_backslash"; expression: string; suspicious: string }
  | { level: "error"; kind: "missing_check"; check: string };

export function extractMath(text: string): string[] {
  const matches: string[] = [];
  for (const m of text.matchAll(MATH_INLINE)) {
    if (m[1]) matches.push(m[1]);
  }
  return matches;
}

function normalize(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

export interface VerifyResult {
  ok: boolean;
  issues: Issue[];
}

export function verifyExoIntegrity(exo: Exo, curatedMd: string): VerifyResult {
  const issues: Issue[] = [];
  const curatedExpressions = extractMath(curatedMd).map(normalize);

  const expectedReponse = normalize(exo.corrige.reponse_latex);
  if (!curatedExpressions.includes(expectedReponse)) {
    issues.push({
      level: "error",
      kind: "missing_reponse",
      expected: exo.corrige.reponse_latex,
      curated: curatedExpressions,
    });
  }

  const sourceText = JSON.stringify(exo);
  const sourceExpressions = new Set(extractMath(sourceText).map(normalize));
  const curatedSet = new Set(curatedExpressions);
  for (const expr of sourceExpressions) {
    if (!curatedSet.has(expr)) {
      issues.push({ level: "warn", kind: "dropped_expression", expression: expr });
    }
  }

  const SUSPICIOUS = /\b(sim|geq|leq|frac|dfrac|binom|sum|sqrt|mathcal|times)\b/;
  for (const expr of curatedExpressions) {
    const m = expr.match(SUSPICIOUS);
    if (m && m[1] && !expr.includes("\\" + m[1])) {
      issues.push({
        level: "error",
        kind: "stripped_backslash",
        expression: expr,
        suspicious: m[1],
      });
    }
  }

  const checks = exo.corrige.checks ?? [];
  for (const check of checks) {
    if (!isCheckPresent(check, curatedMd, curatedExpressions)) {
      issues.push({ level: "error", kind: "missing_check", check });
    }
  }

  return { ok: issues.filter((i) => i.level === "error").length === 0, issues };
}

function isCheckPresent(check: string, fullText: string, expressions: string[]): boolean {
  const target = normalize(check);
  if (expressions.includes(target)) return true;
  if (expressions.some((e) => e.includes(target))) return true;
  const textNoSpaces = fullText.replace(/\s+/g, " ");
  if (textNoSpaces.includes(target)) return true;
  return false;
}
