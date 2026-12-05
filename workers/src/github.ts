// GitHub polling with ETag / If-None-Match so repeated hourly polls cost
// ~0 API quota when nothing changed (spec section 3).
// Endpoints: repo info (activity), releases, security advisories, commits.
import { scoreChange } from "./scoring.ts";
import type { ChangeKind } from "./scoring.ts";
import { getItems, getState, saveItems, saveState } from "./store.ts";
import type { DigestItem, RepoState, WatchEntry } from "./types.ts";
import { explainItems } from "./explain.ts";

const GH_API = "https://api.github.com";

// Digest freshness: advisories older than this are history, not news.
// (Releases are already capped to the 5 newest, so they need no filter.)
const ADVISORY_MAX_AGE_DAYS = 90;

export function isWithinDays(iso: string | undefined, now: Date, days: number): boolean {
  if (!iso) return false;
  return now.getTime() - new Date(iso).getTime() <= days * 86_400_000;
}

interface GhResponse {
  status: number;
  data: unknown;
  etag?: string;
}

async function ghFetch(
  token: string | undefined,
  path: string,
  etag?: string,
): Promise<GhResponse> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "repowatch-zyrelyx",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (etag) headers["If-None-Match"] = etag;
  const res = await fetch(`${GH_API}${path}`, { headers });
  const nextEtag = res.headers.get("etag") ?? undefined;
  if (res.status === 304) return { status: 304, data: null, etag: nextEtag ?? etag };
  if (!res.ok) return { status: res.status, data: null, etag: nextEtag };
  return { status: res.status, data: await res.json(), etag: nextEtag };
}

export interface SemVer {
  major: number;
  minor: number;
  patch: number;
}

