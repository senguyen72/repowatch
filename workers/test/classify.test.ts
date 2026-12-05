import test from "node:test";
import assert from "node:assert/strict";
import { classifyRelease, isWithinDays, parseSemver } from "../src/github.ts";

test("isWithinDays bounds advisory freshness at 90 days", () => {
  const now = new Date("2026-12-05T00:00:00.000Z");
  assert.equal(isWithinDays("2026-11-26T00:00:00.000Z", now, 90), true);
  assert.equal(isWithinDays("2026-09-06T00:00:00.000Z", now, 90), true);
  assert.equal(isWithinDays("2026-09-05T00:00:00.000Z", now, 90), false);
  assert.equal(isWithinDays("2023-08-03T00:00:00.000Z", now, 90), false);
  assert.equal(isWithinDays(undefined, now, 90), false);
});

test("parseSemver handles v-prefixed and plain tags", () => {
  assert.deepEqual(parseSemver("v4.9.0"), { major: 4, minor: 9, patch: 0 });
  assert.deepEqual(parseSemver("1.2.3"), { major: 1, minor: 2, patch: 3 });
  assert.equal(parseSemver("not-a-version"), null);
  assert.equal(parseSemver("2026.01"), null);
});

test("major bump classifies as major", () => {
  assert.equal(classifyRelease("v5.0.0", "v4.9.0", ""), "major");
  assert.equal(classifyRelease("2.0.0", "1.9.9", "new stuff"), "major");
});

test("minor and patch bumps classify correctly", () => {
  assert.equal(classifyRelease("v4.10.0", "v4.9.0", ""), "minor");
  assert.equal(classifyRelease("v4.9.1", "v4.9.0", ""), "patch");
});

test("breaking-change note upgrades minor/patch to breaking", () => {
  assert.equal(classifyRelease("v4.10.0", "v4.9.0", "BREAKING CHANGE: renamed API"), "breaking");
  assert.equal(classifyRelease("v4.9.1", "v4.9.0", "fix; breaking change in flags"), "breaking");
  // ...but never downgrades a major release
  assert.equal(classifyRelease("v5.0.0", "v4.9.0", "BREAKING CHANGE"), "major");
});

test("first seen release is minor, not major", () => {
  assert.equal(classifyRelease("v1.0.0", undefined, ""), "minor");
});
