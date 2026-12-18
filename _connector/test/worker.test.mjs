// End-to-end tests for worker.js against an in-memory stand-in for the GitHub API.
// Run with Node 22+ (`node test/worker.test.mjs`) or Deno (`deno run -A test/worker.test.mjs`).
import worker from "../worker.js";

const enc = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const dec = (b) => new TextDecoder().decode(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)));
const shaOf = (b64) => {
  let h = 0;
  for (const ch of b64) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `sha${h.toString(16)}${b64.length}`;
};

const INDEX = `---
title: "T"
---

{{< include sections/01-opening.qmd >}}

{{< include sections/02-middle.qmd >}}

## Appendix
`;

const DECK = {
  title: "Test Deck",
  format: "quarto",
  entry: "index.qmd",
  people: { alice: { name: "Alice" }, bob: { name: "Bob" } },
  sections: [
    { file: "sections/01-opening.qmd", title: "Opening", owner: "alice" },
    { file: "sections/02-middle.qmd", title: "Middle", owner: "bob" },
  ],
};

// ---- fake GitHub ----
const repo = {
  head: "commit1",
  commits: { commit1: { tree: "tree1" } },
  trees: {},
  branches: {
    main: new Map([
      ["deck.json", enc(JSON.stringify(DECK))],
      ["index.qmd", enc(INDEX)],
      ["HOUSE-RULES.md", enc("Rule one: few words — ⏱ keep the clock line.")],
      ["sections/01-opening.qmd", enc("## Hello\n")],
      ["sections/02-middle.qmd", enc("## Middle\n")],
      ["images/cat.png", "AAAA"],
    ]),
    previews: new Map([
      [
        "manifest.json",
        enc(
          JSON.stringify({
            commit: "commit1",
            built_at: "2026-12-03T00:00:00Z",
            slides: [
              { n: 1, section: "title", title: "T", file: "slide-001.jpg", h: 0, v: 0 },
              { n: 2, section: "01-opening", title: "Hello", file: "slide-002.jpg", h: 1, v: 0 },
              { n: 3, section: "02-middle", title: "Middle", file: "slide-003.jpg", h: 2, v: 1 },
            ],
          })
        ),
      ],
      ["slide-001.jpg", "SU1HMQ=="],
      ["slide-002.jpg", "SU1HMg=="],
      ["slide-003.jpg", "SU1HMw=="],
    ]),
  },
};
const authors = [];
const writes = []; // every repo path written or deleted on main, in order
const touched = []; // { sha, paths } per commit on main, for GET /commits?path=
let commitCount = 1;
const bump = () => (repo.head = `commit${++commitCount}`);
const record = (paths) => {
  writes.push(...paths);
  touched.push({ sha: repo.head, paths });
};
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status });

globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  const method = init.method || "GET";
  const body = init.body ? JSON.parse(init.body) : undefined;
  if (init.headers.Authorization !== "Bearer test-token") return reply(401, { message: "Bad credentials" });
  const path = decodeURIComponent(u.pathname.replace("/repos/o/r", ""));

  if (path.startsWith("/contents/")) {
    const file = path.slice("/contents/".length);
    const branch = repo.branches[u.searchParams.get("ref") || (body && body.branch) || "main"];
    if (method === "GET") {
      if (branch.has(file) && init.headers.Accept === "application/vnd.github.raw") {
        return new Response(Uint8Array.from(atob(branch.get(file)), (c) => c.charCodeAt(0)), { status: 200 });
      }
      if (branch.has(file)) return reply(200, { content: branch.get(file), sha: shaOf(branch.get(file)) });
      const kids = [...branch.keys()].filter((k) => k.startsWith(file + "/"));
      if (!kids.length) return reply(404, { message: "Not Found" });
      return reply(200, kids.map((k) => ({ name: k.slice(file.length + 1), path: k, type: "file" })));
    }
    if (method === "PUT") {
      const existing = branch.get(file);
      if (existing !== undefined && shaOf(existing) !== body.sha) return reply(409, { message: "sha mismatch" });
      branch.set(file, body.content);
      authors.push(body.author);
      bump();
      record([file]);
      return reply(200, { content: { sha: shaOf(body.content) } });
    }
    if (method === "DELETE") {
      if (!branch.has(file) || shaOf(branch.get(file)) !== body.sha) return reply(409, { message: "sha mismatch" });
      branch.delete(file);
      bump();
      record([file]);
      return reply(200, {});
    }
  }
  if (path === "/commits" && method === "GET") {
    const dir = u.searchParams.get("path");
    const hit = touched.findLast((t) => t.paths.some((p) => p === dir || p.startsWith(dir + "/")));
    return reply(200, hit ? [{ sha: hit.sha }] : []);
  }
  if (path === "/git/ref/heads/main" && method === "GET") return reply(200, { object: { sha: repo.head } });
  if (path.startsWith("/git/commits/") && method === "GET") return reply(200, { tree: { sha: "tree-of-" + path.split("/").pop() } });
  if (path === "/git/trees/main" && method === "GET") {
    if (u.searchParams.get("recursive") !== "1") return reply(400, { message: "fake GitHub: recursive only" });
    const tree = [...repo.branches.main.entries()].map(([k, v]) => ({ path: k, type: "blob", sha: shaOf(v) }));
    return reply(200, { sha: "tree-of-" + repo.head, tree, truncated: false });
  }
  if (path === "/git/trees" && method === "POST") {
    const sha = `tree${Object.keys(repo.trees).length + 2}`;
    repo.trees[sha] = body.tree;
    return reply(201, { sha });
  }
  if (path === "/git/commits" && method === "POST") {
    const sha = `pending${Object.keys(repo.commits).length + 1}`;
    repo.commits[sha] = { tree: body.tree, parents: body.parents };
    return reply(201, { sha });
  }
  if (path === "/git/refs/heads/main" && method === "PATCH") {
    const commit = repo.commits[body.sha];
    if (commit.parents[0] !== repo.head) return reply(422, { message: "not a fast forward" });
    const bySha = (sha) => [...repo.branches.main.values()].find((v) => shaOf(v) === sha);
    for (const entry of repo.trees[commit.tree]) {
      if (entry.sha && bySha(entry.sha) === undefined) return reply(422, { message: "fake GitHub: unknown blob" });
    }
    for (const entry of repo.trees[commit.tree]) repo.branches.main.set(entry.path, entry.sha ? bySha(entry.sha) : enc(entry.content));
    repo.head = body.sha;
    record(repo.trees[commit.tree].map((e) => e.path));
    return reply(200, {});
  }
  return reply(500, { message: `fake GitHub: unhandled ${method} ${path}` });
};

// ---- harness ----
const env = {
  GITHUB_REPO: "o/r",
  GITHUB_TOKEN: "test-token",
  USERS: JSON.stringify({ "secret-r": "alice", "secret-j": "bob" }),
};
let nextId = 1;
async function rpc(secret, method, params, { notification = false } = {}) {
  const msg = { jsonrpc: "2.0", method, params };
  if (!notification) msg.id = nextId++;
  return worker.fetch(new Request(`https://x.test/mcp/${secret}`, { method: "POST", body: JSON.stringify(msg) }), env);
}
async function call(secret, name, args = {}) {
  const res = await rpc(secret, "tools/call", { name, arguments: args });
  const { result } = await res.json();
  return { ...result, text: result.content.filter((c) => c.type === "text").map((c) => c.text).join("\n") };
}
let passed = 0;
function check(label, condition, detail = "") {
  if (!condition) {
    console.error(`FAIL: ${label}\n${detail}`);
    (globalThis.Deno ? Deno.exit : process.exit)(1);
  }
  passed++;
  console.log(`ok  ${label}`);
}
const main = (file) => dec(repo.branches.main.get(file));

