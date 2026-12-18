// deck-connector: a remote MCP server that lets Claude read and edit a shared
// slide deck kept in a private GitHub repo.
//
// One file, no dependencies. Runs as a Cloudflare Worker.
//
// The repo can hold one deck at its root, or many decks, one per top-level
// folder (a folder with a deck.json, one per talk). Each person gets one private URL:
//   https://<worker>/mcp/<their secret>              (every talk they may open;
//                                                     each tool takes a talk argument)
// Older forms still work:
//   https://<worker>/mcp/<their secret>/<deck folder> (that one talk)
//   https://<worker>/mcp/<their secret>              (the deck at the repo root, for
//                                                     a person given as a plain string)
// The secret says who they are and which decks they may open; deck.json in
// the deck folder says what they own.
//
// Settings (Worker variables and secrets):
//   GITHUB_REPO   "owner/repo" of the deck(s)                   (variable)
//   GITHUB_BRANCH branch holding the deck(s), default "main"    (variable)
//   GITHUB_TOKEN  fine-grained token with Contents read/write   (secret)
//   USERS         JSON object mapping secret -> person,         (secret)
//                 for example {"k3...": "alice", "p9...": "bob"} (root deck only), or
//                 {"k3...": {"person": "alice", "decks": ["*"]},
//                  "p9...": {"person": "bob", "decks": ["2027-04-spring-talk"]}}
//                 "*" means every top-level folder with a deck.json.
//
// The GitHub token can read the whole repo, so this file is what keeps a
// presenter inside their deck folder: every path goes through deckFile().
//
// Images reach the repo without passing through Claude's output: upload_image
// returns a short-lived signed link, and Claude sends the file to it from its
// code-execution environment (PUT /upload/<token>).
//
// GET /deck/<token> shows the latest rendered deck (<deck folder>/deck.html on
// the previews branch), and /deck/<token>/handout.html and /handout.pdf the
// attendee handout. Claude hands presenters that link; it is signed,
// read-only, names its deck, and is separate from their connector secret.

const SERVER = { name: "deck-connector", version: "0.5.0" };
const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const PREVIEW_BRANCH = "previews";
const MAX_IMAGES = 6;
const UPLOAD_MINUTES = 30;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };

const INSTRUCTIONS =
  "This connector edits a slide deck that several presenters share. Call get_started first in every " +
  "conversation: it says who you are working for, which sections they own, and the house rules. " +
  "Read a section before saving it. Save only to the presenter's own or shared sections; use " +
  "suggest_change for anyone else's. After saving, slide pictures take about three minutes to rebuild. " +
  "When the presenter wants to see the deck, give them the link from deck_link; it opens the full deck in their browser.";

const TALKS_INSTRUCTIONS =
  "This connector edits slide decks that several presenters share, one deck per talk. Start with get_started: " +
  "without a talk it lists the presenter's talks; with one it says who you are working for, which sections they own, and the house rules. " +
  "Every other tool takes the talk's folder name as talk. A talk can start from an outline (read_outline, save_outline) before it has slides. " +
  "Read a section before saving it. Save only to the presenter's own or shared sections; use suggest_change for anyone else's. " +
  "After saving, slide pictures take about three minutes to rebuild. When the presenter wants to see a deck, give them the link from deck_link.";

const OUTLINE_FILE = "outline.md";

// Where a talk keeps its outline: "outline" in deck.json (such as notes/outline.md),
// else outline.md. Any presenter may save it, so it must be a Markdown file that
// isn't the house rules or a suggestion.
function outlinePath(deck) {
  const want = typeof deck.outline === "string" && deck.outline.trim() ? deck.outline.trim() : OUTLINE_FILE;
  const name = want.split("/").pop().toLowerCase();
  if (!want.toLowerCase().endsWith(".md") || name === "house-rules.md" || /^suggestions\//i.test(want)) {
    throw new ToolError(`The outline setting in deck.json (${want}) must name a Markdown file that isn't HOUSE-RULES.md or a suggestion.`);
  }
  return want;
}

// ---------------------------------------------------------------- helpers

class ToolError extends Error {}

function b64encode(text) {
  return bytesToB64(new TextEncoder().encode(text));
}

function bytesToB64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function b64decode(b64) {
  const bin = atob(b64.replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

const encodePath = (path) => path.split("/").map(encodeURIComponent).join("/");
const branchOf = (env) => env.GITHUB_BRANCH || "main";
const stem = (file) => file.split("/").pop().replace(/\.[^.]+$/, "");
const extOf = (file) => (file.match(/\.[^./]+$/) || [""])[0];

// A deck folder is one top-level folder. Folders starting with _ or . (such as
// _notes or .github) are never decks.
const DECK_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const isDeckName = (name) => typeof name === "string" && DECK_NAME.test(name) && !name.includes("..");

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
}

// The repo path of a file in the current deck. env.DECK_DIR is set for each
// request from the URL or a signed link ("" for a deck at the repo root). Every
// read and write goes through here, so a name that would climb out of the
// deck folder (.., an absolute path, backslashes, encoded dots) is refused.
function deckFile(env, rel) {
  const path = String(rel ?? "");
  const parts = path.split("/");
  const bad = (p) => {
    const d = safeDecode(p);
    return !p || p === "." || p === ".." || d === null || d === "." || d === ".." || d.includes("/") || /[\\\0-\x1f]/.test(d);
  };
  if (!path || parts.some(bad)) throw new ToolError(`"${path}" is not a file in this deck.`);
  const dir = env.DECK_DIR || "";
  if (dir && !isDeckName(dir)) throw new ToolError("This deck folder name is not allowed.");
  return dir ? `${dir}/${path}` : path;
}

// Suggestion ids are file names in suggestions/, never paths.
function suggestionFile(id) {
  const clean = String(id || "").trim().replace(/\.md$/, "");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(clean) || clean.includes("..")) throw new ToolError(`No suggestion with id ${id}.`);
  return { id: clean, path: `suggestions/${clean}.md` };
}

async function gh(env, method, path, body) {
  const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "deck-connector/0.1",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 404) return null;
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`GitHub ${method} ${path} failed (${res.status}): ${data.message || ""}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// File paths below are relative to the deck folder, on the deck's branch or
// (for slide pictures) on the previews branch, where each deck has its own folder.

// Returns { text, b64, sha } or null when the file does not exist.
async function getFile(env, path, ref) {
  const data = await gh(env, "GET", `/contents/${encodePath(deckFile(env, path))}?ref=${encodeURIComponent(ref || branchOf(env))}`);
  if (!data || Array.isArray(data)) return null;
  const b64 = (data.content || "").replace(/\s/g, "");
  return { b64, sha: data.sha, get text() { return b64decode(b64); } };
}

// Raw file contents (works past the contents API's 1 MB limit). Null if missing.
async function getRaw(env, path, ref) {
  const res = await fetch(
    `https://api.github.com/repos/${env.GITHUB_REPO}/contents/${encodePath(deckFile(env, path))}?ref=${encodeURIComponent(ref || branchOf(env))}`,
    {
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github.raw",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "deck-connector/0.3",
      },
    }
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub GET ${path} failed (${res.status})`);
  return res;
}

async function listDir(env, path, ref) {
  const data = await gh(env, "GET", `/contents/${encodePath(deckFile(env, path))}?ref=${encodeURIComponent(ref || branchOf(env))}`);
  return Array.isArray(data) ? data : [];
}

function identity(user, deck) {
  const name = (deck.people && deck.people[user] && deck.people[user].name) || user;
  return { name: `${name} (via Claude)`, email: `${user}@deck-connector.invalid` };
}

async function putFile(env, user, deck, path, text, message, sha) {
  const who = identity(user, deck);
  try {
    return await gh(env, "PUT", `/contents/${encodePath(deckFile(env, path))}`, {
      message,
      content: typeof text === "string" ? b64encode(text) : text.b64,
      branch: branchOf(env),
      author: who,
      committer: who,
      ...(sha ? { sha } : {}),
    });
  } catch (err) {
    if (err.status === 409 || err.status === 422) {
      throw new ToolError(
        "The file changed on GitHub while you were working. Read it again, reapply your change to the current version, and save."
      );
    }
    throw err;
  }
}

async function loadDeck(env) {
  const file = await getFile(env, "deck.json");
  if (!file) {
    throw new ToolError(`${env.DECK_DIR ? `The folder ${env.DECK_DIR}` : "This repo"} has no deck.json, so the connector cannot tell what the deck's sections are.`);
  }
  let deck;
  try {
    deck = JSON.parse(file.text);
  } catch {
    throw new ToolError("deck.json is not valid JSON. Ask the deck's owner to fix it.");
  }
  deck.sections = deck.sections || [];
  deck.people = deck.people || {};
  return { deck, sha: file.sha };
}

