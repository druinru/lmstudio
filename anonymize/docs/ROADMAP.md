# Roadmap

Known limitations and likely future work, ordered by current priority.

## Done in this iteration

- ✅ Dual-locale evaluation (FR + CH). CH serves as a specificity
  control; NIR predictions on CH are at 0.05 ‰ (2/40 223), confirming
  the FR-specific regex doesn't fire spuriously on Swiss AVS numbers.
- ✅ International phone numbers behind the `detectInternationalPhones`
  config flag. Default stays French-only. With the flag on, TEL F1
  jumps from 16.73 % to 65.74 % on AI4Privacy FR.

## Next

### 1. CB precision via BIN-prefix tightening

The 6 % precision floor on AI4Privacy CB is driven by random 13–19
digit identifiers passing Luhn. Real cards have predictable Issuer
Identification Numbers (BIN, the first 6 digits): 4 (Visa), 5 (Master),
34/37 (Amex), 6011/65 (Discover), 35 (JCB), 30/36/38 (Diners), 62
(UnionPay). Restricting to these prefixes should eliminate most false
positives without losing real cards.

Plan: introduce a list of accepted BIN prefixes; restrict `CC_RE`
matches to those starting with one of them. Acknowledge that private-
label / store cards are then missed (a fair trade for >10× precision).

## On the backlog

### 2. Names: case-insensitive matching

Today `findLiteral` is case-sensitive: if the model passes
`"Jean Dupont"` and the text says `"JEAN DUPONT"` (header of a
contract, all-caps email signature), zero match. Fix: case-fold both
sides via `String.localeCompare` or `toLocaleLowerCase("fr")`, and
dedupe normalised values for pseudonym keying. Risk: false matches on
common-word names (`"pierre"` the material vs `Pierre` the person) —
mitigate by requiring length ≥ 2 in the schema, which is already
documented but not enforced.

### 3. Pseudonym collision with literal `[TYPE_N]`

If input text already contains `[NOM_1]` (e.g. re-processing an
already-redacted document), it mixes with our output. Mitigations:

- Detect literal pseudonym patterns in the input and refuse / warn.
- Switch to a less-likely sentinel (`⟦NOM_1⟧`, `__NOM_1__`).

Likely fix: the second, behind a config flag for one release to let
downstream consumers update their parsers.

### 4. Phone-format value normalisation completeness

`normalizeValue` for TEL rewrites `+33`/`0033` to `0`. It does not
handle the (rarer) shortened forms `+33(0)6…` or extended forms
`33-6-12…` without `+`. Worth handling once we tackle (2).

### 5. NIR Corsica position validation

`NIR_RE` accepts `2A`/`2B` at the department slot only — good. But
`nirChecksum` accepts them anywhere via `/2A/i` and `/2B/i` replace.
Tighten to a positional check so a malformed-but-letter-containing NIR
that slipped past the regex (shouldn't happen, but defence in depth)
would still fail. Cosmetic; low priority.

### 6. EMAIL: IDN and quoted local parts

We don't support Internationalised Domain Names or quoted local parts.
A real concern only when actual French text contains addresses like
`"de Lévis"@example.fr` or `naïveté@académie.fr`. Plausible but rare.
Wait for a real user request before touching the regex.

## Not on the roadmap (explicit non-goals)

- **NER for names, addresses, organisations.** That's the model's job
  by design. We will not bundle a model.
- **PHI medical de-identification.** Different threat model, different
  entity types. Out of scope.
- **Stable pseudonyms across calls.** Today a pseudonym is only stable
  *within one call*. Caller can build their own persistent mapping if
  needed.
