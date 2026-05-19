#!/usr/bin/env node
// Test unitaire du module formulas.ts
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";

if (!existsSync("./dist")) {
  await new Promise((res, rej) => {
    const p = spawn("npx", ["tsc"], { stdio: "inherit" });
    p.on("close", (c) => c === 0 ? res() : rej(new Error("tsc failed")));
  });
}

const { normalizeFormula, normalizeFormulaPattern, extractFormulas, verifyFormulaConcordance } = await import("../dist/formulas.js");

let pass = 0, fail = 0;
function ok(name) { console.log(`  \x1b[32m✓\x1b[0m ${name}`); pass++; }
function fk(name, msg) { console.log(`  \x1b[31m✗\x1b[0m ${name}\n     ${msg}`); fail++; }
function section(n) { console.log(`\n\x1b[36m── ${n} ─────────\x1b[0m`); }

// ─── Normalisation ─────────────────────────────────────────────────
section("1. Normalisation de formules équivalentes");

// Multiplication implicite ≡ explicite : tous → forme sans *
const cases = [
  ["E=mc²",          "E=mc^2"],
  ["E = m·c²",       "E=mc^2"],
  ["E = m \\cdot c^2", "E=mc^2"],
  ["E=m \\times c^2", "E=mc^2"],
  ["a²+b²=c²",       "a^2+b^2=c^2"],
  ["a^2 + b^2 = c^2", "a^2+b^2=c^2"],
  ["\\frac{1}{2}mv²", "(1)/(2)mv^2"],
  ["F = m \\cdot a", "F=ma"],
  ["π r²",          "pir^2"],
  ["2\\pi r",       "2pir"],
];
for (const [input, expected] of cases) {
  const got = normalizeFormula(input);
  if (got === expected) ok(`« ${input} » → « ${got} »`);
  else fk(`« ${input} »`, `expected « ${expected} », got « ${got} »`);
}

// ─── Extraction ────────────────────────────────────────────────────
section("2. Extraction depuis du texte mixte");

const sample = `
Le théorème de Pythagore s'écrit \\[ a^2 + b^2 = c^2 \\].
L'énergie de masse selon Einstein : $E = mc^2$.
La force de Newton : F = ma.
Le périmètre du cercle : $2\\pi r$.
`;
const formulas = extractFormulas(sample);
console.log(`     ${formulas.length} formules extraites`);
for (const f of formulas) console.log(`       • « ${f.raw} » (${f.source}) → ${f.normalized}`);
if (formulas.length >= 3) ok(`≥ 3 formules extraites`);
else fk(`extractions`, `got ${formulas.length}`);

const hasPyth = formulas.some((f) => f.normalized === "a^2+b^2=c^2");
if (hasPyth) ok("Pythagore détecté");
else fk("Pythagore", "non trouvé");

const hasEinst = formulas.some((f) => f.normalized === "E=mc^2");
if (hasEinst) ok("E=mc² détecté");
else fk("Einstein", "non trouvé");

// ─── Concordance multi-source ──────────────────────────────────────
section("3. Concordance multi-source");

// Cas positif : 2 hosts distincts, formule équivalente
const verif1 = verifyFormulaConcordance({
  formula: "E=mc^2",
  sources: [
    { url: "https://fr.wikipedia.org/wiki/E%3Dmc2",
      text: "La célèbre équivalence d'Einstein : $E = mc^2$ relie masse et énergie." },
    { url: "https://culture-math.ens.fr/equation",
      text: "Einstein a montré que E = m·c² (équation 1905)." },
  ],
  minSources: 2,
});
if (verif1.ok && verif1.matchedHosts.length === 2) ok("E=mc² attesté par Wikipedia + culture-math (2 hosts)");
else fk("E=mc²", JSON.stringify(verif1));

// Cas négatif : même host
const verif2 = verifyFormulaConcordance({
  formula: "E=mc^2",
  sources: [
    { url: "https://wikipedia.org/A", text: "$E = mc^2$" },
    { url: "https://wikipedia.org/B", text: "$E = m \\cdot c^2$" },
  ],
  minSources: 2,
});
if (!verif2.ok && verif2.reason?.includes("host")) ok("Refus quand même hostname (anti-trichage)");
else fk("same-host refusal", JSON.stringify(verif2));

// Cas négatif : formule absente
const verif3 = verifyFormulaConcordance({
  formula: "F=ma",
  sources: [
    { url: "https://a.example.com", text: "Pythagore : a^2 + b^2 = c^2." },
    { url: "https://b.example.com", text: "Einstein : E = mc^2." },
  ],
  minSources: 2,
});
if (!verif3.ok) ok("Refus quand formule absente (anti-hallucination)");
else fk("absence refusal", JSON.stringify(verif3));

// Cas positif via PATTERN (variables abstraites) : Pythagore avec
// notations différentes (a,b,c vs AB,BC,CA vs x,y,z)
const verifP = verifyFormulaConcordance({
  formula: "a^2 + b^2 = c^2",
  sources: [
    { url: "https://fr.wikipedia.org/wiki/Pythagore",
      text: "Dans le triangle ABC rectangle en A : $AB^2 + AC^2 = BC^2$." },
    { url: "https://culture-math.ens.fr/pythagore",
      text: "Pour un triangle rectangle, on a $x^2 + y^2 = z^2$ où z est l'hypoténuse." },
  ],
  minSources: 2,
});
if (verifP.ok && verifP.matchedHosts.length === 2) ok(`Pythagore reconnu par PATTERN (a²+b²=c² ≡ AB²+AC²=BC² ≡ x²+y²=z²)`);
else fk("pattern Pythagore", JSON.stringify(verifP));

section("4. Pattern de variables (abstraction)");
const patternCases = [
  ["a^2+b^2=c^2",      "V1^2+V2^2=V3^2"],
  ["AB^2+CA^2=BC^2",   "V1^2+V2^2=V3^2"],
  ["x^2+y^2=z^2",      "V1^2+V2^2=V3^2"],
  ["E=mc^2",           "V1=V2V3^2"],
  ["F=ma",             "V1=V2V3"],
  ["sin(x)^2+cos(x)^2=1",  "sin(V1)^2+cos(V1)^2=1"], // sin/cos préservés, x abstrait
];
for (const [input, expected] of patternCases) {
  const normalized = normalizeFormula(input);
  const got = normalizeFormulaPattern(normalized);
  if (got === expected) ok(`« ${input} » → pattern « ${got} »`);
  else fk(`pattern de « ${input} »`, `expected « ${expected} », got « ${got} »`);
}

section("5. Concordance fuzzy classique");
// Cas positif via fuzzy : différences mineures de notation
const verif4 = verifyFormulaConcordance({
  formula: "\\frac{1}{2} m v^2",
  sources: [
    { url: "https://wikipedia.fr/cinetique", text: "Énergie cinétique : $E_c = \\frac{1}{2} m v^2$" },
    { url: "https://culture-math.ens.fr/cinetique", text: "L'énergie cinétique est $\\frac{1}{2}mv^2$ pour un solide en translation." },
  ],
  minSources: 2,
});
if (verif4.ok) ok(`½mv² attesté (fuzzy tolère espacement)`);
else fk("½mv² fuzzy", JSON.stringify(verif4));

console.log(`\n\x1b[36m═══ ${pass} pass / ${fail} fail ═══\x1b[0m`);
process.exit(fail > 0 ? 1 : 0);
