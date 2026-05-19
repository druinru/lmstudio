# lmstudio-plugins

Plugins LM Studio développés pour la formation live **« Installez votre IA en local pour le travail ou les révisions »**, donnée le **19 mai 2026** par Scanderia.

La formation est la suite locale de la Masterclass 2 (FL6) : on y montre comment faire tourner une IA sur sa propre machine, sans abonnement et sans envoyer de données vers le cloud. Ces plugins sont l'échafaudage qui rend l'inférence locale immédiatement utile pendant et après la formation, sans passer par la ligne de commande.

Ils sont volontairement open source et lisibles pour que les participants puissent les forker, les modifier et les comprendre en seconde lecture.

## Les plugins et leur rôle dans la formation

| Plugin         | Rôle pédagogique                                                            |
|----------------|-----------------------------------------------------------------------------|
| `revise`       | Démo 1, prép bac/brevet. Public familles et élèves.                         |
| `anonymize`    | Démo 2, anonymisation locale de documents sensibles. Public pros.           |
| `web-search`   | Illustration canonique de ce qu'est un *tool* dans le bloc théorie.         |
| `filesystem`   | Lecture/écriture sandboxée. Compose avec `anonymize` pour traiter un doc.   |
| `wiki`         | Promesse de la formation suivante (FL8, wiki coopératif en entreprise).     |
| `current-time` | Backup pédagogique : exemple minimal de tool quand quelqu'un demande « c'est quoi un tool ? ». |
| `read-pdf`     | Pré-conversion PDF en markdown via modèle vision local.                     |
| `docx`         | Génération de fichiers Word à partir de markdown.                           |

`revise` et `anonymize` sont les deux climax de la formation. `web-search`, `filesystem` et `wiki` répliquent en local les trois piliers d'usage cloud enseignés en FL6 (recherche, lecture documentaire, base de connaissance vivante).

## Architecture commune

Chaque plugin suit le même squelette `@lmstudio/sdk` (`withConfigSchematics` + `withToolsProvider`) :

```
<plugin>/
├── manifest.json          # {type, runner: "node", owner, name, revision}
├── package.json           # name "lms-plugin-<plugin>", scripts: dev/push
├── tsconfig.json          # CommonJS, ES2021, strict
└── src/
    ├── index.ts           # main(ctx) → withConfigSchematics + withToolsProvider
    ├── configSchematics.ts
    ├── toolsProvider.ts   # tool() definitions avec schemas zod
    └── …                  # impl spécifique au plugin
```

Dépendances pinnées identiques pour tous les plugins :

```json
{
  "dependencies": { "@lmstudio/sdk": "^1.5.0", "zod": "3.25.76" },
  "devDependencies": { "@types/node": "^20.14.8" }
}
```

## Installation pour utilisateur final

Aucune compétence ligne de commande requise pour la formation : les plugins sont publiés sur le hub LM Studio sous l'owner `zexigh`, et s'installent via l'UI graphique.

## Développement local

```bash
cd <plugin>/
npm install     # première fois uniquement
lms dev         # esbuild + auto-register dans LM Studio
```

Pour publier sur le hub : `lms push` depuis le dossier du plugin (le `lms dev` doit être arrêté avant).

## Esprit du projet

> « On aurait pu vous balancer un script llama.cpp et trois lignes de curl. Mais 1500 personnes ne peuvent pas acquérir cette compétence en 2h30. Ce n'est pas le but. Les plugins font le travail à votre place pour ce soir. Si demain vous voulez les comprendre, les forker, les modifier, le code est ouvert. C'est votre rampe. »

Scanderia, prépa FL7, 5 mai 2026.

## Licence

[PolyForm Noncommercial License 1.0.0](./LICENSE.md) — usage gratuit
pour l'éducation, la recherche, les particuliers, les organismes
sans but lucratif et autres usages non commerciaux. Pour un usage
commercial, contacter Scanderia.
