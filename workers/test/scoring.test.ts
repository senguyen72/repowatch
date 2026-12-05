import test from "node:test";
import assert from "node:assert/strict";
import { scoreChange } from "../src/scoring.ts";

test("security advisory scores 40", () => {
  assert.equal(scoreChange({ kind: "security-advisory" }), 40);
});

test("major release scores 25, production use multiplies", () => {
  assert.equal(scoreChange({ kind: "major" }), 25);
  assert.equal(scoreChange({ kind: "major", production: true }), 38);
});

test("inactive repo loses 10 points", () => {
  assert.equal(scoreChange({ kind: "minor", daysInactive: 120 }), 0);
  assert.equal(scoreChange({ kind: "major", daysInactive: 120 }), 15);
});

test("score is clamped to 0-100", () => {
  assert.equal(scoreChange({ kind: "security-advisory", production: true }), 60);
  assert.ok(scoreChange({ kind: "patch", daysInactive: 200 }) >= 0);
});
