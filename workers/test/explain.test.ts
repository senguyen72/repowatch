import test from "node:test";
import assert from "node:assert/strict";
import { explainItems, heuristicExplain } from "../src/explain.ts";
import type { DigestItem } from "../src/types.ts";

function item(kind: DigestItem["kind"], score: number, source: DigestItem["source"] = "release"): DigestItem {
  return {
    id: `${source}:${kind}`,
    repo: "owner/repo",
    kind,
    source,
    title: `owner/repo ${kind}`,
    url: "https://example.invalid/",
    publishedAt: "2026-12-05T00:00:00.000Z",
    score,
    summary: "",
    action: "",
  };
}

test("heuristic covers every kind with a summary and an action", () => {
  for (const kind of ["security-advisory", "major", "breaking", "minor", "patch"] as const) {
    const e = heuristicExplain(item(kind, 10));
    assert.ok(e.summary.length > 20, kind);
    assert.ok(e.action.length > 10, kind);
  }
  const activity = heuristicExplain(item("patch", 5, "activity"));
  assert.match(activity.summary, /activity/i);
});

test("explainItems without a key falls back to heuristic for all items", async () => {
  const items = [item("security-advisory", 60), item("minor", 10), item("patch", 5, "activity")];
  const out = await explainItems(items, undefined);
  assert.equal(out.size, 3);
  for (const i of items) {
    const e = out.get(i.id);
    assert.ok(e && e.summary && e.action, i.id);
  }
});

test("explainItems never throws when the LLM is unreachable", async () => {
  const out = await explainItems([item("major", 80)], "invalid-key-for-test");
  assert.equal(out.size, 1);
  assert.ok(out.get("release:major")?.summary.length);
});