// ---- tests ----
check("unknown secret is a 404", (await rpc("nope", "ping")).status === 404);
check(
  "GET is refused",
  (await worker.fetch(new Request("https://x.test/mcp/secret-r"), env)).status === 405
);
check("other paths are a 404", (await worker.fetch(new Request("https://x.test/"), env)).status === 404);

const init = await (await rpc("secret-r", "initialize", { protocolVersion: "2025-06-18" })).json();
check("initialize echoes the protocol version", init.result.protocolVersion === "2025-06-18");
check("initialize advertises tools", !!init.result.capabilities.tools);
check("notifications get a 202", (await rpc("secret-r", "notifications/initialized", {}, { notification: true })).status === 202);

const list = await (await rpc("secret-r", "tools/list")).json();
check("tools/list returns eighteen tools on a one-deck link", list.result.tools.length === 18 && !list.result.tools.some((t) => t.name === "new_talk"), JSON.stringify(list.result.tools.map((t) => t.name)));
check("every tool has an object schema", list.result.tools.every((t) => t.inputSchema.type === "object"));

const start = await call("secret-r", "get_started");
check("get_started names the presenter", start.text.includes("You are working for: Alice"), start.text);
check("get_started shows ownership", /01-opening.*you can save/.test(start.text) && /02-middle.*suggest only/.test(start.text), start.text);
check("get_started includes house rules with non-ASCII intact", start.text.includes("⏱ keep the clock line"), start.text);
check("get_started reports previews current", start.text.includes("Slide pictures are current"), start.text);

const read = await call("secret-r", "read_section", { section: "01-opening" });
const version = read.text.match(/Version: (\S+)/)[1];
check("read_section returns source", read.text.includes("## Hello"));

const blocked = await call("secret-r", "save_section", { section: "02-middle", content: "x", version: "v", summary: "s" });
check("cannot save someone else's section", blocked.isError && blocked.text.includes("belongs to Bob"), blocked.text);
check("blocked save changed nothing", main("sections/02-middle.qmd") === "## Middle\n");

const saved = await call("secret-r", "save_section", {
  section: "01-opening.qmd",
  content: "## Hello — again ⏱\n",
  version,
  summary: "Retitle",
});
check("owner can save", !saved.isError && main("sections/01-opening.qmd") === "## Hello — again ⏱\n", saved.text);
check("commit is attributed to the presenter", authors.at(-1).name === "Alice (via Claude)" && authors.at(-1).email.endsWith(".invalid"));

const stale = await call("secret-r", "save_section", { section: "01-opening", content: "## Clobber\n", version, summary: "old" });
check("stale version is refused", stale.isError && stale.text.includes("changed since you read it"), stale.text);
check("stale save changed nothing", main("sections/01-opening.qmd") === "## Hello — again ⏱\n");

const empty = await call("secret-r", "save_section", { section: "01-opening", content: "  ", version: "v", summary: "s" });
check("empty save is refused", empty.isError);

const after = await call("secret-r", "get_started");
check("previews flagged stale after a save", after.text.includes("earlier save"), after.text);

const sug = await call("secret-j", "suggest_change", { section: "01-opening", note: "Shorter title?", proposed_content: "## Hi\n" });
const sugId = sug.text.match(/saved as (\S+)\./)[1];
check("suggestion is stored", repo.branches.main.has(`suggestions/${sugId}.md`), sug.text);
const listed = await call("secret-r", "list_suggestions");
check("owner sees the suggestion", listed.text.includes(sugId), listed.text);
const full = await call("secret-r", "list_suggestions", { id: sugId });
check("suggestion can be read in full", full.text.includes("Shorter title?") && full.text.includes("## Hi"));
const noOutcome = await call("secret-r", "resolve_suggestion", { id: sugId });
check("closing a suggestion needs an outcome", noOutcome.isError && repo.branches.main.has(`suggestions/${sugId}.md`), noOutcome.text);
const resolved = await call("secret-r", "resolve_suggestion", { id: sugId, outcome: "declined" });
check("owner can resolve it", !resolved.isError && !repo.branches.main.has(`suggestions/${sugId}.md`), resolved.text);

const sug2 = await call("secret-r", "suggest_change", { section: "02-middle", note: "n" });
const sug2Id = sug2.text.match(/saved as (\S+)\./)[1];
await call("secret-r", "suggest_change", { section: "01-opening", note: "note to self" });
const own = (await call("secret-r", "list_suggestions")).text.match(/\S+-01-opening-from-alice/)[0];
const notYours = await call("secret-j", "resolve_suggestion", { id: own, outcome: "applied" });
check("a bystander cannot resolve a suggestion", notYours.isError, notYours.text);
check("section owner can resolve a suggestion made to them", !(await call("secret-j", "resolve_suggestion", { id: sug2Id, outcome: "applied" })).isError);

const added = await call("secret-j", "add_section", { name: "015 Demo!", title: "Demo", content: "## Demo\n", after: "01-opening" });
const deckNow = JSON.parse(main("deck.json"));
check("add_section creates the file", !added.isError && main("sections/015-demo.qmd") === "## Demo\n", added.text);
check(
  "add_section orders deck.json",
  deckNow.sections.map((s) => s.file).join() === "sections/01-opening.qmd,sections/015-demo.qmd,sections/02-middle.qmd"
);
check("new section belongs to its creator", deckNow.sections[1].owner === "bob");
const idx = main("index.qmd");
check(
  "add_section rewires the Quarto includes in order",
  idx.indexOf("01-opening") < idx.indexOf("015-demo") && idx.indexOf("015-demo") < idx.indexOf("02-middle") && idx.includes("## Appendix") && idx.indexOf("02-middle") < idx.indexOf("## Appendix") && idx.includes('title: "T"'),
  idx
);
const dup = await call("secret-j", "add_section", { name: "015-demo", title: "Demo", content: "## Demo\n" });
check("duplicate section name is refused", dup.isError);

const slides = await call("secret-j", "list_slides");
check("list_slides lists the manifest", slides.text.includes("2. [01-opening] Hello"), slides.text);
const view = await call("secret-j", "view_slides", { section: "01-opening" });
const imgs = view.content.filter((c) => c.type === "image");
check("view_slides returns the section's picture", imgs.length === 1 && imgs[0].data === "SU1HMg==" && imgs[0].mimeType === "image/jpeg");
const viewN = await call("secret-j", "view_slides", { slides: [1, 3] });
check("view_slides by number", viewN.content.filter((c) => c.type === "image").length === 2);
check("view_slides needs a target", (await call("secret-j", "view_slides", {})).isError);

check("list_images lists files", (await call("secret-j", "list_images")).text === "images/cat.png");
check("unknown section gives a helpful error", (await call("secret-j", "read_section", { section: "zz" })).text.includes("Sections are:"));

const unknown = await (await rpc("secret-r", "tools/call", { name: "nope" })).json();
check("unknown tool is an RPC error", unknown.error && unknown.error.code === -32602);
const noMethod = await (await rpc("secret-r", "resources/list")).json();
check("unknown method is an RPC error", noMethod.error && noMethod.error.code === -32601);

// ---- images ----
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const put = (link, body, method = "PUT") => worker.fetch(new Request(link, { method, body }), env);

const up = await call("secret-j", "upload_image", { filename: "Westlaw Results!.PNG" });
const link = up.text.match(/"(https:\/\/x\.test\/upload\/[^"]+)"/)?.[1];
check("upload_image returns a curl command with a link on this host", !up.isError && link && up.text.includes("curl") && up.text.includes("images/westlaw-results.png"), up.text);
check("upload_image refuses a non-image name", (await call("secret-j", "upload_image", { filename: "notes.pdf" })).isError);
check("upload_image refuses an existing name", (await call("secret-j", "upload_image", { filename: "cat.png" })).isError);

