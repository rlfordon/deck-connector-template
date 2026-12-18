# deck-connector

A small MCP server that lets Claude (in Claude.ai, the desktop app, or a Project) read and edit a shared slide deck kept in a private GitHub repo. Each presenter adds it to Claude as a custom connector using their own private URL.

The repo can hold one deck at its root, or many decks, one per top-level folder (for example a `talks` repo with `2027-04-spring-talk/` and `2027-09-fall-talk/`). Each presenter is let into only the deck folders listed for them, all through one URL.

It is one file, `worker.js`, with no dependencies, and runs as a Cloudflare Worker (the free plan is enough). One Worker serves one repo, which can hold all of an organizer's talks.

## Set it up for your own talk

**Start with [SETUP.md](../SETUP.md).** It's a step-by-step guide, with no coding, that takes about 45 minutes. It starts by copying this whole repo with GitHub's "Use this template" button.

The rest of this page is reference: how the connector works and what it expects.

## What Claude can do with it

| Tool | What it does |
|---|---|
| `list_talks` | The talks (deck folders) this person may open *(one-link URL only)* |
| `new_talk` | Start a talk: a new deck folder with the look and house rules of an existing one, beginning from an outline or a draft deck. Organizer only *(one-link URL only)* |
| `get_started` | Who you are, the sections and their owners, the house rules, preview status. On the one-link URL without a talk, lists the talks |
| `read_outline` / `save_outline` | The talk's outline (`outline.md`); any presenter on the talk may edit it |
| `read_section` | Source of one section, plus its version |
| `save_section` | Replace a section you own (or a shared one); refuses stale versions |
| `add_section` | Create a new section (yours, shared, or set up for another presenter) and place it in the deck order |
| `suggest_change` | Leave a suggestion on someone else's section |
| `list_suggestions` / `resolve_suggestion` | Read and close suggestions |
| `list_slides` / `view_slides` | Slide list, and pictures of slides as they render |
| `deck_link` | A link that opens the latest rendered deck in the presenter's browser, optionally at a section, plus links to the attendee handout (`/handout.html`, `/handout.pdf`) |
| `list_images` | Image files available to use |
| `upload_image` | A one-time link Claude uses to send an attached image straight to `images/` |
| `read_theme` / `save_theme` | Read a theme, or edit one or create a new one in the deck's `themes/` folder; switches the deck to it in `index.qmd` |
| `use_theme` | Switch the deck to another theme already in `themes/` |
| `upload_theme` | A one-time link Claude uses to send an attached `.scss` theme file to `themes/` |

## Seeing the deck

After every save the previews job renders the whole deck as one self-contained file (`deck.html` on the `previews` branch; `<deck folder>/deck.html` when the repo holds deck folders). The Worker serves it at `/deck/<token>`. Claude hands out that link: `get_started` and `deck_link` return it, and `save_section` returns it opened at the section just saved. The token is signed with the presenter's secret but is not the secret, so the link can only view, never edit, and stops working when the presenter is removed from `USERS`. It names its deck folder, so it cannot be changed to open another deck, and it stops working if that deck is taken off the presenter's list. The same job builds an attendee handout with speaker notes and backup slides removed (`handout.html` and `handout.pdf`, from `scripts/render-handout.sh` and `_handout/` when the repo has them), and the Worker serves it under the same token at `/deck/<token>/handout.html` and `/deck/<token>/handout.pdf`.

## Adding images

When a presenter attaches an image in Claude.ai, the file sits in Claude's code-execution environment. `upload_image` returns a signed link good for 30 minutes, and Claude runs `curl` there to send the file to the Worker, which commits it to the deck's `images/`. The image never passes through Claude's own output.

This needs, in each presenter's Claude.ai settings, code execution turned on and the Worker's domain (`deck-connector.<your-subdomain>.workers.dev`) allowed for its network access. Links are signed with the presenter's own secret, so removing them from `USERS` also voids their links. Images are capped at 10 MB, and an existing image is never overwritten.

## What the deck repo needs

Each deck, whether it is the repo root or a deck folder, has:

