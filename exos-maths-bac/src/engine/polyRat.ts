// Polynômes à coefficients rationnels : p[i] = Fraction (coeff de x^i).

import { frac, add, sub, mul, eq, renderFrac, type Fraction } from "./fraction";

export type PolyRat = Fraction[];

function isZero(f: Fraction): boolean {
  return f.num === 0;
}

export function fromInts(ints: readonly number[]): PolyRat {
  return ints.map((n) => frac(n));
}

export function trim(p: PolyRat): PolyRat {
  const out = p.slice();
  while (out.length > 1 && isZero(out[out.length - 1]!)) out.pop();
  return out;
}

export function degree(p: PolyRat): number {
  return trim(p).length - 1;
}

export function equals(a: PolyRat, b: PolyRat): boolean {
  const ta = trim(a);
  const tb = trim(b);
  if (ta.length !== tb.length) return false;
  return ta.every((v, i) => eq(v, tb[i]!));
}

export function derive(p: PolyRat): PolyRat {
  if (p.length <= 1) return [frac(0)];
  const out: PolyRat = new Array(p.length - 1);
  for (let i = 1; i < p.length; i++) {
    out[i - 1] = mul(p[i]!, frac(i));
  }
  return trim(out);
}

export function primitive(p: PolyRat, C: Fraction = frac(0)): PolyRat {
  const out: PolyRat = [C];
  for (let i = 0; i < p.length; i++) {
    out[i + 1] = mul(p[i]!, frac(1, i + 1));
  }
  return trim(out);
}

export function evalAt(p: PolyRat, x: Fraction): Fraction {
  let v = frac(0);
  for (let i = p.length - 1; i >= 0; i--) {
    v = add(mul(v, x), p[i]!);
  }
  return v;
}

export function definiteIntegral(p: PolyRat, a: number, b: number): Fraction {
  const F = primitive(p);
  return sub(evalAt(F, frac(b)), evalAt(F, frac(a)));
}

function renderMonomeSigned(c: Fraction, i: number, varName: string, firstTerm: boolean): string {
  if (isZero(c)) return "";
  const negative = c.num < 0;
  const absFrac = frac(Math.abs(c.num), c.den);
  const sign = negative ? (firstTerm ? "-" : " - ") : firstTerm ? "" : " + ";

  let coefStr: string;
  if (absFrac.den === 1) {
    if (absFrac.num === 1 && i !== 0) coefStr = "";
    else coefStr = String(absFrac.num);
  } else {
    coefStr = `\\dfrac{${absFrac.num}}{${absFrac.den}}`;
  }

  let varPart: string;
  if (i === 0) varPart = "";
  else if (i === 1) varPart = varName;
  else varPart = `${varName}^{${i}}`;

  return sign + coefStr + varPart;
}

export function render(p: PolyRat, varName = "x"): string {
  const t = trim(p);
  if (t.length === 1 && isZero(t[0]!)) return "0";
  let out = "";
  let first = true;
  for (let i = t.length - 1; i >= 0; i--) {
    const c = t[i]!;
    if (isZero(c)) continue;
    out += renderMonomeSigned(c, i, varName, first);
    first = false;
  }
  return out;
}

export { renderFrac };
