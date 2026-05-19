# @zexigh/citation-verifier

> Multi-source citation verification for LM Studio. Refuses to invent.

A plugin that gives any LM Studio chat 8 tools to **search the web, fetch sources, extract verbatim quotes, and verify concordance** before treating a citation as authoritative.

Built for a simple discipline: **a citation is "verified" iff it appears in ≥ 2 sources from distinct hostnames, with high textual similarity.** Anything less is a paraphrase, an aggregator-site repost, or an hallucination.

---

## Why

LLMs (any of them, local or cloud) memorise paraphrases as if they were verbatim. They confidently attribute citations to the wrong work, mash together quotes from different authors, or invent plausible-sounding phrasings that exist nowhere.

For high-stakes use cases — student dissertations, journalism, legal arguments, philosophy at the *baccalauréat* level — this is unacceptable.

This plugin makes the chain auditable:
1. `search_sources` — find candidate URLs (with a blacklist of unreliable aggregators).
2. `fetch_source` — read the actual page content.
3. `extract_quotes` — pull out only what is between quotation marks (deterministic regex, no LLM).
4. `verify_concordance` — check that a candidate appears in ≥ N distinct hostnames with low Levenshtein distance.
5. `add_to_corpus` — append to a local JSONL, two-step confirmed.
6. `lookup_corpus` — search what's already verified.
7. `find_and_verify` — composite shortcut: orchestrates 1–4 in one call.
8. `corpus_status` — stats about your local corpus.

None of these tools call an LLM internally. They are deterministic. The LLM hosting the chat is the *orchestrator* — it decides which tool to call when. The tools do the boring, reliable work.

---

## Install

```bash
cd ~/Sources/LMStudio/my-plugins/citation-verifier
npm install
lms push          # publish to LM Studio Hub
# or, for local dev:
lms dev           # watch + auto-reload
```

In LM Studio, enable the plugin in your chat and configure:

| Setting | Default | What |
|---|---|---|
| `corpusPath` | `~/citations/verified.jsonl` | Where verified citations live |
| `searchBackend` | `mAIsearch` | Local Rust CLI; falls back to DuckDuckGo if missing |
| `fetchBackend` | `mAIfetch` | Local Rust CLI; falls back to plain HTTP if missing |
| `domainBlacklist` | Babelio, Dicocitations, etc. | Hostnames dropped from results |
| `minSourcesForVerified` | `2` | Distinct hostnames required to verify |
| `fuzzyMatchThreshold` | `0.18` | Levenshtein tolerance (accents, ponctuation) |

`mAIsearch` and `mAIfetch` are local Rust CLIs (zexigh's stack); the plugin works without them, just with reduced source quality.

---

## Anti-hallucination contract

The plugin **physically cannot**:

- Return a citation as verified if fewer than `minSourcesForVerified` distinct hostnames attest it.
- Accept a citation into the corpus if its sources don't meet the same threshold.
- Confuse two formulations whose Levenshtein distance exceeds `fuzzyMatchThreshold`.

It **can**:

- Return `ok: false` with a clear reason.
- Refuse to fetch.
- Refuse to add.

When the host LLM tries to bypass the chain ("just add this Kant quote, I'm sure it's right") the right answer is `verify_concordance` against real fetched sources. If they don't concord, the system says no.

---

## Multi-agent model

There is no internal LLM call in this plugin. The "agents" are the eight tools, each with a single responsibility. The host chat LLM is the orchestrator:

```
USER  "find me a verified Spinoza quote about freedom"
  └─ LLM calls lookup_corpus(query="freedom", auteur="Spinoza")
       └─ if hits → done, quote with provenance
  └─ otherwise LLM calls find_and_verify(query="Spinoza freedom Ethics", auteur="Spinoza")
       └─ search_sources → fetch_source ×N → extract_quotes → group by similarity → verify_concordance
       └─ returns candidates with full source list
  └─ LLM picks one, calls add_to_corpus(citation, ...) → gets preview + token
  └─ LLM shows preview to user, asks confirm
  └─ LLM calls add_to_corpus(citation, confirmToken=...) → written
```

The discipline is enforced at each step; the LLM's job is to chain them honestly.

---

## Companion plugin

`@zexigh/philo-citations-bac` configures this plugin with built-in knowledge of the French *baccalauréat* philosophy programme (17 notions, ~80 canonical authors), a pre-vetted corpus, and search-source priorities (Wikisource, philolog, palimpsestes…).

---

## License

MIT.
