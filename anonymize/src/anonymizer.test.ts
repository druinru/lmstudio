import { test } from "node:test";
import { strict as assert } from "node:assert";
import { anonymize } from "./anonymizer.ts";

test("anonymize: returns the expected output shape", () => {
  const r = anonymize("Hello alice@example.com", {});
  assert.ok(typeof r.anonymized === "string");
  assert.ok(typeof r.mapping === "object");
  assert.ok(typeof r.counts === "object");
  assert.equal(r.counts.EMAIL, 1);
  assert.equal(r.anonymized, "Hello [EMAIL_1]");
  assert.equal(r.mapping["[EMAIL_1]"], "alice@example.com");
});

test("anonymize: stable pseudonyms within a call", () => {
  const r = anonymize("Mail alice@example.com puis re-mail alice@example.com.", {});
  assert.equal(r.counts.EMAIL, 1);
  assert.equal(
    r.anonymized,
    "Mail [EMAIL_1] puis re-mail [EMAIL_1].",
  );
});

test("anonymize: coreference across phone formats", () => {
  // +33 and 0 prefix should share a pseudonym after normalization.
  const text = "Appelle au 06 12 34 56 78 ou au +33 6 12 34 56 78.";
  const r = anonymize(text, {});
  assert.equal(r.counts.TEL, 1, "both phone forms collapse to one pseudo");
  // Mapping keeps the first textual occurrence.
  assert.equal(r.mapping["[TEL_1]"], "06 12 34 56 78");
  assert.equal(r.anonymized, "Appelle au [TEL_1] ou au [TEL_1].");
});

test("anonymize: coreference across IBAN case and spacing", () => {
  const iban1 = "FR1420041010050500013M02606";
  const iban2 = "fr14 2004 1010 0505 0001 3m02 606";
  const text = `Vire sur ${iban1} ou sur ${iban2}.`;
  const r = anonymize(text, {});
  assert.equal(r.counts.IBAN, 1);
  assert.equal(r.mapping["[IBAN_1]"], iban1);
});

test("anonymize: email coreference is case-insensitive", () => {
  const r = anonymize("Mail Alice@Example.COM puis alice@example.com.", {});
  assert.equal(r.counts.EMAIL, 1);
});

test("anonymize: names with word boundary", () => {
  // "Jean" must NOT match inside "Jeanne" or "majeurement".
  const text = "Jean a parlé à Jeanne, c'est majeur. Puis Jean repart.";
  const r = anonymize(text, { names: ["Jean"] });
  assert.equal(r.counts.NOM, 1);
  assert.match(r.anonymized, /Jeanne/);
  assert.match(r.anonymized, /majeur/);
  const occurrences = r.anonymized.split("[NOM_1]").length - 1;
  assert.equal(occurrences, 2, "should redact both standalone 'Jean'");
});

test("anonymize: longer name wins over shorter overlap", () => {
  const text = "Jean a appelé Jean Dupont au sujet de Jean.";
  const r = anonymize(text, { names: ["Jean", "Jean Dupont"] });
  // Two distinct pseudos: standalone "Jean" and the compound "Jean Dupont".
  assert.equal(r.counts.NOM, 2);
  // "Jean Dupont" gets its own pseudo (not split into two NOMs).
  const dupontPseudo = Object.entries(r.mapping).find(
    ([, v]) => v === "Jean Dupont",
  )?.[0];
  assert.ok(dupontPseudo, "Jean Dupont mapped");
});

test("anonymize: custom_terms and configCustomTerms both apply", () => {
  const text = "ACME Corp paie sur projet Hydra-7 demain.";
  const r = anonymize(text, {
    customTerms: ["ACME Corp"],
    configCustomTerms: ["Hydra-7"],
  });
  assert.equal(r.counts.CUSTOM, 2);
  assert.match(r.anonymized, /\[CUSTOM_\d\] paie sur projet \[CUSTOM_\d\]/);
});

test("anonymize: detector overrides custom term on identical span", () => {
  // If the user adds a phone number as a custom_term AND it's a valid French
  // phone, the detector should win (more specific type) since dedupe is stable
  // by insertion order and detectors run before custom terms.
  const text = "Tel: 06 12 34 56 78";
  const r = anonymize(text, { customTerms: ["06 12 34 56 78"] });
  assert.equal(r.counts.TEL, 1);
  assert.equal(r.counts.CUSTOM, undefined);
});

test("anonymize: pseudo numbering is in reading order", () => {
  const text = "Bob bob@ex.com Carol carol@ex.com Alice alice@ex.com";
  const r = anonymize(text, { names: ["Alice", "Bob", "Carol"] });
  // EMAIL_1 should be bob@ex.com (first email occurrence), not alice@.
  assert.equal(r.mapping["[EMAIL_1]"], "bob@ex.com");
  assert.equal(r.mapping["[EMAIL_2]"], "carol@ex.com");
  assert.equal(r.mapping["[EMAIL_3]"], "alice@ex.com");
  assert.equal(r.mapping["[NOM_1]"], "Bob");
  assert.equal(r.mapping["[NOM_2]"], "Carol");
  assert.equal(r.mapping["[NOM_3]"], "Alice");
});

test("anonymize: NIR Corsica end-to-end", () => {
  const text = "Sécu: 2 89 04 2A 342 163 90, employeur ACME.";
  const r = anonymize(text, { customTerms: ["ACME"] });
  assert.equal(r.counts.NIR, 1);
  assert.match(r.anonymized, /Sécu: \[NIR_1\], employeur \[CUSTOM_1\]\./);
});

test("anonymize: empty input produces empty mapping", () => {
  const r = anonymize("Texte sans rien de sensible.", { names: ["Inexistant"] });
  assert.equal(r.anonymized, "Texte sans rien de sensible.");
  assert.deepEqual(r.mapping, {});
  assert.deepEqual(r.counts, {});
});

test("anonymize: international flag enables non-FR phones, off by default", () => {
  const text = "FR +33 6 12 34 56 78 ; DE +49 30 12345678 ; US +1 555 123 4567";
  // Default: only the +33 number is redacted.
  const off = anonymize(text, {});
  assert.equal(off.counts.TEL, 1);
  // With the flag: three distinct phones redacted.
  const on = anonymize(text, { international: true });
  assert.equal(on.counts.TEL, 3);
});

test("anonymize: international does not double-count the +33 form", () => {
  // When international is on, +33 numbers are caught by both regexes; dedup
  // must keep one pseudonym only.
  const text = "Number: +33 6 12 34 56 78 only once.";
  const r = anonymize(text, { international: true });
  assert.equal(r.counts.TEL, 1);
});

test("anonymize: handles accented names", () => {
  const text = "Hélène et François vont à Paris.";
  const r = anonymize(text, { names: ["Hélène", "François"] });
  assert.equal(r.counts.NOM, 2);
  assert.match(r.anonymized, /\[NOM_1\] et \[NOM_2\] vont à Paris\./);
});
