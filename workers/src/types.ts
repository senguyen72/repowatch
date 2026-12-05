// Shared types for RepoWatch (Zyrelyx sprint 01-07/12/2026).
import type { ChangeKind } from "./scoring.ts";

export interface WatchEntry {
  repo: string; // "owner/name"
  production: boolean;
  addedAt: string; // ISO timestamp
}

export interface DigestItem {
  id: string; // e.g. "release:123456" | "advisory:GHSA-xxxx" | "activity:2026-12-05"
  repo: string;
  kind: ChangeKind;
  source: "release" | "advisory" | "activity";
  title: string;
  url: string;
  publishedAt: string; // ISO timestamp
  score: number;
  summary: string;
  action: string;
  detail?: string; // raw excerpt: advisory summary or release-notes lead
}

export interface RepoState {
  etagReleases?: string;
  etagAdvisories?: string;
  etagRepo?: string;
  etagCommits?: string;
  lastChecked?: string; // ISO timestamp
  lastReleaseTag?: string;
}