- `deck.json`: title, `format` (`quarto` or `html`), people, and the ordered list of sections with an `owner` each (a person key, or `shared`).
- `HOUSE-RULES.md`: instructions every Claude reads first.
- Optionally an outline: `outline.md`, or the Markdown file named by `outline` in `deck.json` (such as `notes/outline.md`). Any presenter on the talk can edit it with `save_outline`, so it can't be the house rules or a suggestion.
- `sections/`: one file per section.
- Optionally a theme: `theme` in `deck.json` names the current one (the template uses `themes/swiss.scss`, with `themes/base.scss` shared by all of them). Without it, `save_theme` creates `theme.scss`.
- For Quarto decks, `index.qmd` with one `{{< include sections/... >}}` line per section and nothing else between them. Paths in `deck.json` and `index.qmd` are relative to the deck, so a deck folder can be moved into a bigger repo unchanged.
- `scripts/` (optional in a deck folder): `build.py` and `make-previews.mjs`, which build the slide pictures.

The connector also works with a single deck at the root of a repo, but the slide-pictures workflow in this repo is written for deck folders, so the deck-folder layout is the one to use. A repo of deck folders, such as `talks`, looks like this (this repo is one):

```
talks/
  .github/workflows/previews.yml   from this repo
  scripts/                         from this repo
  _connector/                      the connector's code; never opened as a deck
  _notes/                          private notes; the connector never opens it
  2027-04-spring-talk/             a deck folder, laid out as above
  2027-09-fall-talk/
```

A deck folder is any top-level folder with a `deck.json` whose name uses only letters, numbers, `.`, `_` and `-`, and does not start with `_` or `.`. So `_notes`, `.github` and anything starting with `_` can never be opened as a deck. The previews job finds which deck folders changed, builds each one the same way as a single-deck repo, and puts its pictures under `<deck folder>/` on the `previews` branch, leaving the other decks' pictures alone. A deck folder that has its own `scripts/` uses them; otherwise the repo's `scripts/` are used. Saves to suggestions and `.md` files do not trigger a build. To rebuild every deck (after changing `scripts/`, say), run the workflow by hand from the Actions tab with "all" ticked.

The GitHub token can read the whole repo, so the Worker is what keeps a presenter inside their deck folders: every file name Claude sends is checked, and anything that would climb out of the deck folder (`..`, a leading `/`, backslashes, or the same written with `%` codes) is refused. The tests try these attacks.

## Deploy

1. **GitHub token.** At github.com → Settings → Developer settings → Fine-grained tokens, create a token limited to the deck repo with **Contents: Read and write**.
2. **Secrets for people.** Make one long random string per person, for example with `openssl rand -hex 24`.
3. **Worker.** In the Cloudflare dashboard, create a Worker named `deck-connector` and paste in `worker.js`. (With Node installed, `npx wrangler deploy` from `_connector/` does the same.)
4. **Settings → Variables and Secrets** on the Worker:
   - `GITHUB_REPO` (text): `owner/repo`
   - `GITHUB_BRANCH` (text, optional): defaults to `main`
   - `GITHUB_TOKEN` (secret): the token from step 1
   - `USERS` (secret): who each string belongs to, and which decks they may open. For a repo with one deck at its root: `{"<alice's string>": "alice", "<bob's string>": "bob"}`. For a repo of deck folders, list the folders per person: `{"<alice's string>": {"person": "alice", "decks": ["*"]}, "<bob's string>": {"person": "bob", "decks": ["2027-04-spring-talk"]}}`. `"*"` means every deck folder (for the owner). The person must match a key under `people` in that deck's `deck.json`.
5. **Add to Claude.** Customize → Connectors → Add custom connector, with the URL `https://deck-connector.<your-subdomain>.workers.dev/mcp/<your string>`. For a person with a `decks` list, this one URL reaches every talk on it: each tool takes a `talk` argument, and `get_started` without one lists the talks. (A URL ending in `/<deck folder>` opens just that talk, as in earlier versions; for a person given as a plain string, the bare URL opens the deck at the repo root.)

Treat each person's URL like a password. To cut someone off, remove their entry from `USERS`; to take one deck away, remove it from their `decks` list. A request for a deck not on the list gets "Not found".

## Test

```
node _connector/test/worker.test.mjs
```

The tests run the Worker against an in-memory stand-in for GitHub; they need no network or accounts. Without Node, Deno works too:

```
deno run --allow-read --no-check _connector/test/worker.test.mjs
```

## Limits

- Image uploads need Claude's code execution, with network access to the Worker (see Adding images).
- Slide pictures lag a save by about three minutes.
- One Worker serves one repo. Keep every talk as a folder in that repo rather than a repo per talk.
- Right after a suggestion is left or closed, the deck's pictures are reported as "rebuilding" even though nothing is being built (suggestions do not trigger a build). The message clears after the next save that does.

## License

MIT. See [LICENSE](../LICENSE).