check("upload link refuses GET", (await worker.fetch(new Request(link), env)).status === 405);
check("upload refuses bytes that are not the named type", (await put(link, new TextEncoder().encode("hello"))).status === 415);
check("upload refuses an empty body", (await put(link, new Uint8Array())).status === 400);
const okUp = await put(link, PNG);
check("upload stores the image", okUp.status === 201 && repo.branches.main.get("images/westlaw-results.png") === btoa(String.fromCharCode(...PNG)), await okUp.text());
check("uploaded image is attributed to the presenter", authors.at(-1).name === "Bob (via Claude)");
check("a second upload to the same name is refused", (await put(link, PNG)).status === 409);
check("uploaded image shows in list_images", (await call("secret-j", "list_images")).text.includes("images/westlaw-results.png"));

const [body, sig] = link.split("/upload/")[1].split(".");
const forged = btoa(JSON.stringify({ u: "alice", f: "images/x.png", e: Date.now() + 1e6 })).replace(/=+$/, "");
check("a forged link is refused", (await put(`https://x.test/upload/${forged}.${sig}`, PNG)).status === 403);
check("garbage link is refused", (await put("https://x.test/upload/nope", PNG)).status === 403);
const late = await call("secret-r", "upload_image", { filename: "late.png" });
const lateLink = late.text.match(/"(https:[^"]+)"/)[1];
const realNow = Date.now;
Date.now = () => realNow() + 31 * 60000;
const expired = await put(lateLink, PNG);
Date.now = realNow;
check("an expired link is refused", expired.status === 403 && (await expired.text()).includes("expired"));
const savedUsers = env.USERS;
env.USERS = JSON.stringify({ "secret-j": "bob" });
check("a link stops working when its presenter is removed", (await put(lateLink, PNG)).status === 403);
env.USERS = savedUsers;

// ---- theme ----
const THEME = "/*-- scss:defaults --*/\n$body-bg: #fdfaf3;\n";
check("read_theme says there is no theme yet", (await call("secret-r", "read_theme")).text.includes("theme.scss does not exist yet"));
check("save_theme requires a Quarto section marker", (await call("secret-r", "save_theme", { content: "$x: 1;", summary: "s" })).isError);
const noReveal = await call("secret-r", "save_theme", { content: THEME, summary: "s" });
check("save_theme explains when the header has no reveal.js settings", noReveal.isError && noReveal.text.includes("reveal.js settings"), noReveal.text);
check("failed theme save wrote nothing", !repo.branches.main.has("theme.scss"));

repo.branches.main.set("index.qmd", enc(main("index.qmd").replace('title: "T"\n', 'title: "T"\nformat:\n  revealjs:\n    width: 1280\n    slide-number: true\n')));
const made = await call("secret-r", "save_theme", { content: THEME, summary: "Warm background" });
check("save_theme creates the theme", !made.isError && main("theme.scss") === THEME, made.text);
check(
  "save_theme switches the theme on in the header",
  main("index.qmd").includes("  revealjs:\n    theme: [default, theme.scss]\n    width: 1280") && main("index.qmd").includes("{{< include sections/01-opening.qmd >}}"),
  main("index.qmd")
);
check("creating again without a version is refused", (await call("secret-j", "save_theme", { content: THEME, summary: "s" })).isError);
const tv = (await call("secret-j", "read_theme")).text.match(/Version: (\S+)/)[1];
const indexBefore = main("index.qmd");
const edited = await call("secret-j", "save_theme", { content: THEME + "$body-color: #222;\n", version: tv, summary: "Darker text" });
check("theme can be edited with its version", !edited.isError && main("theme.scss").includes("#222"), edited.text);
check("header is left alone once the theme is on", main("index.qmd") === indexBefore);
check("stale theme version is refused", (await call("secret-j", "save_theme", { content: THEME, version: tv, summary: "s" })).isError);

repo.branches.main.set("index.qmd", enc(indexBefore.replace("    theme: [default, theme.scss]\n", "    theme: dark   # built-in\n")));
const tv2 = (await call("secret-r", "read_theme")).text.match(/Version: (\S+)/)[1];
await call("secret-r", "save_theme", { content: THEME, version: tv2, summary: "Back to warm" });
check("an existing built-in theme is kept and the file added after it", main("index.qmd").includes("    theme: [dark, theme.scss]\n"), main("index.qmd"));

repo.branches.main.set("index.qmd", enc(indexBefore.replace(/format:\n  revealjs:\n    theme: \[default, theme.scss\]\n    width: 1280\n    slide-number: true\n/, "format: revealjs\n")));
const tv3 = (await call("secret-r", "read_theme")).text.match(/Version: (\S+)/)[1];
await call("secret-r", "save_theme", { content: THEME + "\n", version: tv3, summary: "s" });
check("a one-line format setting is expanded to hold the theme", main("index.qmd").includes("format:\n  revealjs:\n    theme: [default, theme.scss]\n---"), main("index.qmd"));

// ---- theme library (clean-revealjs, themes/ folder) ----
const CLEAN = "_extensions/grantmcdermott/clean/clean.scss";
const deckT = JSON.parse(main("deck.json"));
deckT.theme = "themes/modernist.scss";
repo.branches.main.set("deck.json", enc(JSON.stringify(deckT)));
for (const t of ["base", "modernist", "swiss"]) repo.branches.main.set(`themes/${t}.scss`, enc(`/*-- scss:defaults --*/\n// ${t}\n`));
repo.branches.main.set("themes/_notes.scss", enc("/*-- scss:defaults --*/\n"));
const libHeader = `---\ntitle: "T"\nformat:\n  clean-revealjs:\n    theme: [default, ${CLEAN}, themes/base.scss, themes/modernist.scss]\n    width: 1280\n---\n\n{{< include sections/01-opening.qmd >}}\n`;
repo.branches.main.set("index.qmd", enc(libHeader));

const rt = await call("secret-r", "read_theme");
check("read_theme names the current theme and lists switchable ones", rt.text.includes("Current theme: themes/modernist.scss") && /Themes available: (modernist, swiss|swiss, modernist)\n/.test(rt.text) && rt.text.includes("// modernist"), rt.text);
check("read_theme can read base", (await call("secret-r", "read_theme", { name: "base" })).text.includes("// base"));
check("read_theme on a missing theme is an error", (await call("secret-r", "read_theme", { name: "nope" })).isError);

const sw = await call("secret-r", "use_theme", { name: "Swiss" });
check("use_theme swaps the style file in a clean-revealjs header", !sw.isError && main("index.qmd").includes(`theme: [default, ${CLEAN}, themes/base.scss, themes/swiss.scss]`), main("index.qmd") + sw.text);
check("use_theme records the theme in deck.json", JSON.parse(main("deck.json")).theme === "themes/swiss.scss");
check("use_theme on the current theme changes nothing", (await call("secret-r", "use_theme", { name: "swiss" })).text.includes("already uses"));
check("use_theme on a missing theme is an error", (await call("secret-r", "use_theme", { name: "nope" })).isError);

