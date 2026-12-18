# deck-connector

A small MCP server that lets Claude (in Claude.ai, the desktop app, or a Project) read and edit a shared slide deck kept in a private GitHub repo. Each presenter adds it to Claude as a custom connector using their own private URL.

The repo can hold one deck at its root, or many decks, one per top-level folder (for example a `talks` repo with `2027-04-spring-talk/` and `2027-09-fall-talk/`). Each presenter is let into only the deck folders listed for them.

It is one file, `worker.js`, with no dependencies, and runs as a Cloudflare Worker (the free plan is enough). Each group of presenters runs its own copy, pointed at its own deck repo.

## Set it up for your own talk

You need a GitHub account, a free Cloudflare account, and Claude.ai with custom connectors. Plan on 30 to 45 minutes.

1. **Make your deck repo.** Create a new **private** GitHub repo (for example `talks`) and copy everything inside [`starter/`](starter/) into it, including the hidden `.github` folder. It holds one example deck, `my-talk/`.
2. **Make it yours.** Rename `my-talk/` to something like `2027-04-spring-talk`. In its `deck.json`, change the title, the `people` (a short key and a name for each presenter), and the owner of each section. Update the title and author in `index.qmd`, and read `HOUSE-RULES.md`: it is what every presenter's Claude follows, so put your conventions there.
3. **Check the slide pictures.** After your first push, open the repo's Actions tab: the "Slide previews" job runs (about three minutes), and a `previews` branch appears when it finishes.
4. **Deploy the connector** as described under [Deploy](#deploy) below, with `GITHUB_REPO` set to your repo.
5. **Give each presenter their link** (their own secret plus the deck folder). Each adds it to Claude as a custom connector, starts a chat, and says "get started with the deck".

For another talk later, add another deck folder next to the first and add it to each presenter's `decks` list.

## What Claude can do with it

| Tool | What it does |
|---|---|
| `get_started` | Who you are, the sections and their owners, the house rules, preview status |
| `read_section` | Source of one section, plus its version |
| `save_section` | Replace a section you own (or a shared one); refuses stale versions |
| `add_section` | Create a new section you own and place it in the deck order |
| `suggest_change` | Leave a suggestion on someone else's section |
| `list_suggestions` / `resolve_suggestion` | Read and close suggestions |
| `list_slides` / `view_slides` | Slide list, and pictures of slides as they render |
| `deck_link` | A link that opens the latest rendered deck in the presenter's browser, optionally at a section |
| `list_images` | Image files available to use |
| `upload_image` | A one-time link Claude uses to send an attached image straight to `images/` |
| `read_theme` / `save_theme` | Read and change the deck's look (`theme.scss`); switches it on in `index.qmd` |

## Seeing the deck

After every save the previews job renders the whole deck as one self-contained file (`deck.html` on the `previews` branch; `<deck folder>/deck.html` when the repo holds deck folders). The Worker serves it at `/deck/<token>`. Claude hands out that link: `get_started` and `deck_link` return it, and `save_section` returns it opened at the section just saved. The token is signed with the presenter's secret but is not the secret, so the link can only view, never edit, and stops working when the presenter is removed from `USERS`. It names its deck folder, so it cannot be changed to open another deck, and it stops working if that deck is taken off the presenter's list.

## Adding images

When a presenter attaches an image in Claude.ai, the file sits in Claude's code-execution environment. `upload_image` returns a signed link good for 30 minutes, and Claude runs `curl` there to send the file to the Worker, which commits it to the deck's `images/`. The image never passes through Claude's own output.

This needs, in each presenter's Claude.ai settings, code execution turned on and the Worker's domain (`deck-connector.<your-subdomain>.workers.dev`) allowed for its network access. Links are signed with the presenter's own secret, so removing them from `USERS` also voids their links. Images are capped at 10 MB, and an existing image is never overwritten.

## What the deck repo needs

Each deck, whether it is the repo root or a deck folder, has:

- `deck.json`: title, `format` (`quarto` or `html`), people, and the ordered list of sections with an `owner` each (a person key, or `shared`).
- `HOUSE-RULES.md`: instructions every Claude reads first.
- `sections/`: one file per section.
- Optionally `theme.scss` (or the path in `deck.json` under `theme`); `save_theme` creates it.
- For Quarto decks, `index.qmd` with one `{{< include sections/... >}}` line per section and nothing else between them. Paths in `deck.json` and `index.qmd` are relative to the deck, so a deck folder can be moved into a bigger repo unchanged.
- `scripts/` (optional in a deck folder): `build.py` and `make-previews.mjs`, which build the slide pictures.

The connector also works with a single deck at the root of a repo, but the slide-pictures workflow included here (`starter/.github/workflows/previews.yml`) is written for deck folders, so the deck-folder layout is the one to use. A repo of deck folders, such as `talks`, looks like this ([`starter/`](starter/) is a working example):

```
talks/
  .github/workflows/previews.yml   copied from starter/
  scripts/                         copied from starter/
  _Meta/                           private; the connector never opens it
  2027-04-spring-talk/             a deck folder, laid out as above
  2027-09-fall-talk/
```

A deck folder is any top-level folder with a `deck.json` whose name uses only letters, numbers, `.`, `_` and `-`, and does not start with `_` or `.`. So `_Meta`, `.github` and anything starting with `_` can never be opened as a deck. The previews job finds which deck folders changed, builds each one the same way as a single-deck repo, and puts its pictures under `<deck folder>/` on the `previews` branch, leaving the other decks' pictures alone. A deck folder that has its own `scripts/` uses them; otherwise the repo's `scripts/` are used. Saves to suggestions and `.md` files do not trigger a build. To rebuild every deck (after changing `scripts/`, say), run the workflow by hand from the Actions tab with "all" ticked.

The GitHub token can read the whole repo, so the Worker is what keeps a presenter inside their deck folders: every file name Claude sends is checked, and anything that would climb out of the deck folder (`..`, a leading `/`, backslashes, or the same written with `%` codes) is refused. The tests try these attacks.

## Deploy

1. **GitHub token.** At github.com → Settings → Developer settings → Fine-grained tokens, create a token limited to the deck repo with **Contents: Read and write**.
2. **Secrets for people.** Make one long random string per person, for example with `openssl rand -hex 24`.
3. **Worker.** In the Cloudflare dashboard, create a Worker named `deck-connector` and paste in `worker.js`. (With Node installed, `npx wrangler deploy` does the same from this folder.)
4. **Settings → Variables and Secrets** on the Worker:
   - `GITHUB_REPO` (text): `owner/repo`
   - `GITHUB_BRANCH` (text): `main`
   - `GITHUB_TOKEN` (secret): the token from step 1
   - `USERS` (secret): who each string belongs to, and which decks they may open. For a repo with one deck at its root: `{"<alice's string>": "alice", "<bob's string>": "bob"}`. For a repo of deck folders, list the folders per person: `{"<alice's string>": {"person": "alice", "decks": ["*"]}, "<bob's string>": {"person": "bob", "decks": ["2027-04-spring-talk"]}}`. `"*"` means every deck folder (for the owner). The person must match a key under `people` in that deck's `deck.json`.
5. **Add to Claude.** Customize → Connectors → Add custom connector, with the URL `https://deck-connector.<your-subdomain>.workers.dev/mcp/<your string>` for a deck at the repo root, or `https://deck-connector.<your-subdomain>.workers.dev/mcp/<your string>/<deck folder>` for a deck folder, for example `.../mcp/<bob's string>/2027-04-spring-talk`. Someone working on two decks adds two connectors, one per deck.

Treat each person's URL like a password. To cut someone off, remove their entry from `USERS`; to take one deck away, remove it from their `decks` list. A request for a deck not on the list gets "Not found".

## Test

```
node test/worker.test.mjs
```

The tests run the Worker against an in-memory stand-in for GitHub; they need no network or accounts. Without Node, Quarto's bundled Deno works too:

```
~/.local/quarto-*/bin/tools/aarch64/deno run --allow-read --no-check test/worker.test.mjs
```

## Limits

- Image uploads need Claude's code execution, with network access to the Worker (see Adding images).
- Slide pictures lag a save by about three minutes.
- One Worker serves one repo. Keep every talk as a folder in that repo rather than a repo per talk.
- Right after a suggestion is left or closed, the deck's pictures are reported as "rebuilding" even though nothing is being built (suggestions do not trigger a build). The message clears after the next save that does.

## License

MIT. See [LICENSE](LICENSE).
