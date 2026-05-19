// Polynômes représentés en tableau de coefficients : p[i] = coefficient de x^i.
// Ex : [3, 0, -2, 1]  →  3 - 2x² + x³
// Coefficients entiers stricts (pas de fractions, pas de flottants).

export type Poly = number[];

export function trim(p: Poly): Poly {
  const out = p.slice();
  while (out.length > 1 && out[out.length - 1] === 0) out.pop();
  return out;
}

export function degree(p: Poly): number {
  return trim(p).length - 1;
}

export function evalPoly(p: Poly, x: number): number {
  let v = 0;
  for (let i = p.length - 1; i >= 0; i--) v = v * x + (p[i] ?? 0);
  return v;
}

export function derive(p: Poly): Poly {
  if (p.length <= 1) return [0];
  const out = new Array<number>(p.length - 1);
  for (let i = 1; i < p.length; i++) out[i - 1] = i * (p[i] ?? 0);
  return trim(out);
}

export function equals(a: Poly, b: Poly): boolean {
  const ta = trim(a);
  const tb = trim(b);
  if (ta.length !== tb.length) return false;
  return ta.every((v, i) => v === tb[i]);
}

function renderMonomeAvecSigne(c: number, i: number, varName: string, firstTerm: boolean): string {
  if (c === 0) return "";
  const abs = Math.abs(c);
  const sign = c > 0 ? (firstTerm ? "" : " + ") : firstTerm ? "-" : " - ";
  let body: string;
  if (i === 0) {
    body = String(abs);
  } else if (i === 1) {
    body = abs === 1 ? varName : `${abs}${varName}`;
  } else {
    body = abs === 1 ? `${varName}^{${i}}` : `${abs}${varName}^{${i}}`;
  }
  return sign + body;
}

export function linearFactor(root: number, varName = "x"): string {
  if (root === 0) return varName;
  return root > 0 ? `(${varName} - ${root})` : `(${varName} + ${-root})`;
}

export function paren(n: number): string {
  return n < 0 ? `(${n})` : String(n);
}

export function renderMonome(c: number, i: number, varName = "x"): string {
  if (c === 0) return "0";
  if (i === 0) return String(c);
  const absStr = Math.abs(c) === 1 ? "" : String(Math.abs(c));
  const signStr = c < 0 ? "-" : "";
  const varPart = i === 1 ? varName : `${varName}^{${i}}`;
  return `${signStr}${absStr}${varPart}`;
}

export function renderPoly(p: Poly, varName = "x"): string {
  const t = trim(p);
  if (t.length === 1 && t[0] === 0) return "0";
  let out = "";
  let first = true;
  for (let i = t.length - 1; i >= 0; i--) {
    const c = t[i] ?? 0;
    if (c === 0) continue;
    out += renderMonomeAvecSigne(c, i, varName, first);
    first = false;
  }
  return out;
}