const hb = await call("secret-j", "save_theme", { name: "Harbor", content: "/*-- scss:defaults --*/\n$t-accent: #0a5;\n", summary: "New harbor theme" });
check("save_theme with a new name creates it and switches to it", !hb.isError && main("themes/harbor.scss").includes("#0a5") && main("index.qmd").includes("themes/base.scss, themes/harbor.scss]") && !main("index.qmd").includes("swiss"), hb.text + main("index.qmd"));
check("save_theme refuses to overwrite a named theme without its version", (await call("secret-j", "save_theme", { name: "swiss", content: "/*-- scss:rules --*/\n", summary: "s" })).isError);
const swv = (await call("secret-j", "read_theme", { name: "swiss" })).text.match(/Version: (\S+)/)[1];
await call("secret-j", "save_theme", { name: "swiss", content: "/*-- scss:rules --*/\n// edited\n", version: swv, summary: "s" });
check("editing another theme by name also switches to it", main("themes/swiss.scss").includes("edited") && main("index.qmd").includes("themes/swiss.scss]"));

const ut = await call("secret-r", "upload_theme", { name: "Uploaded One" });
const utLink = ut.text.match(/"(https:[^"]+)"/)?.[1];
check("upload_theme returns a link for themes/<name>.scss", !ut.isError && utLink && ut.text.includes("themes/uploaded-one.scss"), ut.text);
check("upload_theme refuses an existing name", (await call("secret-r", "upload_theme", { name: "swiss" })).isError);
check("an uploaded .scss without a Quarto marker is refused", (await put(utLink, new TextEncoder().encode("$x: 1;"))).status === 415);
check("an uploaded .scss that is not text is refused", (await put(utLink, new Uint8Array([0xff, 0xfe, 0x00, 0xc3]))).status === 415);
const utOk = await put(utLink, new TextEncoder().encode("/*-- scss:defaults --*/\n$t-accent: red;\n"));
check("a valid theme upload is stored", utOk.status === 201 && main("themes/uploaded-one.scss").includes("red") && (await utOk.text()).includes("use_theme"));
check("an uploaded theme can be switched to", !(await call("secret-r", "use_theme", { name: "uploaded-one" })).isError && main("index.qmd").includes("themes/uploaded-one.scss]"));
check("an image link cannot be used to upload a theme", (await put(lateLink.replace(/\/upload\/.*/, "/upload/") + "x", PNG)).status === 403);

