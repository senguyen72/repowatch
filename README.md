# RepoWatch

Agent that watches public GitHub repos you pick: new releases, security
advisories and notable changes get scored by relevance, then explained —
so you know what to update now and what can wait. Built during the
**Zyrelyx Global AI Hackathon sprint, Dec 1–7, 2026**.

- **Live:** https://repowatch.vulnari-staging.workers.dev
- **Repo:** https://github.com/senguyen72/repowatch
- **Deadline:** Mon 07/12 12:00 VN (05:00 UTC). $15,000, winner-take-all.
- **Stack:** TypeScript + Hono on Cloudflare Workers, GitHub REST API with
  ETag polling, rule-based scoring, OpenRouter free-tier LLM explain
  (heuristic fallback), hourly Workers Cron, KV storage.
- **Cost:** $0 — free tiers only, no card at any step.

## What it does

Developers who follow many repos (dependencies, tools, libraries) drown in
release notes. RepoWatch polls the repos on your watchlist every hour,
scores each change, and shows a digest — highest score first — with a
one-sentence summary and one "what to do" line per item.

What GitHub Watch doesn't do: score changes by relevance to *you*. A repo
you mark "I use this in production" scores its security advisories 1.5x,
so a critical advisory in a production dependency jumps to the top of the
digest instead of sitting under a pile of patch releases.

## Architecture

```
User (web UI) ──> Cloudflare Worker (Hono, TypeScript)
                      ├─ GitHub REST API: /repos/{owner}/{repo}/releases, advisories, commits
                      ├─ Scoring: rule-based (change type × severity × freshness) → 0–100
                      ├─ LLM explain: OpenRouter free-tier (fallback: template heuristic)
                      ├─ KV: watchlist + seen state (etag / last-checked)
                      └─ Cron trigger (Workers Cron): poll every hour, API calls only on change
```

- **Quota-friendly polling:** ETag / `If-None-Match` + `since` on every
  GitHub call; processed releases are cached in KV. A re-poll with no
  changes returns HTTP 304 and costs (almost) nothing.
- **Scoring (spec §3):** security advisory +40 · major release +25 ·
  breaking change in notes +20 · minor +10 · patch +5 · repo inactive
  >90 days −10 · production-use repos ×1.5 · clamped 0–100.
- **LLM explain:** for every item scoring ≥ 60, one summary sentence +
  one "what to do" sentence, batched into a single OpenRouter call
  (free-tier model). If the key is missing or the call fails, the
  template heuristic still returns a full summary + action for every
  item — the demo never depends on a single LLM call.

## Status

- [x] Day 1 (Sat 05/12): scaffold — Worker + static UI + scoring + tests
- [x] Day 2 (Sat 05/12, incl. Sun 06/12 scope): GitHub polling (releases +
      advisories, ETag), watchlist KV, digest, LLM explain + heuristic
      fallback, live deploy, hourly cron — live, 13/13 tests pass,
      3 sample repos polled (27 items in digest)
- [x] Day 3 (Sat 05/12, early): OpenRouter key set as Worker secret, LLM
      explain verified live (free-tier model, batch call); video
      walkthrough recorded; README finished
- [ ] Submit on Devpost before Mon 07/12 12:00 VN

## Notes

- **Explain mode: LLM (OpenRouter free-tier), verified live 05/12.**
  Fresh items scoring ≥ 60 get LLM summaries; the 27 seed items were
  explained by the heuristic before the key was set, so they keep
  template summaries until new changes arrive.
- **Model note:** the first free-tier model (`google/gemma-4-26b-a4b-it:free`)
  returned HTTP 429 (rate-limited upstream), so the Worker uses
  `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`, verified 200 live.
  Batch calls need `max_tokens` 4000 — 1200 truncated the JSON array
  mid-string and silently fell back to heuristic.
- **KV eventual consistency:** after adding/removing a repo, the
  watchlist/digest can read stale data for ~60 seconds, then converge.
- **Advisories only from the last 90 days** — older ones are repo
  history, not news, so they stay out of the digest.
- **Secrets are never in this repo.** GitHub PAT and OpenRouter key live
  only as Worker secrets (`GITHUB_TOKEN`, `OPENROUTER_API_KEY`).

## Run locally

```bash
cd workers
npm install
npm run dev        # wrangler dev
npm test           # node --test
npm run typecheck  # tsc --noEmit
```

## Secrets

Set them only as Worker secrets — never commit them:

```bash
wrangler secret put GITHUB_TOKEN
wrangler secret put OPENROUTER_API_KEY
```

Deploy (Worker + KV + hourly cron are declared in `workers/wrangler.toml`):

```bash
cd workers
npm run deploy     # wrangler deploy
```