function findSection(deck, wanted) {
  const key = String(wanted || "").trim().toLowerCase();
  const hit = deck.sections.find(
    (s) => s.file.toLowerCase() === key || stem(s.file).toLowerCase() === key || s.file.split("/").pop().toLowerCase() === key
  );
  if (!hit) {
    throw new ToolError(
      `No section called "${wanted}". Sections are: ${deck.sections.map((s) => stem(s.file)).join(", ") || "(none)"}.`
    );
  }
  return hit;
}

const canEdit = (section, user) => section.owner === user || section.owner === "shared";
const ownerName = (deck, owner) =>
  owner === "shared" ? "shared" : (deck.people[owner] && deck.people[owner].name) || owner;

// Who a suggestion reaches, said as a person would say it.
const suggestionAudience = (deck, owner) => (owner === "shared" ? "Everyone on the deck" : ownerName(deck, owner));

function sectionTable(deck, user) {
  return deck.sections
    .map((s, i) => {
      const mine = canEdit(s, user) ? "you can save" : "suggest only";
      return `${i + 1}. ${stem(s.file)} — "${s.title || ""}" — owner: ${ownerName(deck, s.owner)} (${mine})`;
    })
    .join("\n");
}

async function previewManifest(env) {
  const file = await getFile(env, "manifest.json", PREVIEW_BRANCH);
  if (!file) return null;
  try {
    return JSON.parse(file.text);
  } catch {
    return null;
  }
}

// The commit the slide pictures should have been built from: the branch head
// for a deck at the repo root, else the last commit that touched the deck's
// folder (so saves to other decks do not make this one look out of date).
async function deckHead(env) {
  if (!env.DECK_DIR) {
    const head = await gh(env, "GET", `/git/ref/heads/${encodeURIComponent(branchOf(env))}`);
    return head && head.object && head.object.sha;
  }
  const last = await gh(
    env,
    "GET",
    `/commits?sha=${encodeURIComponent(branchOf(env))}&path=${encodeURIComponent(env.DECK_DIR)}&per_page=1`
  );
  return Array.isArray(last) && last[0] ? last[0].sha : null;
}

async function previewStatus(env, manifest) {
  if (!manifest) {
    return "No slide pictures exist yet. They are built on GitHub about three minutes after the first save.";
  }
  const headSha = await deckHead(env);
  if (manifest.commit && headSha && manifest.commit !== headSha) {
    return `Slide pictures were built ${manifest.built_at} from an earlier save. If the deck was just changed they are rebuilding; try again in about three minutes.`;
  }
  return `Slide pictures are current (built ${manifest.built_at}).`;
}

// One commit touching several files, through the Git data API.
async function commitFiles(env, user, deck, files, message) {
  const branch = branchOf(env);
  const ref = await gh(env, "GET", `/git/ref/heads/${encodeURIComponent(branch)}`);
  if (!ref) throw new ToolError(`Branch ${branch} not found in the deck repo.`);
  const base = await gh(env, "GET", `/git/commits/${ref.object.sha}`);
  const tree = await gh(env, "POST", "/git/trees", {
    base_tree: base.tree.sha,
    tree: files.map((f) =>
      f.sha
        ? { path: deckFile(env, f.path), mode: "100644", type: "blob", sha: f.sha }
        : { path: deckFile(env, f.path), mode: "100644", type: "blob", content: f.text }
    ),
  });
  const who = { ...identity(user, deck), date: new Date().toISOString() };
  const commit = await gh(env, "POST", "/git/commits", {
    message,
    tree: tree.sha,
    parents: [ref.object.sha],
    author: who,
    committer: who,
  });
  try {
    await gh(env, "PATCH", `/git/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.sha });
  } catch (err) {
    if (err.status === 422 || err.status === 409) {
      throw new ToolError("The deck changed on GitHub while you were working. Call get_started again and retry.");
    }
    throw err;
  }
  return commit.sha;
}

// Rewrites the run of section includes in a Quarto entry file to match deck.json.
// Everything from the first section include to the last is replaced. (Marker
// comments are not used: a comment before the first slide renders as a blank slide.)
function rewriteIncludes(entryText, sections, { append = false } = {}) {
  const pattern = /\{\{<\s*include\s+sections\/[^>]*>\}\}/g;
  const hits = [...entryText.matchAll(pattern)];
  if (!hits.length) {
    // A talk started from an outline has no sections yet: the first one goes
    // at the end of the file.
    if (!append) return null;
    return `${entryText.trimEnd()}\n\n${sections.map((s) => `{{< include ${s.file} >}}`).join("\n\n")}\n`;
  }
  const start = hits[0].index;
  const last = hits[hits.length - 1];
  const block = sections.map((s) => `{{< include ${s.file} >}}`).join("\n\n");
  return entryText.slice(0, start) + block + entryText.slice(last.index + last[0].length);
}

const themePath = (deck) => deck.theme || "theme.scss";
const themeDir = (deck) => (deck.theme && deck.theme.includes("/") ? deck.theme.slice(0, deck.theme.lastIndexOf("/")) : "themes");
const entryPath = (deck) => deck.entry || "index.qmd";
const THEME_MARKER = /\/\*--\s*scss:(defaults|rules|functions|mixins|uses)\s*--\*\//;

function requireQuarto(deck) {
  if ((deck.format || "quarto") !== "quarto") {
    throw new ToolError("This deck is plain HTML, so its look is set inside the HTML itself; there is no theme file to edit.");
  }
}

function themeSlug(name) {
  const slug = String(name || "").split("/").pop().toLowerCase().replace(/\.scss$/, "").replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!slug) throw new ToolError("Give the theme a name made of letters, numbers and hyphens, such as harbor.");
  return slug;
}

// Theme files a deck can switch to: .scss files in the theme folder, except
// shared parts (base.scss, files starting with _ ).
async function listThemes(env, deck) {
  return (await listDir(env, themeDir(deck)))
    .filter((f) => f.type === "file" && f.name.endsWith(".scss") && !f.name.startsWith("_") && f.name !== "base.scss")
    .map((f) => f.name.replace(/\.scss$/, ""));
}

// Points the reveal.js theme list in the entry file's YAML header at newFile,
// replacing oldFile if it is listed. Works for revealjs and extension formats
// such as clean-revealjs. Returns the (possibly unchanged) text, or null if no
// reveal.js settings can be found.
function setThemeInHeader(text, oldFile, newFile) {
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fm) return null;
  const lines = fm[1].split("\n");
  const indentOf = (l) => l.match(/^\s*/)[0].length;
  const at = lines.findIndex((l) => /^\s*[\w-]*revealjs:\s*$/.test(l));
  if (at === -1) {
    const scalar = lines.findIndex((l) => /^format:\s*[\w-]*revealjs\s*$/.test(l));
    if (scalar === -1) return null;
    const fmt = lines[scalar].replace(/^format:\s*/, "").trim();
    lines.splice(scalar, 1, "format:", `  ${fmt}:`, `    theme: [default, ${newFile}]`);
  } else {
    const base = indentOf(lines[at]);
    let childIndent = null;
    let themeAt = -1;
    for (let k = at + 1; k < lines.length && (!lines[k].trim() || indentOf(lines[k]) > base); k++) {
      if (!lines[k].trim()) continue;
      if (childIndent === null) childIndent = indentOf(lines[k]);
      if (indentOf(lines[k]) === childIndent && /^\s*theme:/.test(lines[k])) themeAt = k;
    }
    const pad = " ".repeat(childIndent ?? base + 2);
    if (themeAt === -1) {
      lines.splice(at + 1, 0, `${pad}theme: [default, ${newFile}]`);
    } else {
      const value = lines[themeAt].replace(/^\s*theme:/, "").replace(/\s+#.*$/, "").trim();
      let items;
      if (value.startsWith("[") && value.endsWith("]")) items = value.slice(1, -1).split(",").map((v) => v.trim()).filter(Boolean);
      else if (value) items = [value];
      else throw new ToolError(`The theme setting in the deck's header is a multi-line list. Ask a presenter to put ${newFile} in it by hand.`);
      if (items.includes(newFile) && !(oldFile !== newFile && items.includes(oldFile))) return text;
      const old = items.indexOf(oldFile);
      if (old !== -1) items[old] = newFile;
      else items.push(newFile);
      items = items.filter((v, i) => items.indexOf(v) === i);
      lines[themeAt] = `${pad}theme: [${items.join(", ")}]`;
    }
  }
  return text.replace(fm[1], () => lines.join("\n"));
}