// ---- deck viewing link ----
const gs = await call("secret-j", "get_started");
const viewLink = gs.text.match(/(https:\/\/x\.test\/deck\/[^\s#]+)/)?.[1];
check("get_started includes a deck link", !!viewLink, gs.text);
check("the deck link does not reveal the connector secret", !viewLink.includes("secret-j"));
const noDeck = await worker.fetch(new Request(viewLink), env);
check("deck link explains when no deck is built yet", noDeck.status === 404 && (await noDeck.text()).includes("No preview yet"));
repo.branches.previews.set("deck.html", enc("<html><body>THE DECK ⏱</body></html>"));
const shown = await worker.fetch(new Request(viewLink), env);
check("deck link serves the rendered deck as HTML", shown.status === 200 && shown.headers.get("Content-Type").startsWith("text/html") && (await shown.text()).includes("THE DECK ⏱"));
check("deck link is not cached", shown.headers.get("Cache-Control") === "no-store");
check("a tampered deck link is refused", (await worker.fetch(new Request(viewLink.slice(0, -2) + "xx"), env)).status === 403);
const noHandout = await worker.fetch(new Request(`${viewLink}/handout.pdf`), env);
check("handout link explains when no handout is built yet", noHandout.status === 404 && (await noHandout.text()).includes("No handout yet"));
repo.branches.previews.set("handout.html", enc("<html><body>THE HANDOUT</body></html>"));
repo.branches.previews.set("handout.pdf", enc("%PDF-1.7 THE HANDOUT PDF"));
const hHtml = await worker.fetch(new Request(`${viewLink}/handout.html`), env);
check("deck link serves the handout page", hHtml.status === 200 && hHtml.headers.get("Content-Type").startsWith("text/html") && (await hHtml.text()).includes("THE HANDOUT"));
const hPdf = await worker.fetch(new Request(`${viewLink}/handout.pdf`), env);
check("deck link serves the handout PDF as a PDF", hPdf.status === 200 && hPdf.headers.get("Content-Type") === "application/pdf" && (await hPdf.text()).includes("THE HANDOUT PDF"));
check("a tampered handout link is refused", (await worker.fetch(new Request(viewLink.slice(0, -2) + "xx/handout.pdf"), env)).status === 403);
check("the deck link serves no other file from the previews branch", (await worker.fetch(new Request(`${viewLink}/manifest.json`), env)).status === 404);
check("the deck link cannot climb out of the deck folder", (await worker.fetch(new Request(`${viewLink}/..%2Fhandout.pdf`), env)).status === 404);
const dlH = await call("secret-j", "deck_link");
check("deck_link offers the handout page and PDF", dlH.text.includes(`${viewLink}/handout.html`) && dlH.text.includes(`${viewLink}/handout.pdf`), dlH.text);
check("an upload link cannot view the deck", (await worker.fetch(new Request(lateLink.replace("/upload/", "/deck/")), env)).status === 403);
const viewToken = viewLink.split("/deck/")[1];
check("a deck link cannot be used to upload", (await put(`https://x.test/upload/${viewToken}`, PNG)).status === 403);
check("deck link refuses POST", (await worker.fetch(new Request(viewLink, { method: "POST", body: "x" }), env)).status === 405);
const dl = await call("secret-j", "deck_link", { section: "02-middle" });
check("deck_link opens at the section's first slide", dl.text.includes(viewLink + "#/2/1"), dl.text);
check("deck_link without a section opens at the start", (await call("secret-j", "deck_link")).text.startsWith(viewLink + "\n"));
const rs = await call("secret-r", "read_section", { section: "01-opening" });
const sv = await call("secret-r", "save_section", { section: "01-opening", content: "## Hi again\n", version: rs.text.match(/Version: (\S+)/)[1], summary: "s" });
check("save_section hands back a link opened at that section", sv.text.includes("/deck/") && sv.text.includes("#/1/0"), sv.text);
env.USERS = JSON.stringify({ "secret-r": "alice" });
check("a deck link stops working when its presenter is removed", (await worker.fetch(new Request(viewLink), env)).status === 403);
env.USERS = savedUsers;

// ---- deck folders: one repo, many decks ----
const V = "2027-04-spring-talk";
const A = "2027-09-fall-talk";
const SECRETS = ["SPRING PRIVATE NOTE", "META SECRET", "FALL SECRET DRAFT", "FALL RULES", "STRAY FILE", "Rule one"];
const leaks = (text) => SECRETS.filter((s) => text.includes(s));
const VDECK = {
  title: "Spring",
  format: "quarto",
  entry: "index.qmd",
  theme: "themes/modernist.scss",
  people: { alice: { name: "Alice" }, bob: { name: "Bob" } },
  sections: [
    { file: "sections/01-opening.qmd", title: "Opening", owner: "alice" },
    { file: "sections/02-middle.qmd", title: "Middle", owner: "bob" },
  ],
};
const VINDEX = `---\ntitle: "V"\nformat:\n  clean-revealjs:\n    theme: [default, themes/base.scss, themes/modernist.scss]\n---\n\n{{< include sections/01-opening.qmd >}}\n\n{{< include sections/02-middle.qmd >}}\n`;
const ADECK = { title: "Fall", format: "quarto", people: { alice: { name: "Alice" } }, sections: [{ file: "sections/01-solo.qmd", title: "Solo", owner: "alice" }] };
for (const [path, text] of [
  [`${V}/deck.json`, JSON.stringify(VDECK)],
  [`${V}/index.qmd`, VINDEX],
  [`${V}/HOUSE-RULES.md`, "SPRING RULES"],
  [`${V}/sections/01-opening.qmd`, "## V hello\n"],
  [`${V}/sections/02-middle.qmd`, "## V middle\n"],
  [`${V}/themes/base.scss`, "/*-- scss:defaults --*/\n// v base\n"],
  [`${V}/themes/modernist.scss`, "/*-- scss:defaults --*/\n// v modernist\n"],
  [`${V}/notes/private.md`, "SPRING PRIVATE NOTE"],
  [`${A}/deck.json`, JSON.stringify(ADECK)],
  [`${A}/index.qmd`, "---\ntitle: A\n---\n\n{{< include sections/01-solo.qmd >}}\n"],
  [`${A}/HOUSE-RULES.md`, "FALL RULES"],
  [`${A}/sections/01-solo.qmd`, "FALL SECRET DRAFT"],
  ["_Meta/catalog.md", "META SECRET"],
  ["_Meta/deck.json", JSON.stringify(ADECK)],
  ["stray/notes.txt", "STRAY FILE"],
]) {
  repo.branches.main.set(path, enc(text));
}
repo.branches.main.set(`${V}/images/v.png`, "AAAA");
touched.push({ sha: "vbuilt", paths: [`${V}/deck.json`] }, { sha: "abuilt", paths: [`${A}/deck.json`] });
const VMANIFEST = {
  commit: "vbuilt",
  built_at: "2026-12-07T00:00:00Z",
  slides: [
    { n: 1, section: "title", title: "V", file: "slide-001.jpg", h: 0, v: 0 },
    { n: 2, section: "01-opening", title: "V hello", file: "slide-002.jpg", h: 1, v: 0 },
    { n: 3, section: "02-middle", title: "V middle", file: "slide-003.jpg", h: 2, v: 0 },
  ],
};
repo.branches.previews.set(`${V}/manifest.json`, enc(JSON.stringify(VMANIFEST)));
repo.branches.previews.set(`${V}/slide-002.jpg`, "VklNRzI=");
repo.branches.previews.set(`${V}/deck.html`, enc("<html>SPRING DECK</html>"));
repo.branches.previews.set(`${A}/deck.html`, enc("<html>FALL DECK</html>"));
repo.branches.previews.set(`${A}/manifest.json`, enc(JSON.stringify({ ...VMANIFEST, commit: "abuilt" })));

const FOLDER_USERS = {
  "secret-r": "alice",
  "secret-j": "bob",
  "secret-o": { person: "alice", decks: ["*"] },
  "secret-jv": { person: "bob", decks: [V] },
  "secret-none": { person: "bob" },
};
env.USERS = JSON.stringify(FOLDER_USERS);
const writesBefore = writes.length;
const status = async (path) => (await worker.fetch(new Request(`https://x.test${path}`, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) }), env)).status;

check("old-form USERS entries still open the root deck", (await status("/mcp/secret-r")) === 200 && (await call("secret-r", "get_started")).text.includes("Rule one"));
check("a deck-folder URL opens that deck", (await status(`/mcp/secret-jv/${V}`)) === 200);
const vStart = await call(`secret-jv/${V}`, "get_started");
check(
  "get_started reads the folder's deck.json and house rules",
  vStart.text.includes("Deck: Spring") && vStart.text.includes("SPRING RULES") && vStart.text.includes("You are working for: Bob") && /02-middle.*you can save/.test(vStart.text),
  vStart.text
);
check("get_started in a folder shows nothing from other decks or the root", leaks(vStart.text).length === 0, leaks(vStart.text).join());
check("a folder deck's previews are read from its folder on the previews branch", vStart.text.includes("Slide pictures are current"), vStart.text);
check("a person with deck folders gets their talks, not the root deck, at their one link", !(await call("secret-jv", "get_started")).text.includes("Rule one"));
check("a person cannot open a deck not in their list", (await status(`/mcp/secret-jv/${A}`)) === 404);
check("an old-form entry cannot open deck folders", (await status(`/mcp/secret-j/${V}`)) === 404);
check("an entry with no decks list opens nothing", (await status(`/mcp/secret-none/${V}`)) === 404 && (await status("/mcp/secret-none")) === 404);
check('"*" opens every deck folder', (await status(`/mcp/secret-o/${V}`)) === 200 && (await status(`/mcp/secret-o/${A}`)) === 200);
check('"*" does not open a folder without a deck.json', (await status("/mcp/secret-o/stray")) === 404 && (await status("/mcp/secret-o/no-such-deck")) === 404);
check('"*" never opens the root deck through the one link', !(await call("secret-o", "get_started")).text.includes("Rule one") && (await call("secret-o", "read_section", { talk: "", section: "01-opening" })).isError);
check('"*" never opens _Meta, even with a deck.json in it', (await status("/mcp/secret-o/_Meta")) === 404);

// Deck names in the URL: every one of these must be refused, whoever asks.
const BAD_DECKS = [
  "..", "%2e%2e", "%2E%2E", ".%2e", "%252e%252e", "_Meta", "%5FMeta", ".github", ".git", "a%2Fb",
  `${V}%2F..%2F_Meta`, "%2e%2e%2f_Meta", "..%5C_Meta", "%5C_Meta", "%00", "a%00b", "%E0%A4%A", `${V}/sections`,
  `${V}/%2e%2e/_Meta`, "-x", "a..b", "x".repeat(101),
];
// "<talk>/.." is resolved by URL parsing to the person's own one link, which
// they may use anyway; it must land there and open nothing outside their talks.
{
  const res = await worker.fetch(new Request(`https://x.test/mcp/secret-o/${V}/..`, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_started", arguments: {} } }) }), env);
  const t = (await res.json()).result.content[0].text;
  check('"<talk>/.." lands on the person\'s own talk list, not the root deck', t.includes("Talks you can open") && !t.includes("Rule one") && !leaks(t).length, t);
}
const badDeckStatus = await Promise.all(BAD_DECKS.map((d) => status(`/mcp/secret-o/${d}`)));
check(
  "deck folder names that could escape or reach private folders are refused (" + BAD_DECKS.length + " cases)",
  badDeckStatus.every((s) => s === 404),
  BAD_DECKS.map((d, i) => `${d} -> ${badDeckStatus[i]}`).join("\n")
);

// File names from tool arguments: try to climb out of the deck folder.
const TRAVERSALS = [
  "../notes/private", "../../_Meta/catalog", "..%2F..%2F_Meta%2Fcatalog", "%2e%2e/%2e%2e/_Meta/catalog",
  "%252e%252e/_Meta/catalog", "/_Meta/catalog", "x/../../../_Meta/catalog", "..\\..\\_Meta\\catalog",
  "....//....//_Meta/catalog", `../../${A}/sections/01-solo`, "..", "notes/private", "../suggestions/../notes/private",
];
const J = `secret-jv/${V}`;
for (const t of TRAVERSALS) {
  const outs = [
    await call(J, "list_suggestions", { id: t }),
    await call(J, "resolve_suggestion", { id: t, outcome: "declined" }),
    await call(J, "read_section", { section: t }),
    await call(J, "read_theme", { name: t }),
    await call(J, "use_theme", { name: t }),
    await call(J, "view_slides", { section: t }),
    await call(J, "deck_link", { section: t }),
  ];
  check(`path attack refused and nothing leaked: ${t}`, outs.every((o) => o.isError) && outs.every((o) => !leaks(o.text).length), outs.map((o) => o.text).join("\n---\n"));
}
const rootTrav = await call("secret-r", "list_suggestions", { id: `../${V}/notes/private` });
check("the root deck refuses suggestion ids that climb out of suggestions/ (this used to work)", rootTrav.isError && !leaks(rootTrav.text).length, rootTrav.text);
check("private files are untouched after the attacks", main("_Meta/catalog.md") === "META SECRET" && main(`${V}/notes/private.md`) === "SPRING PRIVATE NOTE");

// Names that are cleaned into the deck rather than refused.
const evilSection = await call(J, "add_section", { name: "../../_Meta/evil", title: "Evil", content: "## E\n" });
check("add_section with a path in the name stays in the deck's sections folder", !evilSection.isError && repo.branches.main.has(`${V}/sections/meta-evil.qmd`), evilSection.text);
check(
  "add_section in a folder rewires the folder's index.qmd with deck-relative includes",
  main(`${V}/index.qmd`).includes("{{< include sections/meta-evil.qmd >}}") && !main(`${V}/index.qmd`).includes(V) && JSON.parse(main(`${V}/deck.json`)).sections.length === 3,
  main(`${V}/index.qmd`)
);
const evilImg = await call(J, "upload_image", { filename: "../../_Meta/x.png" });
const evilImgLink = evilImg.text.match(/"(https:[^"]+)"/)[1];
check("upload_image with a path in the name stays in the deck's images folder", evilImg.text.includes("images/x.png"));
check("an upload link writes into its own deck folder", (await put(evilImgLink, PNG)).status === 201 && repo.branches.main.has(`${V}/images/x.png`) && !repo.branches.main.has("_Meta/x.png"));
const evilTheme = await call(J, "save_theme", { name: "../../_Meta/evil", content: "/*-- scss:defaults --*/\n", summary: "s" });
check("save_theme with a path in the name stays in the deck's theme folder", !evilTheme.isError && repo.branches.main.has(`${V}/themes/evil.scss`), evilTheme.text);
check("list_images in a folder lists only that deck's images", (await call(J, "list_images")).text === "images/v.png\nimages/x.png");

// deck.json itself pointing outside the folder (an owner's mistake) is refused too.
const vDeckNow = main(`${V}/deck.json`);
repo.branches.main.set(`${V}/deck.json`, enc(JSON.stringify({ ...VDECK, theme: "../_Meta/t.scss", sections: [{ file: "../_Meta/catalog.md", title: "x", owner: "bob" }] })));
const tamperedRead = await call(J, "read_section", { section: "catalog" });
check("a deck.json section path outside the folder is refused", tamperedRead.isError && !leaks(tamperedRead.text).length, tamperedRead.text);
const tamperedTheme = await call(J, "read_theme");
check("a deck.json theme path outside the folder is refused", tamperedTheme.isError && !leaks(tamperedTheme.text).length, tamperedTheme.text);
const tamperedSave = await call(J, "save_section", { section: "catalog", content: "x", version: "v", summary: "s" });
check("saving through a deck.json path outside the folder is refused", tamperedSave.isError && main("_Meta/catalog.md") === "META SECRET");
repo.branches.main.set(`${V}/deck.json`, enc(vDeckNow));

// Suggestions, saves and previews per deck.
const vs = await call(J, "suggest_change", { section: "01-opening", note: "V note" });
const vsId = vs.text.match(/saved as (\S+)\./)[1];
check("suggestions are stored in the deck folder", repo.branches.main.has(`${V}/suggestions/${vsId}.md`) && !repo.branches.main.has(`suggestions/${vsId}.md`));
check("a folder deck's suggestions are not listed in the root deck", !(await call("secret-r", "list_suggestions")).text.includes(vsId));
check("the suggestion author can resolve it in the folder", !(await call(J, "resolve_suggestion", { id: vsId, outcome: "declined" })).isError && !repo.branches.main.has(`${V}/suggestions/${vsId}.md`));

const vImgs = (await call(J, "view_slides", { section: "01-opening" })).content.filter((c) => c.type === "image");
check("view_slides reads pictures from the deck's folder on the previews branch", vImgs.length === 1 && vImgs[0].data === "VklNRzI=");
check("a folder deck's previews go stale only when its own folder changes", (await call(J, "get_started")).text.includes("earlier save"));
repo.branches.previews.set(`${V}/manifest.json`, enc(JSON.stringify({ ...VMANIFEST, commit: touched.findLast((t) => t.paths.some((p) => p.startsWith(V + "/"))).sha })));
check("…and are current again once rebuilt", (await call(J, "get_started")).text.includes("Slide pictures are current"));
const O = `secret-o/${A}`;
const ar = await call(O, "read_section", { section: "01-solo" });
const as = await call(O, "save_section", { section: "01-solo", content: "## Solo\n", version: ar.text.match(/Version: (\S+)/)[1], summary: "s" });
check("the owner can save in another deck folder", !as.isError && main(`${A}/sections/01-solo.qmd`) === "## Solo\n", as.text);
check("a save in one deck does not mark another deck's previews stale", (await call(J, "get_started")).text.includes("Slide pictures are current"));
check("every write landed inside a deck folder the writer could open", writes.slice(writesBefore).every((p) => p.startsWith(V + "/") || p.startsWith(A + "/")), writes.slice(writesBefore).join("\n"));

// Signed links carry the deck folder.
const vLink = (await call(J, "deck_link")).text.match(/(https:\/\/x\.test\/deck\/[^\s#]+)/)[1];
const vShown = await worker.fetch(new Request(vLink), env);
check("a folder deck link serves that folder's deck.html", vShown.status === 200 && (await vShown.text()).includes("SPRING DECK"));
repo.branches.previews.set(`${V}/handout.pdf`, enc("%PDF SPRING HANDOUT"));
repo.branches.previews.set(`${A}/handout.pdf`, enc("%PDF FALL HANDOUT"));
const vHandout = await (await worker.fetch(new Request(`${vLink}/handout.pdf`), env)).text();
check("a folder deck link serves that folder's handout, not another deck's", vHandout.includes("SPRING HANDOUT") && !vHandout.includes("FALL"));
const [vBody, vSig] = vLink.split("/deck/")[1].split(".");
const vClaim = JSON.parse(dec(vBody.replace(/-/g, "+").replace(/_/g, "/")));
check("the deck link names its folder", vClaim.d === V);
const reb64 = (o) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
for (const d of [A, undefined, "_Meta", "../_Meta", `${V}/../_Meta`]) {
  const forgedLink = `https://x.test/deck/${reb64({ ...vClaim, d })}.${vSig}`;
  check(`a deck link edited to point at ${d ?? "the root"} is refused`, (await worker.fetch(new Request(forgedLink), env)).status === 403);
}
const aLink = (await call(O, "deck_link")).text.match(/(https:\/\/x\.test\/deck\/[^\s#]+)/)[1];
check("the owner's link for another deck shows that deck", (await (await worker.fetch(new Request(aLink), env)).text()).includes("FALL DECK"));
const rootLink = (await call("secret-r", "deck_link")).text.match(/(https:\/\/x\.test\/deck\/[^\s#]+)/)[1];
check("a root deck link has no folder and still serves the root deck", !JSON.parse(dec(rootLink.split("/deck/")[1].split(".")[0].replace(/-/g, "+").replace(/_/g, "/"))).d && (await (await worker.fetch(new Request(rootLink), env)).text()).includes("THE DECK"));
const lateV = (await call(J, "upload_image", { filename: "later.png" })).text.match(/"(https:[^"]+)"/)[1];
const [uBody, uSig] = lateV.split("/upload/")[1].split(".");
const uClaim = JSON.parse(dec(uBody.replace(/-/g, "+").replace(/_/g, "/")));
check("an upload link names its folder", uClaim.d === V && uClaim.f === "images/later.png");
check("an upload link edited to another deck is refused", (await put(`https://x.test/upload/${reb64({ ...uClaim, d: A })}.${uSig}`, PNG)).status === 403);
env.USERS = JSON.stringify({ ...FOLDER_USERS, "secret-jv": { person: "bob", decks: [A] } });
check("a deck link stops working when the deck is taken off the person's list", (await worker.fetch(new Request(vLink), env)).status === 403);
check("an upload link stops working when the deck is taken off the person's list", (await put(lateV, PNG)).status === 403 && !repo.branches.main.has(`${V}/images/later.png`));
env.USERS = JSON.stringify(FOLDER_USERS);
repo.branches.main.delete(`${A}/deck.json`);
check('a "*" link stops working when its folder is no longer a deck', (await worker.fetch(new Request(aLink), env)).status === 403);
repo.branches.main.set(`${A}/deck.json`, enc(JSON.stringify(ADECK)));

// ---- one link per person: every talk they may open ----
{
  const tl = (await (await rpc("secret-o", "tools/list")).json()).result.tools;
  const byName = Object.fromEntries(tl.map((t) => [t.name, t]));
  check("the one link offers list_talks and new_talk", !!byName.list_talks && !!byName.new_talk);
  check(
    "on the one link every deck tool requires talk, except get_started",
    tl.filter((t) => !["list_talks", "new_talk", "get_started"].includes(t.name)).every((t) => t.inputSchema.required.includes("talk") && t.inputSchema.properties.talk) &&
      !byName.get_started.inputSchema.required.includes("talk"),
    JSON.stringify(tl.map((t) => [t.name, t.inputSchema.required]))
  );
  const initT = await (await rpc("secret-o", "initialize", { protocolVersion: "2025-06-18" })).json();
  check("the one link explains talks in its instructions", initT.result.instructions.includes("one deck per talk"));

  const gsAll = await call("secret-o", "get_started");
  check("get_started without a talk lists the talks with titles", gsAll.text.includes(`${V} — "Spring"`) && gsAll.text.includes(`${A} — "Fall"`), gsAll.text);
  check("the talk list never includes _ folders or folders without a deck.json", !gsAll.text.includes("_Meta") && !gsAll.text.includes("stray"), gsAll.text);
  const gsV = await call("secret-o", "get_started", { talk: V });
  check("get_started with a talk opens that talk", gsV.text.includes("Deck: Spring") && gsV.text.includes("SPRING RULES"), gsV.text);
  const noTalk = await call("secret-o", "read_section", { section: "01-opening" });
  check("a deck tool without a talk asks which, listing them", noTalk.isError && noTalk.text.includes("Say which talk") && noTalk.text.includes(V), noTalk.text);
  const rsV = await call("secret-o", "read_section", { talk: V, section: "01-opening" });
  check("deck tools work with a talk", rsV.text.includes("## V hello"), rsV.text);
  for (const t of ["_Meta", "stray", "..", `${V}/..`, "../_Meta", "no-such"]) {
    const r = await call("secret-o", "read_section", { talk: t, section: "01-opening" });
    check(`talk "${t}" is refused`, r.isError && !leaks(r.text).length, r.text);
  }
  const jvList = await call("secret-jv", "list_talks");
  check("a co-presenter's talk list shows only their talks", jvList.text.includes(V) && !jvList.text.includes(A), jvList.text);
  check("a co-presenter cannot open someone else's talk through the one link", (await call("secret-jv", "read_section", { talk: A, section: "01-solo" })).isError);
  const tLink = (await call("secret-o", "deck_link", { talk: V })).text.match(/(https:\/\/x\.test\/deck\/[^\s#]+)/)[1];
  check("a deck link made through the one link opens that talk's deck", (await (await worker.fetch(new Request(tLink), env)).text()).includes("SPRING DECK"));
  check("the old one-talk link still works alongside the one link", (await call(`secret-o/${V}`, "get_started")).text.includes("Deck: Spring"));

  // ---- new_talk ----
  const NEW = "2027-10-new-cle";
  const notOrg = await (await rpc("secret-jv", "tools/call", { name: "new_talk", arguments: { name: NEW, title: "X", start: "outline", people: [] } })).json();
  check("only the organizer can start a talk (a co-presenter isn't offered it)", notOrg.error && /Unknown tool/.test(notOrg.error.message), JSON.stringify(notOrg));
  const coList = (await (await rpc("secret-jv", "tools/list")).json()).result.tools.map((t) => t.name);
  check("a co-presenter's one link doesn't list new_talk", !coList.includes("new_talk") && coList.includes("list_talks"), JSON.stringify(coList));
  const noBase = await call("secret-o", "new_talk", { name: NEW, title: "X", start: "outline", people: [] });
  check("with several talks, new_talk asks which to copy the look from", noBase.isError && noBase.text.includes("based_on"), noBase.text);
  for (const n of ["_private", "../x", "a/b", "has space", ""]) {
    const r = await call("secret-o", "new_talk", { name: n, title: "X", start: "outline", people: [], based_on: V });
    check(`new_talk refuses the folder name "${n}"`, r.isError, r.text);
  }
  check("new_talk refuses a folder that exists", (await call("secret-o", "new_talk", { name: A, title: "X", start: "outline", people: [], based_on: V })).isError);
  check("new_talk refuses a name used by a non-deck folder", (await call("secret-o", "new_talk", { name: "stray", title: "X", start: "outline", people: [], based_on: V })).isError);

  const headBefore = repo.head;
  const nt = await call("secret-o", "new_talk", {
    name: NEW, title: "New \"CLE\"", subtitle: "Sub", date: "2027-10-01", start: "outline", based_on: V,
    people: [{ key: "carol", name: "Carol" }],
  });
  check("new_talk starts an outline-first talk", !nt.isError && nt.text.includes(`Started ${NEW}`) && nt.text.includes("Carol"), nt.text);
  check("new_talk makes one commit", repo.commits[repo.head] && repo.commits[repo.head].parents[0] === headBefore);
  const nDeck = JSON.parse(main(`${NEW}/deck.json`));
  check("the new deck.json has its title, people (including the organizer) and no sections", nDeck.title === 'New "CLE"' && nDeck.people.alice && nDeck.people.carol.name === "Carol" && nDeck.sections.length === 0, JSON.stringify(nDeck));
  const nIndex = main(`${NEW}/index.qmd`);
  check(
    "the new index.qmd keeps the base talk's format and theme, with the new title and people",
    nIndex.includes('title: "New \\"CLE\\""') && nIndex.includes('subtitle: "Sub"') && nIndex.includes('- "Carol"') && nIndex.includes("clean-revealjs:") && nIndex.includes(main(`${V}/index.qmd`).match(/theme: \[.*\]/)[0]) && !nIndex.includes("include sections"),
    nIndex
  );
  check("the outline starts as a skeleton naming the presenters", main(`${NEW}/outline.md`).includes("Running order") && main(`${NEW}/outline.md`).includes("Carol"));
  check("the base talk's themes and house rules are copied", main(`${NEW}/themes/modernist.scss`).includes("v modernist") && main(`${NEW}/HOUSE-RULES.md`) === "SPRING RULES");
  check(
    "nothing else is copied: no sections, notes or images",
    ![...repo.branches.main.keys()].some((k) => k.startsWith(`${NEW}/sections/`) || k.startsWith(`${NEW}/notes/`) || k === `${NEW}/images/v.png`)
  );
  check("the new talk appears in the organizer's list", (await call("secret-o", "list_talks")).text.includes(NEW));
  check("a co-presenter not given the talk cannot open it", (await call("secret-jv", "get_started", { talk: NEW })).isError);
  check("get_started on an outline-first talk points to the outline", (await call("secret-o", "get_started", { talk: NEW })).text.includes("read_outline"));

  // Outline editing
  const ro = await call("secret-o", "read_outline", { talk: NEW });
  const oVer = ro.text.match(/Version: (\S+)/)[1];
  check("save_outline without a version is refused when an outline exists", (await call("secret-o", "save_outline", { talk: NEW, content: "x", summary: "s" })).isError);
  check("save_outline with a stale version is refused", (await call("secret-o", "save_outline", { talk: NEW, content: "x", version: "old", summary: "s" })).isError);
  const so = await call("secret-o", "save_outline", { talk: NEW, content: "# Plan\n- part one · Carol", version: oVer, summary: "first pass" });
  check("save_outline saves with the current version", !so.isError && main(`${NEW}/outline.md`).includes("part one"), so.text);
  check("read_outline on a talk without one says so", (await call("secret-o", "read_outline", { talk: A })).text.includes("no outline yet"));
  env.USERS = JSON.stringify({ ...FOLDER_USERS, "secret-c": { person: "carol", decks: [NEW] } });
  const cRo = await call("secret-c", "read_outline", { talk: NEW });
  const cSo = await call("secret-c", "save_outline", { talk: NEW, content: "# Plan\n- part one · Carol\n- part two", version: cRo.text.match(/Version: (\S+)/)[1], summary: "adds part two" });
  check("every presenter on the talk can edit the outline", !cSo.isError && main(`${NEW}/outline.md`).includes("part two"), cSo.text);

  // From outline to deck: the first section is wired into an index.qmd with no includes.
  const as1 = await call("secret-o", "add_section", { talk: NEW, name: "01-part-one", title: "Part one", content: "## One\n", owner: "carol" });
  check("add_section can set up a section for another presenter", !as1.isError && JSON.parse(main(`${NEW}/deck.json`)).sections[0].owner === "carol", as1.text);
  check("the first section of an outline-first talk is added to index.qmd", main(`${NEW}/index.qmd`).trimEnd().endsWith("{{< include sections/01-part-one.qmd >}}"), main(`${NEW}/index.qmd`));
  check("add_section refuses an owner who isn't on the talk", (await call("secret-o", "add_section", { talk: NEW, name: "02-x", title: "X", content: "## X\n", owner: "zed" })).isError);
  check("the owner can then save it", !(await call("secret-c", "save_section", { talk: NEW, section: "01-part-one", content: "## One!\n", version: (await call("secret-c", "read_section", { talk: NEW, section: "01-part-one" })).text.match(/Version: (\S+)/)[1], summary: "s" })).isError);
  env.USERS = JSON.stringify(FOLDER_USERS);

  // A deck-first talk
  const DRAFT = "2027-11-draft";
  const badOwner = await call("secret-o", "new_talk", { name: DRAFT, title: "D", start: "deck", based_on: A, people: [], sections: [{ title: "X", owner: "nobody" }] });
  check("new_talk refuses a section owner who isn't in people", badOwner.isError, badOwner.text);
  const nd = await call("secret-o", "new_talk", {
    name: DRAFT, title: "Draft", start: "deck", based_on: A, people: [{ key: "bob", name: "Bob" }],
    sections: [{ title: "Why it matters", owner: "alice", content: "## Why\n" }, { title: "How & when", owner: "bob" }, { title: "Q and A", owner: "shared" }],
  });
  const dDeck = JSON.parse(main(`${DRAFT}/deck.json`));
  check("a deck-first talk gets its sections in order with owners", !nd.isError && dDeck.sections.map((x) => x.file).join() === "sections/01-why-it-matters.qmd,sections/02-how-when.qmd,sections/03-q-and-a.qmd" && dDeck.sections.map((x) => x.owner).join() === "alice,bob,shared", nd.text);
  check("given content is used, and a placeholder otherwise", main(`${DRAFT}/sections/01-why-it-matters.qmd`) === "## Why\n" && main(`${DRAFT}/sections/02-how-when.qmd`).includes("Placeholder: Bob"));
  check("a deck-first index.qmd includes every section", ["01-why-it-matters", "02-how-when", "03-q-and-a"].every((n) => main(`${DRAFT}/index.qmd`).includes(`include sections/${n}.qmd`)), main(`${DRAFT}/index.qmd`));
  check("a deck-first talk has no outline", !repo.branches.main.has(`${DRAFT}/outline.md`));

  // A talk can keep its outline elsewhere (deck.json "outline"), and new talks inherit that.
  repo.branches.main.set(`${A}/deck.json`, enc(JSON.stringify({ ...ADECK, outline: "notes/outline.md" })));
  repo.branches.main.set(`${A}/notes/outline.md`, enc("# FALL PLAN"));
  check("read_outline follows deck.json's outline setting", (await call("secret-o", "read_outline", { talk: A })).text.includes("FALL PLAN"));
  const nn = await call("secret-o", "new_talk", { name: "2028-01-notes-outline", title: "N", start: "outline", based_on: A, people: [] });
  check("a new talk inherits where the outline lives", !nn.isError && repo.branches.main.has("2028-01-notes-outline/notes/outline.md") && JSON.parse(main("2028-01-notes-outline/deck.json")).outline === "notes/outline.md", nn.text);
  check("but not the base talk's notes", !main("2028-01-notes-outline/notes/outline.md").includes("FALL PLAN"));
  const beforeSolo = main(`${A}/sections/01-solo.qmd`);
  const beforeRules = main(`${A}/HOUSE-RULES.md`);
  for (const bad of ["deck.json", "sections/01-solo.qmd", "HOUSE-RULES.md", "suggestions/x.md", "../_Meta/catalog.md"]) {
    repo.branches.main.set(`${A}/deck.json`, enc(JSON.stringify({ ...ADECK, outline: bad })));
    const r = await call("secret-o", "save_outline", { talk: A, content: "OVERWRITE", summary: "s" });
    check(`an outline setting of ${bad} can't be used to overwrite files`, r.isError, r.text);
  }
  check("those files are untouched", main(`${A}/sections/01-solo.qmd`) === beforeSolo && main(`${A}/HOUSE-RULES.md`) === beforeRules && main("_Meta/catalog.md") === "META SECRET" && ![...repo.branches.main.values()].some((v) => dec(v) === "OVERWRITE"));
  repo.branches.main.set(`${A}/deck.json`, enc(JSON.stringify(ADECK)));
  check("a base talk without a format block still gets a working header", main(`${DRAFT}/index.qmd`).includes("revealjs:"), main(`${DRAFT}/index.qmd`));
}
env.USERS = savedUsers;

await call("secret-r", "add_section", { name: "09-together", title: "Together", content: "## Together\n", shared: true });
const toAll = await call("secret-r", "suggest_change", { section: "09-together", note: "n" });
const toAllId = toAll.text.match(/saved as (\S+)\./)[1];
check(
  "a suggestion on a shared section is addressed to everyone",
  toAll.text.includes("Everyone on the deck will see it") && main(`suggestions/${toAllId}.md`).includes("- For: everyone (shared section)"),
  toAll.text
);

env.GITHUB_TOKEN = "wrong";
const bad = await call("secret-r", "get_started");
check("GitHub failures come back as a readable tool error", bad.isError && bad.text.includes("401"), bad.text);

// A malformed USERS secret explains itself instead of "Not found".
{
  const good = env.USERS;
  env.USERS = '{"secret-r": "alice",}';
  const bad = await worker.fetch(new Request("https://x.test/mcp/secret-r", { method: "POST", body: "{}" }), env);
  const badText = await bad.text();
  check("a USERS setting that isn't valid JSON is reported as such", bad.status === 500 && badText.includes("USERS setting is not valid JSON"), badText);
  check("that report doesn't echo the USERS contents", !badText.includes("secret-r"));
  env.USERS = good;
}

console.log(`\n${passed} checks passed`);
