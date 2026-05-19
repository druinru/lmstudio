import { text, tool, type ToolsProviderController } from "@lmstudio/sdk";
import { z } from "zod";
import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { configSchematics } from "./configSchematics";

const CHAPITRES = ["suites", "derivation", "binomiale", "integrales"] as const;
type Chapitre = (typeof CHAPITRES)[number];

interface GenerationResult {
  markdown: string;
  stderr: string;
  dureeSecondes: number;
  exitCode: number;
}

// Spawn `node scripts/curateur/cli.mjs ...` dans le sandbox et capture
// stdout (markdown) + stderr (logs [curateur] terminé en Xs — Y/Z curés…).
async function genererFiche(opts: {
  sandboxPath: string;
  baseUrl: string;
  chapitre: Chapitre;
  n: number;
  seed: number;
  modele: string;
  concurrency: number;
  timeoutMs: number;
}): Promise<GenerationResult> {
  const cliPath = join(opts.sandboxPath, "scripts/curateur/cli.mjs");
  if (!existsSync(cliPath)) {
    throw new Error(`cli.mjs introuvable : ${cliPath}. Vérifie sandboxPath.`);
  }

  const args = [
    cliPath,
    `--chapitre=${opts.chapitre}`,
    `--seed=${opts.seed}`,
    `--n=${opts.n}`,
    `--model=${opts.modele}`,
    `--concurrency=${opts.concurrency}`,
  ];

  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    // process.execPath = le binaire node qui exécute ce plugin
    // (typiquement ~/.lmstudio/.internal/utils/node). Le PATH hérité de
    // LM Studio ne contient pas forcément node, d'où spawn ENOENT.
    const child = spawn(process.execPath, args, {
      cwd: opts.sandboxPath,
      env: { ...process.env, LMSTUDIO_BASEURL: opts.baseUrl },
    });

    let stdout = "";
    let stderr = "";
    let killed = false;
    const timer = setTimeout(() => {
      killed = true;
      child.kill("SIGTERM");
    }, opts.timeoutMs);

    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      const dt = (Date.now() - t0) / 1000;
      if (killed) {
        reject(new Error(`Timeout après ${opts.timeoutMs}ms. Stderr: ${stderr.slice(-500)}`));
        return;
      }
      if (code !== 0) {
        reject(new Error(`cli.mjs exit ${code}. Stderr: ${stderr.slice(-500)}`));
        return;
      }
      resolve({
        markdown: stdout,
        stderr,
        dureeSecondes: dt,
        exitCode: code ?? 0,
      });
    });
  });
}

// Extrait les stats du log "[curateur] terminé en 13.6s — 6/6 curés, 0 fallback, 7029 tokens."
function parseStats(stderr: string): {
  curated?: number;
  total?: number;
  fallback?: number;
  tokens?: number;
} {
  const m = stderr.match(
    /terminé en [\d.]+s — (\d+)\/(\d+) curés, (\d+) fallback, (\d+) tokens/,
  );
  if (!m) return {};
  return {
    curated: parseInt(m[1], 10),
    total: parseInt(m[2], 10),
    fallback: parseInt(m[3], 10),
    tokens: parseInt(m[4], 10),
  };
}

export async function toolsProvider(ctl: ToolsProviderController) {
  const config = ctl.getPluginConfig(configSchematics);

  function cfg() {
    const sandboxPath = (config.get("sandboxPath") || "").trim();
    if (!sandboxPath || !existsSync(sandboxPath) || !statSync(sandboxPath).isDirectory()) {
      throw new Error(
        `sandboxPath invalide : "${sandboxPath}". Configure-le vers le dossier exos-maths.`,
      );
    }
    const host = (config.get("lmstudioHost") || "192.0.2.1:1234").trim();
    return {
      sandboxPath,
      baseUrl: `http://${host}/v1`,
      modele: (config.get("modele") || "openai/gpt-oss-20b").trim(),
      concurrency: config.get("concurrency") ?? 3,
      timeoutMs: config.get("timeoutMs") ?? 120000,
    };
  }

  const generer = tool({
    name: "generer_fiche_maths",
    description: text`
      Génère une fiche d'exercices de maths bac (terminale) sous forme de
      markdown prêt à afficher, en utilisant un pipeline hybride :
      générateur déterministe paramétrique (justesse mathématique garantie)
      + curateur LLM local (habillage pédagogique, énoncés contextualisés).

      Chapitres disponibles : "suites" (arithmétiques/géométriques, sommes,
      nature), "derivation" (monômes, polynômes, valeur en un point,
      tangente, points critiques), "binomiale" (P(X=k), P(X≥k), E/V,
      seuil), "integrales" (primitives, intégrale définie, condition
      initiale).

      Le résultat est un markdown complet (énoncés + corrigés + valeurs
      exactes). Aucune erreur arithmétique possible : si le LLM curateur
      altère un calcul, un garde-fou détecte et retombe sur un rendu
      déterministe pour l'exo concerné.

      USAGE typique en démo : "fais-moi 6 exos sur la dérivation",
      "donne-moi une fiche d'intégrales niveau terminale".
    `,
    parameters: {
      chapitre: z
        .enum(CHAPITRES)
        .describe(
          "Chapitre. 'suites', 'derivation', 'binomiale' ou 'integrales'.",
        ),
      n: z
        .number()
        .int()
        .min(1)
        .max(20)
        .optional()
        .describe("Nombre d'exercices. Défaut : 6."),
      seed: z
        .number()
        .int()
        .optional()
        .describe(
          "Seed pour la reproductibilité. Par défaut, on tire au sort " +
            "pour que chaque appel produise une fiche différente.",
        ),
    },
    implementation: async ({ chapitre, n, seed }) => {
      const c = cfg();
      const effectiveSeed = seed ?? Math.floor(Math.random() * 1_000_000);
      const effectiveN = n ?? 6;

      const r = await genererFiche({
        sandboxPath: c.sandboxPath,
        baseUrl: c.baseUrl,
        chapitre,
        n: effectiveN,
        seed: effectiveSeed,
        modele: c.modele,
        concurrency: c.concurrency,
        timeoutMs: c.timeoutMs,
      });

      const stats = parseStats(r.stderr);

      return {
        markdown: r.markdown,
        meta: {
          chapitre,
          n: effectiveN,
          seed: effectiveSeed,
          modele: c.modele,
          concurrency: c.concurrency,
          duree_secondes: Number(r.dureeSecondes.toFixed(1)),
          curated: stats.curated,
          total: stats.total,
          fallback: stats.fallback,
          tokens: stats.tokens,
        },
        message:
          stats.fallback && stats.fallback > 0
            ? `Fiche générée en ${r.dureeSecondes.toFixed(1)}s. ${stats.curated}/${stats.total} exos habillés par le LLM, ${stats.fallback} en rendu déterministe (garde-fou actif).`
            : `Fiche générée en ${r.dureeSecondes.toFixed(1)}s. ${stats.curated}/${stats.total} exos habillés, aucun fallback.`,
      };
    },
  });

  return [generer];
}
