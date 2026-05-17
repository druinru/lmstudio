# Detectors

Per-type detection algorithms. All live in `src/detectors.ts`; each runs
regex → optional checksum, and emits `Span { start, end, type, value }`.

## EMAIL

```
/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g
```

Deliberately permissive ("RFC-ish"). No validation step. Coreference is
case-insensitive in `anonymizer.normalizeValue` (`"Alice@Ex.COM"` and
`"alice@ex.com"` share `[EMAIL_1]`).

**Known limits.** Does not handle IDN (Cyrillic / Han local parts),
trailing-dot edge cases, or quoted local parts. In practice this catches
> 99 % of mail addresses appearing in French prose
([EVALUATION.md](EVALUATION.md): F1 99.49 %).

## TEL (French phone numbers)

```
/(?<!\d)(?:
   (?:\+33|0033)[ .-]?[1-9](?:[ .-]?\d{2}){4}
 | 0[1-9](?:[ .-]?\d{2}){4}
)(?!\d)/g
```

Two alternatives:

- International form: `+33` or `0033` prefix, then a 9-digit national
  number starting with a non-zero leading digit (mobile or landline).
- Domestic form: `0[1-9]` prefix followed by 4 groups of 2 digits.

Both accept optional ` `, `.`, or `-` between groups. The
`(?<!\d)…(?!\d)` boundaries are critical: without them, the domestic
alternative `0[1-9]\d{8}` matched 10-digit subsequences inside any
longer digit run (NIR, IDCARD, account number). Removing those
boundaries used to cost ~5 000 false positives on AI4Privacy FR; the
regression test `phone regex does not match inside a longer digit run`
locks the fix in place.

**International numbers (opt-in).** When the config field
`Detect international phone numbers` is on, a second pattern runs:

```
/(?<![\d.\-])\+[1-9]\d{0,2}[ .-]?\d(?:[ .-]?\d){6,13}(?![.\-]?\d)/g
```

This matches any `+CC…` form (country code 1–3 digits, then 7–14 more
digits with optional space/dot/dash separators), so DE `+49 30 12345678`,
UK `+44 20 7946 0958`, US `+1 555 123 4567` etc. are caught. On
AI4Privacy FR this lifts TEL recall from 9.5 % to ~51 % (F1 16.7 %
→ 65.7 %) at no measurable precision cost.

The international and French regex can both match the same `+33…` number;
[DESIGN.md dedup priority](DESIGN.md#dedup-priority) collapses them to a
single span.

**Other out-of-scope:** premium numbers (`08…`), short numbers (`3…`).

**Coreference:** `normalizeValue` strips separators and rewrites the
prefix to `0`, so `"06 12 34 56 78"` and `"+33 6 12 34 56 78"` collapse
to `0612345678` and share `[TEL_1]`.

## CB (credit / debit card numbers, Luhn-validated)

Regex:

```
/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g
```

Then `luhn(digits)` on the cleaned (separator-stripped) match. The Luhn
check is the standard right-to-left double-then-modular-sum, accepting
13–19 digit cards (Visa, Mastercard, Amex, Diners, Discover, UnionPay,
JCB all fit).

**Precision floor.** ~10 % of arbitrary 16-digit strings pass Luhn by
chance. With no other signal, an account number or invoice reference of
that length will be redacted as a card. On AI4Privacy FR this caps our
precision around 6 % (the dataset is full of templated 16-digit
identifiers). On real text, the precision is much higher because real
text doesn't sprinkle Luhn-valid junk into prose. See [ROADMAP.md] for
the planned BIN-prefix tightening.

## NIR (numéro de sécurité sociale, mod-97 + Corsica)

Regex (case-insensitive on letters):

```
/\b([12][ ]?\d{2}[ ]?\d{2}[ ]?(?:\d{2}|2[AB])[ ]?\d{3}[ ]?\d{3})[ ]?(\d{2})\b/gi
```

Structure of the 15-character NIR:

| Field   | Width | Notes |
|---------|-------|-------|
| Sex     | 1     | `1` or `2` |
| Year    | 2     | last two digits of birth year |
| Month   | 2     | `01`–`12` (special codes accepted, not validated) |
| Dept    | 2     | digits **or** `2A` / `2B` for Corsica |
| Commune | 3     | INSEE commune code |
| Ordre   | 3     | sequence within month |
| Key     | 2     | checksum (validated below) |

Checksum (`nirChecksum`):

```js
normalized = body.replace(/2A/i, "19").replace(/2B/i, "18")
expected   = 97 - (parseInt(normalized) % 97)
```

The Corsica substitution rule (2A→19, 2B→18) is the convention
documented by INSEE and used by both reference validators we cross-
checked against (SGMAP's `nir_validate` and Aymeric Bouzy's
`french-ssn` — see [LICENSING.md](LICENSING.md)). The two repos use an
equivalent formulation (replace letter with `0`, then subtract 1 000 000
or 2 000 000 as a penalty); we verified algebraic equivalence on shared
fixtures.

**Coreference:** `normalizeValue` strips whitespace and uppercases, so
`"2 89 04 2a 342 163 90"` and `"2890428342 163 90"` share `[NIR_1]`.

## IBAN (mod-97)

Regex (case-insensitive):

```
/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/gi
```

Then `ibanCheck` performs the standard mod-97 validation: move the first
four characters to the end, replace letters with `A=10, B=11, …, Z=35`,
and verify the remainder modulo 97 is 1.

Length is constrained to 15–34 characters (the IBAN spec range).

**Coreference:** `normalizeValue` strips whitespace and uppercases, so
`"FR1420041010050500013M02606"`, `"fr14 2004 1010 0505 0001 3M02 606"`
and any other formatting variant share `[IBAN_1]`.

## What is *not* a detector

Names (`NOM`) and arbitrary strings (`CUSTOM`) are not detected — they
are matched literally against the text using `findLiteral`, with Unicode
word-boundary lookarounds:

```
new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "gu")
```

This is what makes `"Jean"` not match inside `"Jeanne"` or
`"majeurement"`. The match is case-sensitive — see [ROADMAP.md].