// Saves theme content (optional) and makes `path` the deck's theme, in one commit.
async function commitTheme(env, user, deck, path, content, message) {
  const entry = entryPath(deck);
  const entryFile = await getFile(env, entry);
  const oldPath = themePath(deck);
  const wired = entryFile && setThemeInHeader(entryFile.text, oldPath, path);
  if (!wired) {
    throw new ToolError(`Could not find the reveal.js settings in the header of ${entry}, so the theme cannot be switched on automatically.`);
  }
  const files = content === null ? [] : [{ path, text: content }];
  if (wired !== entryFile.text) files.push({ path: entry, text: wired });
  if (deck.theme !== path) {
    deck.theme = path;
    files.push({ path: "deck.json", text: JSON.stringify(deck, null, 2) + "\n" });
  }
  if (files.length) await commitFiles(env, user, deck, files, message);
  return oldPath !== path;
}

// ---- people and the decks they may open.
// A USERS entry is either "person" (the deck at the repo root only) or
// { person, decks: [folder, ...] }, where "*" stands for every deck folder.

function usersOf(env) {
  try {
    const users = JSON.parse(env.USERS || "{}");
    return users && typeof users === "object" && !Array.isArray(users) ? users : {};
  } catch {
    return {};
  }
}

const personOf = (entry) =>
  typeof entry === "string" ? entry : entry && typeof entry === "object" && typeof entry.person === "string" ? entry.person : null;

function usersReadable(env) {
  try {
    const users = JSON.parse(env.USERS || "{}");
    return !!users && typeof users === "object" && !Array.isArray(users);
  } catch {
    return false;
  }
}

function lookupUser(env, secret) {
  const users = usersOf(env);
  return secret && Object.prototype.hasOwnProperty.call(users, secret) && personOf(users[secret]) ? users[secret] : null;
}

// True if the USERS entry may open the deck in `deck` ("" is the repo root).
async function mayOpen(env, entry, deck) {
  if (typeof entry === "string") return deck === "";
  if (!deck || !isDeckName(deck) || !Array.isArray(entry.decks)) return false;
  if (entry.decks.includes(deck)) return true;
  if (!entry.decks.includes("*")) return false;
  return !!(await getFile({ ...env, DECK_DIR: deck }, "deck.json"));
}

// ---- talks: one deck folder per talk.

const isOrganizer = (entry) => !!entry && typeof entry === "object" && Array.isArray(entry.decks) && entry.decks.includes("*");
const talksMode = (entry) => !!entry && typeof entry === "object" && Array.isArray(entry.decks);

// Every file on the branch, in one call: [{ path, sha, type }].
async function repoTree(env) {
  const data = await gh(env, "GET", `/git/trees/${encodeURIComponent(branchOf(env))}?recursive=1`);
  if (!data || !Array.isArray(data.tree)) throw new ToolError("Could not list the files in the deck repo.");
  return data.tree;
}

const MAX_TALKS = 40;

// The talks this person may open, with their titles, newest folder name first.
async function listTalks(env, entry, tree) {
  const all = (tree || (await repoTree(env)))
    .filter((t) => t.type === "blob" && /^[^/]+\/deck\.json$/.test(t.path))
    .map((t) => t.path.split("/")[0])
    .filter(isDeckName);
  const mine = all.filter((d) => entry.decks.includes("*") || entry.decks.includes(d)).sort().reverse().slice(0, MAX_TALKS);
  const out = [];
  for (const folder of mine) {
    let title = folder;
    try {
      const f = await getFile({ ...env, DECK_DIR: folder }, "deck.json");
      title = (f && JSON.parse(f.text).title) || folder;
    } catch {
      /* keep the folder name */
    }
    out.push({ folder, title });
  }
  return out;
}

const talkList = (talks) =>
  talks.length ? talks.map((t) => `- ${t.folder} — "${t.title}"`).join("\n") : "(none yet)";

// The format settings (everything under format:) from a talk's index.qmd, so a
// new talk keeps the same look. The footer line is replaced with the new talk's.
function formatBlock(entryText, footer) {
  const fm = entryText && entryText.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fm) return null;
  const lines = fm[1].split("\n");
  const at = lines.findIndex((l) => /^format:/.test(l));
  if (at === -1) return null;
  let end = at + 1;
  while (end < lines.length && (!lines[end].trim() || /^\s/.test(lines[end]))) end++;
  return lines
    .slice(at, end)
    .filter((l) => !/^\s+footer:/.test(l) || footer !== null)
    .map((l) => (/^\s+footer:/.test(l) ? l.replace(/footer:.*$/, `footer: ${JSON.stringify(footer)}`) : l))
    .join("\n")
    .trimEnd();
}

function outlineSkeleton(title, people) {
  return [
    `# ${title}`,
    "",
    "## Audience and goal",
    "",
    "Who is in the room, and what they should be able to do afterwards.",
    "",
    "## Running order",
    "",
    "One line per part: title · who · minutes.",
    "",
    ...Object.values(people).map((p) => `- ? · ${p.name} · ? min`),
    "",
    "## Open questions",
    "",
  ].join("\n");
}

// ---- signed links (uploads and deck viewing). The key is the presenter's own
// secret, so a link stops working when their entry is removed from USERS. The
// claim names the deck folder, so a link for one deck cannot open another.

const b64url = (bytes) => bytesToB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
}

// Signed with the secret of the connector URL in use (ctx.secret).
async function signToken(env, user, ctx, claim) {
  if (!ctx.secret || personOf(lookupUser(env, ctx.secret)) !== user) throw new ToolError("Could not sign a link for this presenter.");
  const deck = env.DECK_DIR ? { d: env.DECK_DIR } : {};
  const body = b64url(new TextEncoder().encode(JSON.stringify({ ...claim, ...deck, u: user })));
  return `${body}.${b64url(await hmac(ctx.secret, body))}`;
}

const makeUploadToken = (env, user, ctx, file, now = Date.now()) =>
  signToken(env, user, ctx, { p: "upload", f: file, e: now + UPLOAD_MINUTES * 60000 });

// Returns the claim, with claim.d the deck folder ("" for the repo root), or a
// string saying what is wrong. The signer must still be in USERS and still be
// allowed that deck.
async function checkToken(env, token, purpose) {
  const [body, sig] = String(token).split(".");
  let claim;
  try {
    claim = JSON.parse(new TextDecoder().decode(unb64url(body)));
  } catch {
    return "This link is not valid.";
  }
  if (!claim || typeof claim !== "object" || !sig || claim.p !== purpose || typeof claim.u !== "string") return "This link is not valid.";
  const deck = claim.d === undefined ? "" : claim.d;
  if (deck !== "" && !isDeckName(deck)) return "This link is not valid.";
  const users = usersOf(env);
  let entry = null;
  for (const secret of Object.keys(users)) {
    if (personOf(users[secret]) === claim.u && b64url(await hmac(secret, body)) === sig) {
      entry = users[secret];
      break;
    }
  }
  if (!entry) return "This link is not valid.";
  try {
    if (!(await mayOpen(env, entry, deck))) return "This link is not valid.";
  } catch {
    return "Could not check this link with GitHub. Try again in a minute.";
  }
  if (claim.e && Date.now() > claim.e) return "This link has expired. Ask Claude for a new one.";
  return { ...claim, d: deck };
}

async function deckLink(env, user, ctx, slide) {
  const link = `${ctx.origin}/deck/${await signToken(env, user, ctx, { p: "view" })}`;
  return slide ? `${link}#/${slide.h}/${slide.v || 0}` : link;
}

// Where the first rendered slide of a section sits in the deck ({ h, v }), if
// the slide pictures recorded it. Sections under H1 dividers are vertical
// stacks, so a plain slide number would land on the wrong slide.
async function firstSlideOf(env, sectionFile) {
  const manifest = await previewManifest(env);
  const hit = manifest && manifest.slides.find((s) => s.section === stem(sectionFile));
  return hit && Number.isInteger(hit.h) ? { h: hit.h, v: hit.v } : null;
}

// The handout (notes and backup slides removed) that the previews job builds
// next to deck.html. Served under the same view-only token as the deck.
const HANDOUT_FILES = {
  "handout.html": "text/html; charset=utf-8",
  "handout.pdf": "application/pdf",
};

