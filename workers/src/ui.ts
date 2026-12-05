// Static UI served inline by the Worker (no Workers Static Assets binding,
// so the deploy is a single-module bundle). public/index.html mirrors this
// page for reference.
export const UI_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>RepoWatch — watch the repos that matter</title>
<style>
body{font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 16px;line-height:1.5}
input,select{padding:8px}input{width:260px}button{padding:8px 14px;cursor:pointer}
.card{border:1px solid #ddd;border-radius:8px;padding:12px 16px;margin:10px 0}
.score{display:inline-block;min-width:34px;text-align:center;border-radius:6px;padding:2px 8px;font-weight:700;color:#fff;background:#888}
.score.high{background:#c0392b}.score.mid{background:#e67e22}.score.low{background:#27ae60}
.tag{font-size:12px;color:#555;border:1px solid #ccc;border-radius:4px;padding:1px 6px;margin-left:6px}
.muted{color:#666;font-size:14px}
</style>
</head>
<body>
<h1>RepoWatch</h1>
<p class="muted">Watch public GitHub repos you pick. New releases and security advisories get scored by relevance, then explained — so you know what to update now and what can wait.</p>

<h2>Watchlist</h2>
<form id="add">
  <input name="repo" placeholder="owner/repo" required>
  <label><input type="checkbox" name="production" style="width:auto"> I use this in production</label>
  <button>Add repo</button>
</form>
<ul id="watch"></ul>
<p><button id="poll">Poll now</button> <span id="pollStatus" class="muted"></span></p>

<h2>Digest</h2>
<p>
  <label>Minimum score:
    <select id="minScore">
      <option value="0">All</option>
      <option value="20">20+</option>
      <option value="40">40+</option>
      <option value="60">60+</option>
    </select>
  </label>
  <span id="mode" class="muted"></span>
</p>
<div id="digest"><p class="muted">Loading…</p></div>

<script>
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

async function loadWatch() {
  const d = await (await fetch("/api/watchlist")).json();
  $("watch").innerHTML = d.repos.length ? d.repos.map((r) =>
    \`<li><b>\${esc(r.repo)}</b>\${r.production ? ' <span class="tag">production</span>' : ""} <button data-del="\${esc(r.repo)}">Remove</button></li>\`).join("")
    : "<li>No repos watched yet. Add one above.</li>";
  document.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", async () => {
    await fetch("/api/watchlist?repo=" + encodeURIComponent(b.dataset.del), { method: "DELETE" });
    await refresh();
  }));
}

async function loadDigest() {
  const min = $("minScore").value;
  const d = await (await fetch("/api/digest?minScore=" + min)).json();
  $("mode").textContent = d.explainMode === "openrouter"
    ? "Summaries by LLM (OpenRouter free-tier)."
    : "Summaries by built-in heuristic (no LLM key configured).";
  $("digest").innerHTML = d.items.length ? d.items.map((it) => {
    const cls = it.score >= 60 ? "high" : it.score >= 20 ? "mid" : "low";
    return \`<div class="card"><span class="score \${cls}">\${it.score}</span> <b><a href="\${esc(it.url)}" target="_blank" rel="noopener">\${esc(it.title)}</a></b>
      <span class="tag">\${esc(it.kind)}</span> <span class="tag">\${esc(it.repo)}</span><br>
      <span class="muted">\${esc(new Date(it.publishedAt).toLocaleString())}</span>
      <p>\${esc(it.summary)}</p><p><b>Do:</b> \${esc(it.action)}</p></div>\`;
  }).join("") : "<p class=\\"muted\\">No changes yet. Add a repo and press Poll now.</p>";
}

async function refresh() { await loadWatch(); await loadDigest(); }
$("add").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const r = await fetch("/api/watchlist", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ repo: f.get("repo"), production: f.get("production") === "on" }) });
  const d = await r.json();
  $("pollStatus").textContent = r.ok ? "Saved — polling now…" : ("Error: " + (d.error || r.status));
  e.target.reset();
  await refresh();
  if (r.ok) { await fetch("/api/poll", { method: "POST" }); await refresh(); }
});
$("poll").addEventListener("click", async () => {
  $("pollStatus").textContent = "Polling GitHub…";
  const r = await fetch("/api/poll", { method: "POST" });
  const d = await r.json();
  $("pollStatus").textContent = r.ok
    ? d.results.map((x) => x.repo + ": " + (x.error ? "error " + x.error : x.newItems + " new")).join(" · ")
    : "Poll failed.";
  await loadDigest();
});
$("minScore").addEventListener("change", loadDigest);
refresh();
</script>
</body>
</html>
`;
