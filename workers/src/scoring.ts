// Rule-based relevance scoring, per REPOWATCH-BUILD-SPEC.md section 3.
// security advisory +40; major release +25; breaking change in notes +20;
// minor +10; patch +5; repo inactive >90 days -10; production-use multiplier.
export type ChangeKind =
  | "security-advisory"
  | "major"
  | "breaking"
  | "minor"
  | "patch";

const BASE: Record<ChangeKind, number> = {
  "security-advisory": 40,
  major: 25,
  breaking: 20,
  minor: 10,
  patch: 5,
};

export function scoreChange(input: {
  kind: ChangeKind;
  daysInactive?: number;
  production?: boolean;
}): number {
  let score = BASE[input.kind] ?? 0;
  if ((input.daysInactive ?? 0) > 90) score -= 10;
  if (input.production) score = Math.round(score * 1.5);
  return Math.max(0, Math.min(100, score));
}