export function parseSemver(tag: string): SemVer | null {
  const m = tag.trim().replace(/^[vV]/, "").match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

// Classify a new release against the previous tag. A "breaking change"
// note in the body upgrades a minor/patch to the breaking tier.
export function classifyRelease(tag: string, prevTag: string | undefined, body: string): ChangeKind {
  const next = parseSemver(tag);
  const prev = prevTag ? parseSemver(prevTag) : null;
  let kind: ChangeKind = "patch";
  if (next && prev) {
    if (next.major > prev.major) kind = "major";
    else if (next.minor > prev.minor) kind = "minor";
    else kind = "patch";
  } else if (next) {
    kind = "minor"; // first release we have seen: treat as notable, not major
  }
  if (kind !== "major" && /breaking change/i.test(body ?? "")) kind = "breaking";
  return kind;
}

function daysSince(iso: string | undefined, now: Date): number {
  if (!iso) return 0;
  const ms = now.getTime() - new Date(iso).getTime();
  return Math.max(0, Math.floor(ms / 86_400_000));
}

export interface PollResult {
  repo: string;
  changed: boolean;
  newItems: number;
  totalItems: number;
  error?: string;
}

export async function pollRepo(
  kv: KVNamespace,
  entry: WatchEntry,
  token: string | undefined,
  openRouterKey: string | undefined,
): Promise<PollResult> {
  const repo = entry.repo;
  const now = new Date();
  const state: RepoState = await getState(kv, repo);
  const existing = await getItems(kv, repo);
  const seenIds = new Set(existing.map((i) => i.id));
  const fresh: DigestItem[] = [];

  if (!token) {
    return { repo, changed: false, newItems: 0, totalItems: existing.length, error: "GITHUB_TOKEN not configured" };
  }

  // 1. Repo info (activity) — cheap, tells us days inactive.
  const repoRes = await ghFetch(token, `/repos/${repo}`, state.etagRepo);
  let daysInactive = 0;
  if (repoRes.status === 200) {
    const info = repoRes.data as { pushed_at?: string };
    daysInactive = daysSince(info.pushed_at, now);
    state.etagRepo = repoRes.etag;
  } else if (repoRes.status === 404) {
    return { repo, changed: false, newItems: 0, totalItems: existing.length, error: "repo not found (404)" };
  } else if (repoRes.status !== 304) {
    return { repo, changed: false, newItems: 0, totalItems: existing.length, error: `GitHub repo info HTTP ${repoRes.status}` };
  }
  // If the repo call was a 304 we do not know pushed_at; keep 0 (no penalty).
  // Inactivity is re-derived on the next 200.

  // 2. Releases (newest first).
  const relRes = await ghFetch(token, `/repos/${repo}/releases?per_page=5`, state.etagReleases);
  if (relRes.status === 200) {
    state.etagReleases = relRes.etag;
    const releases = relRes.data as Array<{
      id: number;
      tag_name: string;
      name?: string | null;
      body?: string | null;
      html_url: string;
      published_at?: string | null;
      draft?: boolean;
      prerelease?: boolean;
    }>;
    // Process oldest-first so classification chains prev tags correctly.
    let prevTag = state.lastReleaseTag;
    const freshReleases = releases
      .filter((r) => !r.draft && !r.prerelease && !seenIds.has(`release:${r.id}`))
      .sort((a, b) => (a.published_at ?? "").localeCompare(b.published_at ?? ""));
    for (const r of freshReleases) {
      const kind = classifyRelease(r.tag_name, prevTag, r.body ?? "");
      const score = scoreChange({ kind, daysInactive, production: entry.production });
      fresh.push({
        id: `release:${r.id}`,
        repo,
        kind,
        source: "release",
        title: `${repo} ${r.tag_name}${r.name && r.name !== r.tag_name ? ` — ${r.name}` : ""}`,
        url: r.html_url,
        publishedAt: r.published_at ?? now.toISOString(),
        score,
        summary: "",
        action: "",
        detail: (r.body ?? "").trim().slice(0, 300) || undefined,
      });
      prevTag = r.tag_name;
    }
    if (releases.length > 0 && releases[0] && !releases[0].draft && !releases[0].prerelease) {
      state.lastReleaseTag = releases[0].tag_name;
    }
  } else if (relRes.status !== 304) {
    return { repo, changed: false, newItems: 0, totalItems: existing.length, error: `GitHub releases HTTP ${relRes.status}` };
  }

  // 3. Security advisories for the repo.
  const advRes = await ghFetch(token, `/repos/${repo}/security-advisories?per_page=10`, state.etagAdvisories);
  if (advRes.status === 200) {
    state.etagAdvisories = advRes.etag;
    const advisories = advRes.data as Array<{
      ghsa_id: string;
      summary?: string;
      severity?: string;
      html_url: string;
      published_at?: string;
    }>;
    for (const a of advisories) {
      if (seenIds.has(`advisory:${a.ghsa_id}`)) continue;
      // Only recent advisories are news; older ones are repo history.
      if (!isWithinDays(a.published_at, now, ADVISORY_MAX_AGE_DAYS)) continue;
      const score = scoreChange({ kind: "security-advisory", daysInactive, production: entry.production });
      fresh.push({
        id: `advisory:${a.ghsa_id}`,
        repo,
        kind: "security-advisory",
        source: "advisory",
        title: `${repo} security advisory ${a.ghsa_id}${a.severity ? ` (${a.severity})` : ""}`,
        url: a.html_url,
        publishedAt: a.published_at ?? now.toISOString(),
        score,
        summary: "",
        action: "",
        detail: a.summary?.trim().slice(0, 300) || undefined,
      });
    }
  } else if (advRes.status !== 304 && advRes.status !== 404 && advRes.status !== 403) {
    return { repo, changed: false, newItems: 0, totalItems: existing.length, error: `GitHub advisories HTTP ${advRes.status}` };
  }
  // 403/404 on advisories: repo has advisories disabled — not fatal, skip.

  // 4. Commits since last check (activity signal only).
  const since = state.lastChecked ?? new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const commitRes = await ghFetch(
    token,
    `/repos/${repo}/commits?since=${encodeURIComponent(since)}&per_page=5`,
    state.etagCommits,
  );
  let commitCount = 0;
  if (commitRes.status === 200) {
    state.etagCommits = commitRes.etag;
    commitCount = (commitRes.data as unknown[]).length;
  }
  // One low-score activity item only when commits moved but nothing else did.
  if (commitCount > 0 && fresh.length === 0) {
    const id = `activity:${now.toISOString().slice(0, 13)}`;
    if (!seenIds.has(id)) {
      fresh.push({
        id,
        repo,
        kind: "patch",
        source: "activity",
        title: `${repo}: ${commitCount}+ new commits since last check, no new release yet`,
        url: `https://github.com/${repo}/commits`,
        publishedAt: now.toISOString(),
        score: scoreChange({ kind: "patch", daysInactive, production: entry.production }),
        summary: "",
        action: "",
      });
    }
  }

  // Explain new items (LLM when a key is set, heuristic fallback otherwise).
  if (fresh.length > 0) {
    const explained = await explainItems(fresh, openRouterKey);
    for (const item of fresh) {
      const e = explained.get(item.id);
      if (e) {
        item.summary = e.summary;
        item.action = e.action;
      }
    }
    await saveItems(kv, repo, [...fresh, ...existing]);
  }

  state.lastChecked = now.toISOString();
  await saveState(kv, repo, state);
  return { repo, changed: fresh.length > 0, newItems: fresh.length, totalItems: existing.length + fresh.length };
}

// Poll every repo on the watchlist. Used by the hourly cron and /api/poll.
export async function pollAll(
  kv: KVNamespace,
  watchlist: WatchEntry[],
  token: string | undefined,
  openRouterKey: string | undefined,
): Promise<PollResult[]> {
  const results: PollResult[] = [];
  for (const entry of watchlist) {
    try {
      results.push(await pollRepo(kv, entry, token, openRouterKey));
    } catch (err) {
      results.push({
        repo: entry.repo,
        changed: false,
        newItems: 0,
        totalItems: 0,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return results;
}
