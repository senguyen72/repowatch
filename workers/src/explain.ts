// LLM explain (OpenRouter free-tier, batched) with a template heuristic
// fallback. The demo never depends on the LLM: when no OPENROUTER_API_KEY
// secret is set, or the call fails, every item still gets a full
// summary + action from the heuristic.
import type { DigestItem } from "./types.ts";

export interface Explanation {
  summary: string;
  action: string;
}

const KIND_LABEL: Record<string, string> = {
  "security-advisory": "security advisory",
  major: "major release",
  breaking: "release with breaking changes",
  minor: "minor release",
  patch: "patch release",
};

export function heuristicExplain(item: DigestItem): Explanation {
  const label = KIND_LABEL[item.kind] ?? "change";
  const detail = item.detail ? ` ${item.detail}` : "";
  switch (item.kind) {
    case "security-advisory":
      return {
        summary: `Security advisory for ${item.repo} (${label}). A vulnerability was disclosed that may affect versions you depend on.${detail}`,
        action: "Read the advisory, check whether your pinned version is affected, and upgrade promptly.",
      };
    case "major":
      return {
        summary: `New major release in ${item.repo}. A new major version usually brings new features and may remove or change old behaviour.${detail}`,
        action: "Read the release notes and changelog, then test the upgrade in a branch before adopting it.",
      };
    case "breaking":
      return {
        summary: `New release in ${item.repo} that mentions breaking changes. Existing code that relies on the changed behaviour may stop working.${detail}`,
        action: "Read the breaking-change notes first, then upgrade deliberately instead of bumping the version blindly.",
      };
    case "minor":
      return {
        summary: `New minor release in ${item.repo}. New features or improvements, normally backwards compatible.${detail}`,
        action: "Skim the release notes; safe to upgrade when convenient.",
      };
    default:
      return {
        summary:
          item.source === "activity"
            ? `New activity in ${item.repo} without a release yet. The project is moving, but nothing shippable was tagged.`
            : `New patch release in ${item.repo}. Small fixes, normally safe to take.`,
        action: "No urgent work — upgrade at the next routine dependency update.",
      };
  }
}

const FREE_MODEL = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"; // gemma-4-26b:free 429 upstream 05/12, nemotron verified 200 live

async function llmExplain(items: DigestItem[], apiKey: string): Promise<Map<string, Explanation> | null> {
  const payload = {
    model: FREE_MODEL,
    messages: [
      {
        role: "system",
        content:
          "You explain GitHub repo changes for a busy developer. Reply with a JSON array only, one object per item: {\"id\": string, \"summary\": string, \"action\": string}. Summary: one sentence saying what changed and why it matters. Action: one sentence saying what the developer should do. No markdown, no extra text.",
      },
      {
        role: "user",
        content: JSON.stringify(
          items.map((i) => ({ id: i.id, repo: i.repo, kind: i.kind, title: i.title, score: i.score })),
        ),
      },
    ],
    temperature: 0.3,
    // 4000: reasoning models burn tokens on thinking; 1200 truncated the
    // batched JSON mid-string (05/12) and silently fell back to heuristic.
    max_tokens: 4000,
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://repowatch.example/",
        "X-Title": "RepoWatch",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content ?? "";
    const cleaned = content.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(cleaned) as Array<{ id: string; summary: string; action: string }>;
    const out = new Map<string, Explanation>();
    for (const p of parsed) {
      if (p.id && p.summary && p.action) out.set(p.id, { summary: p.summary, action: p.action });
    }
    return out.size > 0 ? out : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Explain items: LLM (batched, only items scoring >= 60) when a key is set,
// heuristic fallback for everything else. Never throws.
export async function explainItems(
  items: DigestItem[],
  openRouterKey: string | undefined,
): Promise<Map<string, Explanation>> {
  const out = new Map<string, Explanation>();
  const high = items.filter((i) => i.score >= 60);
  if (openRouterKey && high.length > 0) {
    const llm = await llmExplain(high, openRouterKey);
    if (llm) {
      for (const [id, e] of llm) out.set(id, e);
    }
  }
  for (const item of items) {
    if (!out.has(item.id)) out.set(item.id, heuristicExplain(item));
  }
  return out;
}
