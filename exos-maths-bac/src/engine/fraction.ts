// Fractions rationnelles exactes : { num, den } avec den > 0.

export interface Fraction {
  num: number;
  den: number;
}

function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1;
}

export function frac(num: number, den = 1): Fraction {
  if (den === 0) throw new Error("fraction: dénominateur nul");
  if (den < 0) {
    num = -num;
    den = -den;
  }
  const g = gcd(num, den);
  return { num: num / g, den: den / g };
}

export function add(a: Fraction, b: Fraction): Fraction {
  return frac(a.num * b.den + b.num * a.den, a.den * b.den);
}

export function sub(a: Fraction, b: Fraction): Fraction {
  return frac(a.num * b.den - b.num * a.den, a.den * b.den);
}

export function mul(a: Fraction, b: Fraction): Fraction {
  return frac(a.num * b.num, a.den * b.den);
}

export function pow(a: Fraction, n: number): Fraction {
  if (n < 0 || !Number.isInteger(n)) throw new Error("pow: n entier ≥ 0 requis");
  if (n === 0) return frac(1);
  let r = frac(1);
  for (let i = 0; i < n; i++) r = mul(r, a);
  return r;
}

export function eq(a: Fraction, b: Fraction): boolean {
  return a.num * b.den === b.num * a.den;
}

export function cmp(a: Fraction, b: Fraction): -1 | 0 | 1 {
  const diff = a.num * b.den - b.num * a.den;
  return diff < 0 ? -1 : diff > 0 ? 1 : 0;
}

export function toDecimal(a: Fraction, digits = 4): string {
  return (a.num / a.den).toFixed(digits);
}

export function renderFrac(a: Fraction): string {
  if (a.den === 1) return String(a.num);
  return `\\dfrac{${a.num}}{${a.den}}`;
}
