// KV storage helpers. Keys:
//   watchlist          -> JSON array of WatchEntry
//   state:<owner/name> -> JSON RepoState (etags, last-checked, last release tag)
//   items:<owner/name> -> JSON array of DigestItem (newest first, capped)
import type { DigestItem, RepoState, WatchEntry } from "./types.ts";

const MAX_ITEMS_PER_REPO = 50;

export async function getWatchlist(kv: KVNamespace): Promise<WatchEntry[]> {
  const raw = await kv.get("watchlist");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as WatchEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveWatchlist(kv: KVNamespace, list: WatchEntry[]): Promise<void> {
  await kv.put("watchlist", JSON.stringify(list));
}

export async function getState(kv: KVNamespace, repo: string): Promise<RepoState> {
  const raw = await kv.get(`state:${repo}`);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as RepoState;
  } catch {
    return {};
  }
}

export async function saveState(kv: KVNamespace, repo: string, state: RepoState): Promise<void> {
  await kv.put(`state:${repo}`, JSON.stringify(state));
}

export async function getItems(kv: KVNamespace, repo: string): Promise<DigestItem[]> {
  const raw = await kv.get(`items:${repo}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as DigestItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveItems(kv: KVNamespace, repo: string, items: DigestItem[]): Promise<void> {
  const sorted = [...items].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  await kv.put(`items:${repo}`, JSON.stringify(sorted.slice(0, MAX_ITEMS_PER_REPO)));
}

export async function deleteRepoData(kv: KVNamespace, repo: string): Promise<void> {
  await kv.delete(`state:${repo}`);
  await kv.delete(`items:${repo}`);
}