async function handleDeck(request, env, token, file) {
  const page = (title, msg, status) =>
    new Response(
      `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:18px system-ui;margin:3em;max-width:36em"><h1>${title}</h1><p>${msg}</p>`,
      { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
    );
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed\n", { status: 405, headers: { Allow: "GET" } });
  const claim = await checkToken(env, safeDecode(token), "view");
  if (typeof claim === "string") return page("Link not valid", `${claim} Ask Claude for the deck link again.`, 403);
  const name = file && HANDOUT_FILES[file] ? file : "deck.html";
  const res = await getRaw({ ...env, DECK_DIR: claim.d }, name, PREVIEW_BRANCH);
  if (!res) {
    return name === "deck.html"
      ? page("No preview yet", "The deck is built on GitHub about three minutes after a save. Reload this page in a few minutes.", 404)
      : page("No handout yet", "The handout is built on GitHub with the slide pictures, about three minutes after a save. Reload this page in a few minutes.", 404);
  }
  const extra = name === "handout.pdf" ? { "Content-Disposition": `inline; filename="${claim.d || "deck"}-handout.pdf"` } : {};
  return new Response(res.body, {
    headers: {
      "Content-Type": HANDOUT_FILES[name] || "text/html; charset=utf-8",
      ...extra,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function cleanImageName(name) {
  const base = String(name || "").split("/").pop().toLowerCase();
  const m = base.match(/^(.*)\.([a-z0-9]+)$/);
  if (!m || !IMAGE_TYPES[m[2]]) return null;
  const slug = m[1].replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return slug ? `${slug}.${m[2]}` : null;
}

function looksLike(ext, bytes) {
  const at = (i, ...v) => v.every((b, j) => bytes[i + j] === b);
  switch (ext) {
    case "png": return at(0, 0x89, 0x50, 0x4e, 0x47);
    case "jpg": case "jpeg": return at(0, 0xff, 0xd8, 0xff);
    case "gif": return at(0, 0x47, 0x49, 0x46, 0x38);
    case "webp": return at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50);
    case "svg": return new TextDecoder().decode(bytes.subarray(0, 4096)).includes("<svg");
    default: return false;
  }
}

// Returns null if the bytes are acceptable for the claimed file, else what is wrong.
function uploadProblem(file, bytes) {
  const ext = file.split(".").pop();
  if (ext === "scss") {
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return "The file sent is not a text .scss file. Check the path.";
    }
    return THEME_MARKER.test(text)
      ? null
      : "This .scss file has no /*-- scss:defaults --*/ or /*-- scss:rules --*/ line, so Quarto cannot use it as a theme. Add one and upload again.";
  }
  return looksLike(ext, bytes) ? null : `The file sent is not a .${ext} image. Check the path, or ask for a link with the right extension.`;
}

async function handleUpload(request, env, token) {
  const text = (msg, status) => new Response(msg + "\n", { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  if (request.method !== "PUT" && request.method !== "POST") {
    return new Response("Method not allowed\n", { status: 405, headers: { Allow: "PUT, POST" } });
  }
  const claim = await checkToken(env, safeDecode(token), "upload");
  if (typeof claim === "string") return text(claim, 403);
  env = { ...env, DECK_DIR: claim.d };
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > MAX_UPLOAD_BYTES) return text("Image is larger than 10 MB. Make it smaller and try again.", 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length) return text("Nothing was uploaded. Send the file itself as the request body (curl --data-binary @file).", 400);
  if (bytes.length > MAX_UPLOAD_BYTES) return text("Image is larger than 10 MB. Make it smaller and try again.", 413);
  const problem = uploadProblem(claim.f, bytes);
  if (problem) return text(problem, 415);
  try {
    const { deck } = await loadDeck(env);
    if (await getFile(env, claim.f)) return text(`${claim.f} already exists. Ask for a link with a different name.`, 409);
    const kind = claim.f.endsWith(".scss") ? "theme" : "image";
    await putFile(env, claim.u, deck, claim.f, { b64: bytesToB64(bytes) }, `Add ${kind} ${claim.f}`);
  } catch (err) {
    return text(`Upload failed: ${err.message}`, err instanceof ToolError ? 409 : 502);
  }
  const next = claim.f.endsWith(".scss")
    ? `Switch the deck to it with use_theme (name: ${stem(claim.f)}).`
    : `Use it in a slide as ![](${claim.f}).`;
  return text(`Uploaded ${claim.f} (${Math.round(bytes.length / 1024)} KB). ${next}`, 201);
}

async function uploadInstructions(env, user, ctx, file, next) {
  const link = `${ctx.origin}/upload/${await makeUploadToken(env, user, ctx, file)}`;
  return [
    "Run this in your code-execution environment, putting the file's path in place of PATH:",
    "",
    `curl -sS --fail-with-body -X PUT --data-binary @"PATH" "${link}"`,
    "",
    `It saves the file as ${file}. ${next}`,
    `The link works for ${UPLOAD_MINUTES} minutes. Files over 10 MB are refused.`,
    `If curl cannot connect, the code-execution environment is not allowed to reach ${new URL(ctx.origin).host}. ` +
      "Tell the presenter to add that domain to the allowed domains in Claude's code execution settings, then try again.",
  ].join("\n");
}

// ------------------------------------------------------------------ tools

const TOOLS = [
  {
    name: "get_started",
    title: "Get started",
    description:
      "Call this first. Returns who you are working for, the deck's sections and who owns each, the house rules to follow, and whether slide pictures are up to date.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async run(env, user, args, ctx) {
      const { deck } = await loadDeck(env);
      const rules = await getFile(env, "HOUSE-RULES.md");
      const manifest = await previewManifest(env);
      const pending = (await listDir(env, "suggestions")).filter((f) => f.name.endsWith(".md")).length;
      return [
        `Deck: ${deck.title || env.DECK_DIR || env.GITHUB_REPO}`,
        `Format: ${deck.format || "quarto"}`,
        `You are working for: ${ownerName(deck, user)}`,
        "",
        "Sections, in deck order:",
        deck.sections.length ? sectionTable(deck, user) : "(none yet: this talk starts from its outline; use read_outline)",
        ...((await getFile(env, outlinePath(deck))) ? ["", "This talk has an outline: read_outline shows the plan the presenters agreed on."] : []),
        "",
        await previewStatus(env, manifest),
        `Link to view the whole deck (give it to the presenter when they want to see it): ${await deckLink(env, user, ctx)}`,
        `Open suggestions: ${pending}${pending ? " (use list_suggestions)" : ""}`,
        "",
        "House rules:",
        rules ? rules.text : "(no HOUSE-RULES.md in the deck)",
      ].join("\n");
    },
  },
  {
    name: "read_section",
    title: "Read a section",
    description:
      "Returns the current source of one section and its version. Pass that version to save_section. Any presenter can read any section.",
    inputSchema: {
      type: "object",
      properties: { section: { type: "string", description: "Section name, such as 01-opening" } },
      required: ["section"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(env, user, args) {
      const { deck } = await loadDeck(env);
      const section = findSection(deck, args.section);
      const file = await getFile(env, section.file);
      if (!file) throw new ToolError(`${section.file} is listed in deck.json but missing from the repo.`);
      return [
        `Section: ${stem(section.file)} (${section.file})`,
        `Owner: ${ownerName(deck, section.owner)} — ${canEdit(section, user) ? "you can save changes" : "you can only suggest changes"}`,
        `Version: ${file.sha}`,
        "",
        "----- source -----",
        file.text,
      ].join("\n");
    },
  },
  {
    name: "save_section",
    title: "Save a section",
    description:
      "Replaces the whole source of a section the presenter owns (or a shared one) and records who changed it. Requires the version from read_section, so an edit made by someone else in the meantime is never overwritten.",
    inputSchema: {
      type: "object",
      properties: {
        section: { type: "string", description: "Section name, such as 01-opening" },
        content: { type: "string", description: "The complete new source of the section" },
        version: { type: "string", description: "The version returned by read_section" },
        summary: { type: "string", description: "One sentence on what changed and why" },
      },
      required: ["section", "content", "version", "summary"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    async run(env, user, args, ctx) {
      const { deck } = await loadDeck(env);
      const section = findSection(deck, args.section);
      if (!canEdit(section, user)) {
        throw new ToolError(
          `${stem(section.file)} belongs to ${ownerName(deck, section.owner)}. Use suggest_change to propose this edit instead.`
        );
      }
      if (!String(args.content).trim()) throw new ToolError("Refusing to save an empty section.");
      const current = await getFile(env, section.file);
      if (current && current.sha !== args.version) {
        throw new ToolError(
          "This section changed since you read it. Call read_section again, reapply your change to the current version, and save."
        );
      }
      const result = await putFile(env, user, deck, section.file, args.content, `${stem(section.file)}: ${args.summary}`, args.version);
      const link = await deckLink(env, user, ctx, await firstSlideOf(env, section.file));
      return [
        `Saved ${stem(section.file)}. New version: ${result.content.sha}. Slide pictures rebuild in about three minutes; use view_slides then to check the result.`,
        `Give the presenter this link to see the deck, opened at this section (it shows the change after the rebuild): ${link}`,
      ].join("\n");
    },
  },
  {
    name: "add_section",
    title: "Add a section",
    description:
      "Creates a new section owned by the presenter and places it in the deck order. Use a short lowercase name with a number prefix, such as 04-demo.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "File name without extension, such as 04-demo" },
        title: { type: "string", description: "Human title of the section" },
        content: { type: "string", description: "The section's source" },
        after: { type: "string", description: "Existing section to place it after. Omit to put it last." },
        shared: { type: "boolean", description: "True if every presenter may edit it. Default false." },
        owner: { type: "string", description: "Optional: the key of the presenter who will own it (to set up a section for someone else), or shared. Default: the presenter you're working for." },
      },
      required: ["name", "title", "content"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    async run(env, user, args, ctx) {
      const { deck } = await loadDeck(env);
      const slug = String(args.name).toLowerCase().replace(/\.[a-z]+$/, "").replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
      if (!slug) throw new ToolError("Give the section a name made of letters, numbers and hyphens.");
      if (!String(args.content).trim()) throw new ToolError("Refusing to add an empty section.");
      const format = deck.format || "quarto";
      const ext = deck.sections.length ? extOf(deck.sections[0].file) : format === "html" ? ".html" : ".qmd";
      const file = `sections/${slug}${ext}`;
      if (deck.sections.some((s) => s.file === file) || (await getFile(env, file))) {
        throw new ToolError(`A section named ${slug} already exists.`);
      }
      const ownerKey = args.owner ? String(args.owner).trim().toLowerCase() : args.shared ? "shared" : user;
      if (ownerKey !== "shared" && ownerKey !== user && !deck.people[ownerKey]) {
        throw new ToolError(`${args.owner} isn't one of this talk's presenters (${Object.keys(deck.people).join(", ")}).`);
      }
      const added = { file, title: args.title, owner: ownerKey };
      const hadNone = deck.sections.length === 0;
      const at = args.after ? deck.sections.indexOf(findSection(deck, args.after)) + 1 : deck.sections.length;
      deck.sections.splice(at, 0, added);

      const files = [
        { path: file, text: args.content },
        { path: "deck.json", text: JSON.stringify(deck, null, 2) + "\n" },
      ];
      if (format === "quarto") {
        const entry = entryPath(deck);
        const entryFile = await getFile(env, entry);
        const rewritten = entryFile && rewriteIncludes(entryFile.text, deck.sections, { append: hadNone });
        if (!rewritten) {
          throw new ToolError(
            `${entry} has no section include lines, so the new section cannot be wired in automatically.`
          );
        }
        files.push({ path: entry, text: rewritten });
      }
      await commitFiles(env, user, deck, files, `Add section ${slug}: ${args.title}`);
      return `Added ${slug} at position ${at + 1}, owned by ${ownerName(deck, added.owner)}.\n\nSections now:\n${sectionTable(deck, user)}\n\nAfter the rebuild (about three minutes) the presenter can see it at: ${await deckLink(env, user, ctx)}`;
    },
  },
  {
    name: "suggest_change",
    title: "Suggest a change",
    description:
      "Leaves a suggestion for a section the presenter does not own. Include a note, and optionally the full proposed source. The owner sees it with list_suggestions.",
    inputSchema: {
      type: "object",
      properties: {
        section: { type: "string", description: "Section the suggestion is about" },
        note: { type: "string", description: "What should change and why" },
        proposed_content: { type: "string", description: "Optional complete proposed source of the section" },
      },
      required: ["section", "note"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    async run(env, user, args) {
      const { deck } = await loadDeck(env);
      const section = findSection(deck, args.section);
      const id = `${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}-${stem(section.file)}-from-${user}`;
      const body = [
        `# Suggestion for ${stem(section.file)}`,
        "",
        `- From: ${ownerName(deck, user)}`,
        `- For: ${section.owner === "shared" ? "everyone (shared section)" : ownerName(deck, section.owner)}`,
        `- Date: ${new Date().toISOString()}`,
        "",
        "## Note",
        "",
        args.note,
        ...(args.proposed_content ? ["", "## Proposed source", "", "````", args.proposed_content, "````"] : []),
        "",
      ].join("\n");
      await putFile(env, user, deck, `suggestions/${id}.md`, body, `Suggestion for ${stem(section.file)} from ${user}`);
      return `Suggestion saved as ${id}. ${suggestionAudience(deck, section.owner)} will see it the next time their Claude calls get_started.`;
    },
  },
  {
    name: "list_suggestions",
    title: "List suggestions",
    description: "Lists open suggestions, newest first. Pass an id to read one in full.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Optional suggestion id to read in full" } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(env, user, args) {
      if (args.id) {
        const file = await getFile(env, suggestionFile(args.id).path);
        if (!file) throw new ToolError(`No suggestion with id ${args.id}.`);
        return file.text;
      }
      const items = (await listDir(env, "suggestions"))
        .filter((f) => f.name.endsWith(".md"))
        .map((f) => f.name.replace(/\.md$/, ""))
        .sort()
        .reverse();
      return items.length ? `Open suggestions:\n${items.map((i) => `- ${i}`).join("\n")}` : "No open suggestions.";
    },
  },
  {
    name: "resolve_suggestion",
    title: "Resolve a suggestion",
    description:
      "Closes a suggestion once it has been applied or declined. Only the section's owner or the person who made the suggestion can close it. Applying a suggestion is a separate step: the owner saves the section with save_section.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Suggestion id from list_suggestions" },
        outcome: { type: "string", enum: ["applied", "declined"] },
      },
      required: ["id", "outcome"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    async run(env, user, args) {
      if (args.outcome !== "applied" && args.outcome !== "declined") {
        throw new ToolError('Say whether the suggestion was "applied" or "declined".');
      }
      const { deck } = await loadDeck(env);
      const { id, path } = suggestionFile(args.id);
      const file = await getFile(env, path);
      if (!file) throw new ToolError(`No suggestion with id ${id}.`);
      const match = id.match(/^[0-9T]+-(.+)-from-([a-z0-9_-]+)$/i);
      const section = match && deck.sections.find((s) => stem(s.file) === match[1]);
      const author = match && match[2];
      if (author !== user && !(section && canEdit(section, user))) {
        throw new ToolError("Only the section's owner or the person who made this suggestion can close it.");
      }
      const who = identity(user, deck);
      await gh(env, "DELETE", `/contents/${encodePath(deckFile(env, path))}`, {
        message: `Suggestion ${id} ${args.outcome}`,
        sha: file.sha,
        branch: branchOf(env),
        author: who,
        committer: who,
      });
      return `Suggestion ${id} closed as ${args.outcome}.`;
    },
  },
  {
    name: "list_slides",
    title: "List slides",
    description: "Lists every slide in the rendered deck with its number, section and title.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async run(env) {
      const manifest = await previewManifest(env);
      const status = await previewStatus(env, manifest);
      if (!manifest) return status;
      return [status, "", ...manifest.slides.map((s) => `${s.n}. [${s.section}] ${s.title || "(untitled)"}`)].join("\n");
    },
  },
  {
    name: "view_slides",
    title: "View slides",
    description: `Returns pictures of slides as they actually render, up to ${MAX_IMAGES} per call. Ask by section name or by slide numbers. Use this after saving to check for overflow and layout problems.`,
    inputSchema: {
      type: "object",
      properties: {
        section: { type: "string", description: "Show the slides of this section" },
        slides: { type: "array", items: { type: "integer" }, description: "Slide numbers to show" },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(env, user, args) {
      const manifest = await previewManifest(env);
      const status = await previewStatus(env, manifest);
      if (!manifest) return status;
      let chosen;
      if (Array.isArray(args.slides) && args.slides.length) {
        chosen = manifest.slides.filter((s) => args.slides.includes(s.n));
      } else if (args.section) {
        const { deck } = await loadDeck(env);
        const name = stem(findSection(deck, args.section).file);
        chosen = manifest.slides.filter((s) => s.section === name);
      } else {
        throw new ToolError("Say which slides: give a section name or a list of slide numbers.");
      }
      if (!chosen.length) throw new ToolError("No rendered slides match. Use list_slides to see what exists.");
      const shown = chosen.slice(0, MAX_IMAGES);
      const images = await Promise.all(shown.map((s) => getFile(env, s.file, PREVIEW_BRANCH)));
      const content = [{ type: "text", text: status }];
      shown.forEach((s, i) => {
        content.push({ type: "text", text: `Slide ${s.n} [${s.section}] ${s.title || ""}` });
        if (images[i] && images[i].b64) content.push({ type: "image", data: images[i].b64, mimeType: "image/jpeg" });
        else content.push({ type: "text", text: "(picture missing)" });
      });
      if (chosen.length > shown.length) {
        const rest = chosen.slice(MAX_IMAGES).map((s) => s.n).join(", ");
        content.push({ type: "text", text: `Not shown, ask again by number: ${rest}` });
      }
      return content;
    },
  },
  {
    name: "deck_link",
    title: "Link to the deck",
    description:
      "Returns a link that opens the latest rendered deck in the presenter's browser, optionally at a section, plus links to the attendee handout (web page and PDF, with speaker notes removed). Give it to the presenter whenever they want to see or click through the deck, or want a copy of the deck or handout to keep or share. The deck updates about three minutes after each save.",
    inputSchema: {
      type: "object",
      properties: { section: { type: "string", description: "Optional section to open at, such as 02-how-it-works" } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(env, user, args, ctx) {
      let slide = null;
      if (args.section) {
        const { deck } = await loadDeck(env);
        slide = await firstSlideOf(env, findSection(deck, args.section).file);
      }
      const status = await previewStatus(env, await previewManifest(env));
      const base = await deckLink(env, user, ctx, null);
      const link = slide ? `${base}#/${slide.h}/${slide.v || 0}` : base;
      return (
        `${link}\n\n${status}\n\n` +
        `Handout for attendees (speaker notes and backup slides removed): ${base}/handout.html, and as a PDF: ${base}/handout.pdf. ` +
        "To give the presenter any of these as a file, download it with code execution (curl) and attach it."
      );
    },
  },
  {
    name: "list_images",
    title: "List images",
    description: "Lists the image files available to use in slides. To add one, use upload_image.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async run(env) {
      const files = (await listDir(env, "images")).filter((f) => f.type === "file" && !f.name.startsWith("."));
      return files.length ? files.map((f) => `images/${f.name}`).join("\n") : "The images folder is empty.";
    },
  },
  {
    name: "upload_image",
    title: "Upload an image",
    description:
      "Adds an image file (png, jpg, gif, webp or svg) to the deck's images folder. Use it when the presenter attaches an image in the chat: the attached file is in your code-execution environment. " +
      `This returns a curl command and a one-time link good for ${UPLOAD_MINUTES} minutes; run the command there with the file's path. ` +
      "The image goes straight to GitHub, so do not try to pass its contents through this tool. Then use it in a slide as ![](images/name.png).",
    inputSchema: {
      type: "object",
      properties: {
        filename: { type: "string", description: "Short descriptive name with extension, such as westlaw-results.png" },
      },
      required: ["filename"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    async run(env, user, args, ctx) {
      const name = cleanImageName(args.filename);
      if (!name) {
        throw new ToolError(`Give a file name ending in ${Object.keys(IMAGE_TYPES).map((e) => "." + e).join(", ")}.`);
      }
      const file = `images/${name}`;
      if (await getFile(env, file)) throw new ToolError(`${file} already exists. Pick a different name, or use the existing image.`);
      return uploadInstructions(env, user, ctx, file, `Then refer to it in a slide as ![](${file}).`);
    },
  },
  {
    name: "read_theme",
    title: "Read the theme",
    description:
      "Shows which theme the deck uses, the other themes it can switch to, and the source of a theme file (Quarto SCSS) with the version save_theme needs. " +
      "Pass name to read a different theme file, such as another theme or base (the shared components most themes build on; read it before writing a new theme so you know its $t-* settings).",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string", description: "Theme to read, such as swiss or base. Omit for the current theme." } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(env, user, args) {
      const { deck } = await loadDeck(env);
      requireQuarto(deck);
      const current = themePath(deck);
      const path = args.name ? `${themeDir(deck)}/${themeSlug(args.name)}.scss` : current;
      const themes = await listThemes(env, deck);
      const header = [
        `Current theme: ${current}`,
        `Themes available: ${themes.length ? themes.join(", ") : "(none yet)"}`,
      ];
      const file = await getFile(env, path);
      if (!file) {
        if (args.name) throw new ToolError(`There is no ${path}. ${header[1]}.`);
        return [...header, "", `${current} does not exist yet, so the deck uses Quarto's default look. Create it with save_theme (leave out version).`].join("\n");
      }
      return [...header, "", `File: ${path}`, `Version: ${file.sha}`, "", "----- source -----", file.text].join("\n");
    },
  },
  {
    name: "save_theme",
    title: "Save a theme",
    description:
      "Edits the deck's current theme, or with name creates or edits another theme file and switches the deck to it. Themes change the look of every slide, for every presenter, so confirm with the presenter first. " +
      "Write Quarto reveal.js SCSS. Variables go under /*-- scss:defaults --*/ and CSS rules under /*-- scss:rules --*/; at least one of those markers is required. " +
      "If the deck's themes build on base.scss, a new theme should set the same $t-* tokens as the existing ones: read_theme a current theme and base first.",
    inputSchema: {
      type: "object",
      properties: {
        content: { type: "string", description: "The complete theme file" },
        name: { type: "string", description: "Theme name, such as harbor. Omit to edit the current theme." },
        version: { type: "string", description: "The version from read_theme. Leave out only when creating a new file." },
        summary: { type: "string", description: "One sentence on what changed and why" },
      },
      required: ["content", "summary"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    async run(env, user, args, ctx) {
      const { deck } = await loadDeck(env);
      requireQuarto(deck);
      const content = String(args.content);
      if (!THEME_MARKER.test(content)) {
        throw new ToolError("A Quarto theme needs a /*-- scss:defaults --*/ or /*-- scss:rules --*/ line, or the deck will not render. Add one and save again.");
      }
      const path = args.name ? `${themeDir(deck)}/${themeSlug(args.name)}.scss` : themePath(deck);
      const existing = await getFile(env, path);
      if (existing && existing.sha !== args.version) {
        throw new ToolError(
          !args.version
            ? `${path} already exists. Call read_theme with that name, edit that version, and save with its version, or choose a new name.`
            : "The theme changed since you read it. Call read_theme again, reapply your change, and save."
        );
      }
      const switched = await commitTheme(env, user, deck, path, content, `Theme ${stem(path)}: ${args.summary}`);
      return `Saved ${path}${switched ? " and switched the deck to it" : ""}. Slide pictures rebuild in about three minutes; use view_slides then to check the look. The presenter can see the deck at: ${await deckLink(env, user, ctx)}`;
    },
  },
  {
    name: "use_theme",
    title: "Switch theme",
    description: "Switches the whole deck to another theme that is already in the repo (read_theme lists them). Confirm with the presenter first: it changes every slide for every presenter.",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string", description: "Theme name, such as swiss" } },
      required: ["name"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    async run(env, user, args, ctx) {
      const { deck } = await loadDeck(env);
      requireQuarto(deck);
      const path = `${themeDir(deck)}/${themeSlug(args.name)}.scss`;
      if (!(await getFile(env, path))) {
        const themes = await listThemes(env, deck);
        throw new ToolError(`There is no ${path}. Themes available: ${themes.join(", ") || "(none)"}.`);
      }
      const switched = await commitTheme(env, user, deck, path, null, `Switch theme to ${stem(path)}`);
      return switched
        ? `The deck now uses ${path}. Slide pictures rebuild in about three minutes; use view_slides then to check the look. The presenter can see the deck at: ${await deckLink(env, user, ctx)}`
        : `The deck already uses ${path}.`;
    },
  },
  {
    name: "upload_theme",
    title: "Upload a theme",
    description:
      "Adds a theme file (.scss) that the presenter attached in the chat, the same way as upload_image: this returns a curl command to run in your code-execution environment. " +
      "Afterwards switch to it with use_theme. To write a theme yourself, use save_theme instead.",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string", description: "Theme name, such as harbor" } },
      required: ["name"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    async run(env, user, args, ctx) {
      const { deck } = await loadDeck(env);
      requireQuarto(deck);
      const file = `${themeDir(deck)}/${themeSlug(args.name)}.scss`;
      if (await getFile(env, file)) throw new ToolError(`${file} already exists. Pick another name, or edit it with save_theme.`);
      return uploadInstructions(env, user, ctx, file, `Then switch the deck to it with use_theme (name: ${stem(file)}).`);
    },
  },
];

// Tools that work on a talk's outline. Any presenter on the talk may edit it.
TOOLS.push(
  {
    name: "read_outline",
    title: "Read the outline",
    description:
      "Returns the talk's outline and its version. The outline is the plan the presenters agree on: audience, running order, who does what. Once slides exist the deck moves on from it; don't rewrite one to match the other unless asked.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async run(env) {
      const { deck } = await loadDeck(env);
      const file = await getFile(env, outlinePath(deck));
      if (!file) return "This talk has no outline yet. Use save_outline (without a version) to start one.";
      return [`Version: ${file.sha}`, "", "----- outline -----", file.text].join("\n");
    },
  },
  {
    name: "save_outline",
    title: "Save the outline",
    description:
      "Replaces the talk's outline. Every presenter on the talk may edit it. Requires the version from read_outline (leave it out only when there is no outline yet), so someone else's newer edit is never overwritten.",
    inputSchema: {
      type: "object",
      properties: {
        content: { type: "string", description: "The complete new outline, in Markdown" },
        version: { type: "string", description: "The version from read_outline" },
        summary: { type: "string", description: "One sentence on what changed" },
      },
      required: ["content", "summary"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    async run(env, user, args) {
      const { deck } = await loadDeck(env);
      if (!String(args.content).trim()) throw new ToolError("Refusing to save an empty outline.");
      const path = outlinePath(deck);
      const current = await getFile(env, path);
      if (current && current.sha !== args.version) {
        throw new ToolError(
          args.version
            ? "The outline changed since you read it. Call read_outline again, reapply your change, and save."
            : "This talk already has an outline. Call read_outline, edit that version, and save with its version."
        );
      }
      const result = await putFile(env, user, deck, path, args.content, `Outline: ${args.summary}`, current && current.sha);
      return `Saved the outline. New version: ${result.content.sha}.`;
    },
  }
);

// Tools that work across talks. Offered only on a person's one-link URL.
const TALK_TOOLS = [
  {
    name: "list_talks",
    title: "List talks",
    description: "Lists the talks (deck folders) this presenter can open, with their titles. Pass a folder name as talk to the other tools.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async run(env, user, args, ctx) {
      return `Talks you can open:\n${talkList(await listTalks(env, ctx.entry))}`;
    },
  },
  {
    name: "new_talk",
    title: "Start a new talk",
    organizerOnly: true,
    description:
      "Creates a new talk: a deck folder with the same look, themes and house rules as an existing talk. " +
      "Start from an outline (start: outline) to plan first, or from a draft deck (start: deck) with a list of sections and owners. " +
      "Only the organizer (the person whose access covers every talk) can do this. Confirm the folder name, title and people with the presenter first.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Folder name: letters, numbers and dashes, such as 2027-04-aall-panel" },
        title: { type: "string", description: "The talk's title" },
        subtitle: { type: "string", description: "Optional subtitle" },
        date: { type: "string", description: "Optional date as it should appear, such as 2027-04-15" },
        start: { type: "string", enum: ["outline", "deck"], description: "outline: begin with an outline and no slides; deck: begin with draft sections" },
        people: {
          type: "array",
          description: "Everyone presenting, including the presenter you're working for. Keys are short and lowercase, and must match their keys in other talks.",
          items: {
            type: "object",
            properties: { key: { type: "string" }, name: { type: "string" } },
            required: ["key", "name"],
            additionalProperties: false,
          },
        },
        outline: { type: "string", description: "Optional starting outline in Markdown (start: outline). Omit for a blank outline to fill in together." },
        sections: {
          type: "array",
          description: "For start: deck, the sections in order. Owner is a person's key or shared. Content is optional; a placeholder slide is used if omitted.",
          items: {
            type: "object",
            properties: { title: { type: "string" }, owner: { type: "string" }, content: { type: "string" } },
            required: ["title", "owner"],
            additionalProperties: false,
          },
        },
        based_on: { type: "string", description: "An existing talk to copy the look, themes and house rules from. Required when there is more than one talk." },
      },
      required: ["name", "title", "start", "people"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    async run(env, user, args, ctx) {
      if (!isOrganizer(ctx.entry)) {
        throw new ToolError("Only the organizer (the person whose access covers every talk) can start a new talk. Ask them to start it and add you to it.");
      }
      const name = String(args.name || "").trim();
      if (!isDeckName(name)) {
        throw new ToolError("Use a folder name made of letters, numbers and dashes, starting with a letter or number, such as 2027-04-aall-panel.");
      }
      const tree = await repoTree(env);
      if (tree.some((t) => t.path === name || t.path.startsWith(`${name}/`))) {
        throw new ToolError(`There is already a folder called ${name}. Pick another name.`);
      }
      const talks = await listTalks(env, ctx.entry, tree);
      let base = args.based_on ? String(args.based_on).trim() : talks.length === 1 ? talks[0].folder : null;
      if (!base) {
        throw new ToolError(`Which talk should the new one copy its look and house rules from? Pass based_on, one of:\n${talkList(talks)}`);
      }
      if (!talks.some((t) => t.folder === base)) throw new ToolError(`There is no talk called ${base}. Talks:\n${talkList(talks)}`);

      // People: the presenter you are working for is always included.
      const people = {};
      for (const p of args.people || []) {
        const key = String(p.key || "").trim().toLowerCase();
        if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(key) || key === "shared") throw new ToolError(`"${p.key}" can't be a person's key: use a short lowercase word, such as maria.`);
        people[key] = { name: String(p.name || key).trim() || key };
      }
      const baseEnv = { ...env, DECK_DIR: base };
      const { deck: baseDeck } = await loadDeck(baseEnv);
      if (!people[user]) people[user] = { name: (baseDeck.people[user] && baseDeck.people[user].name) || user };

      // Sections: none for an outline start; the listed ones (or one shared) for a deck start.
      const sections = [];
      const files = [];
      if (args.start === "deck") {
        const wanted = args.sections && args.sections.length ? args.sections : [{ title: "Opening", owner: "shared" }];
        wanted.forEach((sec, i) => {
          const owner = String(sec.owner || "shared").trim().toLowerCase();
          if (owner !== "shared" && !people[owner]) {
            throw new ToolError(`Section "${sec.title}" is owned by ${sec.owner}, who isn't in people. Add them or use shared.`);
          }
          const slug = String(sec.title || "section").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "section";
          const file = `sections/${String(i + 1).padStart(2, "0")}-${slug}.qmd`;
          const who = owner === "shared" ? "Shared" : people[owner].name;
          const content = String(sec.content || "").trim()
            ? sec.content
            : `## ${sec.title}\n\nPlaceholder: ${who} drafts this section.\n\n::: {.notes}\nbit: ${who}.\n⏱ ?\n:::\n`;
          sections.push({ file, title: String(sec.title), owner });
          files.push({ path: file, text: content });
        });
      } else if (args.start !== "outline") {
        throw new ToolError('start must be "outline" or "deck".');
      }
      const outlineAt = baseDeck.outline ? outlinePath(baseDeck) : OUTLINE_FILE;
      if (args.start === "outline") {
        files.push({ path: outlineAt, text: String(args.outline || "").trim() ? args.outline : outlineSkeleton(args.title, people) });
      }

      // The new deck.json and index.qmd, keeping the base talk's look.
      const deck = { title: String(args.title), format: baseDeck.format || "quarto", entry: "index.qmd", people, sections };
      if (baseDeck.theme) deck.theme = baseDeck.theme;
      if (baseDeck.outline) deck.outline = outlineAt;
      const names = Object.values(people).map((p) => p.name);
      const footer = `${names.join(" & ")} · ${args.title}`;
      const baseEntry = await getFile(baseEnv, entryPath(baseDeck));
      const format = formatBlock(baseEntry && baseEntry.text, footer) || "format:\n  revealjs:\n    slide-number: true";
      const header = [
        "---",
        `title: ${JSON.stringify(String(args.title))}`,
        ...(args.subtitle ? [`subtitle: ${JSON.stringify(String(args.subtitle))}`] : []),
        "author:",
        ...names.map((n) => `  - ${JSON.stringify(n)}`),
        ...(args.date ? [`date: ${JSON.stringify(String(args.date))}`] : []),
        "lang: en",
        format,
        "---",
        "",
        ...sections.map((s) => `{{< include ${s.file} >}}\n`),
      ].join("\n");
      files.push({ path: "deck.json", text: JSON.stringify(deck, null, 2) + "\n" });
      files.push({ path: "index.qmd", text: header.trimEnd() + "\n" });
      files.push({ path: "images/.gitkeep", text: "" }, { path: "suggestions/.gitkeep", text: "" });

      // Copied as-is from the base talk: its look and its rules. Never its
      // sections, notes, outline, suggestions or anything else.
      const COPY = [/^themes\//, /^_extensions\//, /^scripts\//, /^HOUSE-RULES\.md$/, /^handout\.css$/];
      for (const t of tree) {
        if (t.type !== "blob" || !t.path.startsWith(`${base}/`)) continue;
        const rel = t.path.slice(base.length + 1);
        if (COPY.some((re) => re.test(rel))) files.push({ path: rel, sha: t.sha });
      }

      await commitFiles({ ...env, DECK_DIR: name }, user, deck, files, `New talk ${name}: ${args.title}`);
      const others = Object.keys(people).filter((k) => k !== user);
      return [
        `Started ${name} ("${args.title}"), with the look and house rules of ${base}.`,
        args.start === "outline"
          ? "It begins with an outline and no slides yet: use read_outline and save_outline with this talk. When the outline is agreed, add sections with add_section."
          : `Sections:\n${sectionTable(deck, user)}`,
        `Use talk: "${name}" with the other tools. The first slide pictures appear about three minutes after the first save.`,
        others.length
          ? `For ${others.map((k) => people[k].name).join(" and ")} to open it, the organizer adds "${name}" to their decks list in the USERS setting in Cloudflare (a new co-presenter also needs their own entry and link; see SETUP.md). Their existing link then reaches this talk too.`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");
    },
  },
];

// -------------------------------------------------------------- MCP layer

const rpcResult = (id, result) => ({ jsonrpc: "2.0", id, result });
const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

// On a person's one-link URL every deck tool takes a talk argument (get_started's
// is optional: without it, it lists the talks).
function talkSchema(tool) {
  const schema = tool.inputSchema;
  return {
    ...schema,
    properties: {
      talk: { type: "string", description: "The talk's folder name, from list_talks or get_started" },
      ...schema.properties,
    },
    required: tool.name === "get_started" ? schema.required || [] : ["talk", ...(schema.required || [])],
  };
}

async function runInTalk(tool, env, user, args, ctx) {
  const { talk, ...rest } = args;
  if (talk === undefined || talk === null || talk === "") {
    const talks = await listTalks(env, ctx.entry);
    if (tool.name === "get_started") {
      return [
        `You are working for: ${user}`,
        "",
        "Talks you can open:",
        talkList(talks),
        "",
        "Ask the presenter which talk to work on (or whether to start a new one with new_talk), then call get_started again with talk.",
      ].join("\n");
    }
    throw new ToolError(`Say which talk: pass talk, one of:\n${talkList(talks)}`);
  }
  const folder = String(talk).trim();
  if (!isDeckName(folder) || !(await mayOpen(env, ctx.entry, folder))) {
    throw new ToolError(`There is no talk called ${talk} that you can open. Your talks:\n${talkList(await listTalks(env, ctx.entry))}`);
  }
  return tool.run({ ...env, DECK_DIR: folder }, user, rest, ctx);
}

async function handleRpc(msg, env, user, ctx) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return rpcError(msg && msg.id, -32600, "Invalid request");
  }
  const isNotification = msg.id === undefined || msg.id === null;
  if (isNotification) return null;

  switch (msg.method) {
    case "initialize": {
      const asked = msg.params && msg.params.protocolVersion;
      return rpcResult(msg.id, {
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions: ctx.talks ? TALKS_INSTRUCTIONS : INSTRUCTIONS,
      });
    }
    case "ping":
      return rpcResult(msg.id, {});
    case "tools/list":
      return rpcResult(msg.id, {
        tools: [
          ...(ctx.talks ? TALK_TOOLS.filter((t) => !t.organizerOnly || isOrganizer(ctx.entry)) : []),
          ...TOOLS.map((t) => ({ ...t, inputSchema: ctx.talks ? talkSchema(t) : t.inputSchema })),
        ].map(({ name, title, description, inputSchema, annotations }) => ({
          name,
          title,
          description,
          inputSchema,
          annotations: { title, ...annotations },
        })),
      });
    case "tools/call": {
      const params = msg.params || {};
      const talkTool = ctx.talks ? TALK_TOOLS.find((t) => t.name === params.name && (!t.organizerOnly || isOrganizer(ctx.entry))) : null;
      const tool = talkTool || TOOLS.find((t) => t.name === params.name);
      if (!tool) return rpcError(msg.id, -32602, `Unknown tool: ${params.name}`);
      try {
        const args = params.arguments || {};
        const out = talkTool
          ? await tool.run(env, user, args, ctx)
          : ctx.talks
            ? await runInTalk(tool, env, user, args, ctx)
            : await tool.run(env, user, args, ctx);
        const content = typeof out === "string" ? [{ type: "text", text: out }] : out;
        return rpcResult(msg.id, { content, isError: false });
      } catch (err) {
        const text = err instanceof ToolError ? err.message : `Something went wrong talking to GitHub: ${err.message}`;
        return rpcResult(msg.id, { content: [{ type: "text", text }], isError: true });
      }
    }
    default:
      return rpcError(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const upload = url.pathname.match(/^\/upload\/([^/]+)\/?$/);
    if (upload) {
      if (!env.GITHUB_REPO || !env.GITHUB_TOKEN) return new Response("Connector is not configured.\n", { status: 500 });
      return handleUpload(request, env, upload[1]);
    }
    const view = url.pathname.match(/^\/deck\/([^/]+)(?:\/(handout\.html|handout\.pdf))?\/?$/);
    if (view) {
      if (!env.GITHUB_REPO || !env.GITHUB_TOKEN) return new Response("Connector is not configured.\n", { status: 500 });
      return handleDeck(request, env, view[1], view[2]);
    }
    // /mcp/<secret> is every talk the person may open (or, for a person given as
    // a plain string, the deck at the repo root); /mcp/<secret>/<folder> one talk.
    const match = url.pathname.match(/^\/mcp\/([^/]+)(?:\/([^/]+))?\/?$/);
    if (!match) return new Response("Not found", { status: 404 });

    // A USERS secret that isn't valid JSON would otherwise make every link
    // "Not found", with no hint why. Say so; it reveals nothing about anyone.
    if (!usersReadable(env)) {
      return json(rpcError(null, -32603, "Connector is not configured: the USERS setting is not valid JSON. Check it with a JSON validator, fix it, and save it again."), 500);
    }
    const secret = safeDecode(match[1]);
    const entry = lookupUser(env, secret);
    if (!entry) return new Response("Not found", { status: 404 });
    const deck = match[2] === undefined ? "" : safeDecode(match[2]);
    if (deck === null || (deck !== "" && !isDeckName(deck))) return new Response("Not found", { status: 404 });

    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
    }
    if (!env.GITHUB_REPO || !env.GITHUB_TOKEN) {
      return json(rpcError(null, -32603, "Connector is not configured: GITHUB_REPO or GITHUB_TOKEN is missing."), 500);
    }
    const talks = deck === "" && talksMode(entry);
    if (!talks) {
      let allowed;
      try {
        allowed = await mayOpen(env, entry, deck);
      } catch {
        return json(rpcError(null, -32603, "Could not reach GitHub to check this deck. Try again."), 502);
      }
      if (!allowed) return new Response("Not found", { status: 404 });
    }

    const user = personOf(entry);
    const ctx = { origin: url.origin, secret, entry, talks };
    env = { ...env, DECK_DIR: deck };

    let body;
    try {
      body = await request.json();
    } catch {
      return json(rpcError(null, -32700, "Parse error"), 400);
    }

    if (Array.isArray(body)) {
      const replies = (await Promise.all(body.map((m) => handleRpc(m, env, user, ctx)))).filter(Boolean);
      return replies.length ? json(replies) : new Response(null, { status: 202 });
    }
    const reply = await handleRpc(body, env, user, ctx);
    return reply ? json(reply) : new Response(null, { status: 202 });
  },
};
