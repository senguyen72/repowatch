import { Hono } from "hono";
import { scoreChange } from "./scoring.ts";
import type { ChangeKind } from "./scoring.ts";
import { pollAll, pollRepo } from "./github.ts";
import { deleteRepoData, getItems, getWatchlist, saveWatchlist } from "./store.ts";
import type { WatchEntry } from "./types.ts";
import { UI_HTML } from "./ui.ts";

type Env = {
  REPOWATCH_KV: KVNamespace;
  GITHUB_TOKEN?: string;
  OPENROUTER_API_KEY?: string;
};

const app = new Hono<{ Bindings: Env }>();

const REPO_RE = /^[\w.-]+\/[\w.-]+$/;

app.get("/", (c) => c.html(UI_HTML));

app.get("/health", (c) => c.json({ ok: true, service: "repowatch", version: "0.2.0" }));

app.get("/api/watchlist", async (c) => {
  const repos = await getWatchlist(c.env.REPOWATCH_KV);
  return c.json({ repos, count: repos.length });
});

app.post("/api/watchlist", async (c) => {
  const body = await c.req.json<{ repo?: string; production?: boolean }>().catch((): { repo?: string; production?: boolean } => ({}));
  const repo = (body.repo ?? "").trim().toLowerCase();
  if (!REPO_RE.test(repo)) {
    return c.json({ error: "repo must be owner/name" }, 400);
  }
  const kv = c.env.REPOWATCH_KV;
  const list = await getWatchlist(kv);
  if (list.some((w) => w.repo === repo)) {
    return c.json({ error: "repo already watched" }, 409);
  }
  // Validate the repo exists before saving (one GitHub call, no ETag).
  if (c.env.GITHUB_TOKEN) {
    const res = await fetch(`https://api.github.com/repos/${repo}`, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${c.env.GITHUB_TOKEN}`,
        "User-Agent": "repowatch-zyrelyx",
      },
    });
    if (res.status === 404) return c.json({ error: "repo not found on GitHub" }, 400);
    if (!res.ok) return c.json({ error: `GitHub check failed (HTTP ${res.status})` }, 502);
  }
  const entry: WatchEntry = { repo, production: body.production === true, addedAt: new Date().toISOString() };
  list.push(entry);
  await saveWatchlist(kv, list);
  return c.json({ entry, count: list.length }, 201);
});

app.delete("/api/watchlist", async (c) => {
  const repo = (c.req.query("repo") ?? "").trim().toLowerCase();
  if (!REPO_RE.test(repo)) return c.json({ error: "repo must be owner/name" }, 400);
  const kv = c.env.REPOWATCH_KV;
  const list = await getWatchlist(kv);
  const next = list.filter((w) => w.repo !== repo);
  if (next.length === list.length) return c.json({ error: "repo not watched" }, 404);
  await saveWatchlist(kv, next);
  await deleteRepoData(kv, repo);
  return c.json({ removed: repo, count: next.length });
});

// Scoring preview endpoint (unchanged from Day-1 scaffold).
app.get("/api/score-preview", (c) => {
  const kind = (c.req.query("kind") ?? "patch") as ChangeKind;
  const daysInactive = Number(c.req.query("daysInactive") ?? 0);
  const production = c.req.query("production") === "1";
  return c.json({ kind, daysInactive, production, score: scoreChange({ kind, daysInactive, production }) });
});

// Digest: scored changes across the watchlist, newest/highest first.
// explainMode tells the UI whether summaries came from the LLM or the heuristic.
app.get("/api/digest", async (c) => {
  const kv = c.env.REPOWATCH_KV;
  const minScore = Number(c.req.query("minScore") ?? 0);
  const onlyRepo = (c.req.query("repo") ?? "").trim().toLowerCase();
  const list = await getWatchlist(kv);
  const repos = onlyRepo ? list.filter((w) => w.repo === onlyRepo) : list;
  const items = (
    await Promise.all(repos.map((w) => getItems(kv, w.repo)))
  )
    .flat()
    .filter((i) => i.score >= minScore)
    .sort((a, b) => b.score - a.score || b.publishedAt.localeCompare(a.publishedAt));
  return c.json({
    generatedAt: new Date().toISOString(),
    repos: repos.map((w) => w.repo),
    count: items.length,
    explainMode: c.env.OPENROUTER_API_KEY ? "openrouter" : "heuristic",
    items,
  });
});

// Manual poll trigger (also what the hourly cron runs).
app.post("/api/poll", async (c) => {
  const kv = c.env.REPOWATCH_KV;
  const list = await getWatchlist(kv);
  const onlyRepo = (c.req.query("repo") ?? "").trim().toLowerCase();
  const targets = onlyRepo ? list.filter((w) => w.repo === onlyRepo) : list;
  if (onlyRepo && targets.length === 0) return c.json({ error: "repo not watched" }, 404);
  const results = await pollAll(kv, targets, c.env.GITHUB_TOKEN, c.env.OPENROUTER_API_KEY);
  return c.json({ polledAt: new Date().toISOString(), results });
});

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: Env) {
    const list = await getWatchlist(env.REPOWATCH_KV);
    await pollAll(env.REPOWATCH_KV, list, env.GITHUB_TOKEN, env.OPENROUTER_API_KEY);
  },
};
