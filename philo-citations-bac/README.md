# @zexigh/philo-citations-bac

> Bac philo, no hallucinations. Citation verification for the French baccalauréat philosophy programme.

A LM Studio plugin that extends [`@zexigh/citation-verifier`](../citation-verifier) with **built-in knowledge of the French *baccalauréat* philosophy programme** (arrêté du 19-7-2019, NOR MENE1921238A):

- The **17 canonical notions** (la liberté, la conscience, le devoir, l'État…).
- The **~80 canonical authors** in 3 periods (Antiquité, Moderne, Contemporaine).
- A pre-vetted **domain blacklist** of unreliable citation sites + a list of philo-priority sites (Wikisource, palimpsestes.fr, philolog.fr…).
- A **two-step write-confirm** discipline for adding to the local corpus.

The goal: a lycéen·ne, or a parent helping their teenager, can ask their local LM Studio chat for citations on a bac topic, and the system will **refuse to invent** — even when the LLM "knows" a famous quote.

---

## What this plugin does (and doesn't)

It does NOT call an LLM internally. The 12 tools are deterministic. They are designed to be chained by the **host chat LLM** (yours, on your machine) as it answers questions like:

> *"Donne-moi trois citations vérifiées sur la liberté chez Spinoza, pour mon dissertation."*

The LLM, with this plugin enabled, will :

1. `list_bo_notions` → confirm "liberté" is canonical.
2. `check_bo_author("Spinoza")` → canonical ✓.
3. `lookup_philo_corpus(notion="liberte", auteur="Spinoza")` → returns 3 verified Spinoza quotes if they're already in the corpus.
4. If not enough hits: `find_and_verify_philo(auteur="Spinoza", notion="liberte")` → searches the web (filtered), fetches, extracts quotes between guillemets, verifies multi-source concordance, returns only what passes.
5. Optionally: `add_philo_to_corpus({...})` → two-step confirm, append to local JSONL.

Anti-hallucination guarantees:
- A citation is "verified" iff attested in **≥ 2 distinct hostnames** with Levenshtein distance ≤ 0.18 (configurable).
- Non-canonical authors (Lacan, Deleuze…) are flagged for paraphrase-only.
- Non-canonical pseudo-notions (le désir, la mémoire…) are flagged as not-bac topics.

---

## The 12 tools

| Category | Tool | What it does |
|---|---|---|
| **BO meta** | `list_bo_notions` | The 17 official notions |
| | `check_bo_notion` | Is X a real bac notion? |
| | `list_bo_authors` | The ~80 canonical authors |
| | `check_bo_author` | Is X a canonical bac author? |
| **Web** | `search_philo_sources` | Search with philo-blacklist applied |
| | `fetch_philo_source` | Fetch one URL → markdown |
| | `extract_philo_quotes` | Regex extract guillemets + attribution |
| **Verify** | `verify_philo_concordance` | ≥ 2 hostnames + fuzzy match |
| **Corpus** | `lookup_philo_corpus` | Search local verified.jsonl |
| | `add_philo_to_corpus` | Two-step confirmed append |
| | `philo_corpus_status` | Stats |
| **Composite** | `find_and_verify_philo` | All-in-one search → verify |

---

## Install

```bash
cd ~/Sources/LMStudio/my-plugins/philo-citations-bac
npm install
lms dev    # local dev + auto-reload
# or: lms push    # publish to LM Studio Hub
```

In LM Studio, enable `@zexigh/philo-citations-bac` and configure:

| Setting | Default | What |
|---|---|---|
| `corpusPath` | `~/philo-citations/verified.jsonl` | Where verified citations live |
| `searchBackend` | `mAIsearch` | DuckDuckGo fallback if missing |
| `fetchBackend` | `mAIfetch` | HTTP fallback if missing |
| `extraBlacklist` | `(empty)` | Extra hostnames to filter, comma-separated |
| `minSourcesForVerified` | `2` | Must come from this many distinct hostnames |

---

## Why "bac"

The `@zexigh/citation-verifier` core is generic — it knows nothing about philosophy. This skin adds the discipline of the bac:

- **No off-programme notions.** A bac dissertation about "le désir" is structurally wrong (it's not in the 17). The plugin says so.
- **No off-programme verbatim.** Quoting Lacan between guillemets in a bac dissertation is a red flag for graders. The plugin says so.
- **No paraphrase passed as citation.** If a formulation isn't in ≥ 2 sources, it's a paraphrase, not a citation.

This is exactly the discipline the bac demands. The plugin enforces it before the answer reaches the student.

---

## Companion content

This plugin pairs with the `wiki/citations/verified.jsonl` corpus from the FL7 Scanderia project — a hand-curated bac-grade citation set on the 17 notions. Point `corpusPath` at it (or any compatible JSONL) and you have a working local corpus.

---

## License

MIT.
