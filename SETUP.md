# Setting up deck-connector for your talk

This guide gets you and a co-presenter writing one slide deck together, each from your own Claude chat. It uses two presenters and one talk to keep things simple. Once it works, adding more presenters or more talks takes a few minutes each (see the end of this guide). You don't need to write any code. Everything happens in your web browser except one optional Terminal command.

**Time:** about 45 minutes, done once by one person (the "organizer"). Your co-presenter only does Part 5.

**You'll need:**
- A GitHub account (free)
- A Cloudflare account (free; you'll make one in Part 3)
- Claude.ai, for each presenter. **If your Claude account comes through your institution** (a Team or Enterprise plan), an administrator may have to allow custom connectors before you can add one. A personal account (free or paid) works without that.

Keep a notes file open as you go. You'll collect four things along the way: a **GitHub token**, **one secret string per presenter**, your **Worker address**, and each presenter's **connector link**.

---

## Part 1. Make your deck repo (5 minutes)

1. Go to the template's page on GitHub (**https://github.com/rlfordon/deck-connector-template**) and click the green **Use this template** button, then **Create a new repository**.
2. Give it a name (for example `talks`) and choose **Private**. Click **Create repository**.
3. You now have your own copy. Your deck is in the folder `my-talk` (you can keep that name), and the connector's code is in `_connector`.

## Part 2. Put in your names (5 minutes)

All of this is done on github.com, in your new repo.

1. Open `my-talk` → `deck.json` and click the pencil icon to edit.
2. Under `"people"`, replace `alice` and `bob` with a short lowercase key for each of you, and `Alice`/`Bob` with your names. For example:
   ```
   "people": {
     "maria": { "name": "Maria" },
     "sam": { "name": "Sam" }
   },
   ```
3. Under `"sections"`, change each `"owner"` to one of those keys, or to `"shared"` for a section either of you can edit. Change the `"title"`s and the deck `"title"` at the top if you like.
4. Click **Commit changes**.
5. Open `my-talk` → `index.qmd` the same way, and change the title, the author names and the `footer:` line. Commit. (This is also where you change them later: no Claude tool edits `index.qmd`.)
6. Open `my-talk` → `HOUSE-RULES.md` and skim it. Every presenter's Claude reads this file first and follows it. Edit it now or later to describe your slide style.

Don't worry about adding sections now. Claude can add them later.

## Part 3. Make the keys (10 minutes)

**A GitHub token**, so the connector can save to your repo:

1. On GitHub, click your photo (top right) → **Settings** → **Developer settings** (bottom of the left menu) → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. Name it `deck-connector`. Set the expiration as far out as GitHub allows (a year, say), since one token serves all your talks. Put a reminder in your calendar a week before it expires: when it does, Claude can no longer save, and you'll need to make a new one and replace `GITHUB_TOKEN` (Part 4).
3. Under **Repository access**, choose **Only select repositories** and pick your deck repo.
4. Under **Permissions**, choose **Repository permissions** → **Contents** → **Read and write**. Leave everything else alone.
5. Click **Generate token** and copy it into your notes. GitHub shows it only once.

**A secret string for each presenter**, so the connector knows who's who. Each string should be long, random, and only letters and numbers. On a Mac, open Terminal and run this once per presenter:

```
openssl rand -hex 24
```

Or use a password manager's generator: 40 or more characters, letters and numbers only, no symbols. Label each string in your notes with the presenter's key (`maria: 3f9a...`).

## Part 4. Start the connector on Cloudflare (15 minutes)

1. Sign up or sign in at **https://dash.cloudflare.com**. The free plan is all you need. If Cloudflare asks you to choose a `workers.dev` subdomain, pick anything (your name, say). It becomes part of your Worker's address.
2. In the left menu, open **Workers & Pages** (under Compute), then click **Create** → **Create Worker** (pick the "Hello World" starter if asked).
3. Name it `deck-connector` and click **Deploy**.
4. Click **Edit code**. Delete all the sample code. In another tab, open your repo on GitHub, go to `_connector` → `worker.js`, and click the **Copy raw file** button (two overlapping squares, top right of the file). Paste it into Cloudflare, then click **Deploy**.
5. Go back to the Worker's page and open **Settings** → **Variables and Secrets**. Add three, clicking **Add** for each:

   | Type | Name | Value |
   |---|---|---|
   | Text | `GITHUB_REPO` | your GitHub name, a slash, and the repo name, e.g. `maria-lee/talks` |
   | Secret | `GITHUB_TOKEN` | the token from Part 3 |
   | Secret | `USERS` | see below |

   For `USERS`, paste this and fill in your strings and keys:
   ```
   {"FIRST-STRING": {"person": "maria", "decks": ["*"]}, "SECOND-STRING": {"person": "sam", "decks": ["my-talk"]}}
   ```
   `"*"` gives the organizer every deck in the repo. The co-presenter gets just this one. Each `"person"` must be **exactly** a key from `deck.json` (`maria`, not `Maria`), and a person keeps the same key in every talk.

   One misplaced quote or comma and no link works, so paste your finished `USERS` into any online JSON checker (search "JSON validator") before saving it. If it's still wrong, Claude reports that `USERS` is not valid.

   Click **Deploy** (or **Save**) when you're done.
6. Find your Worker's address on its page. It looks like `https://deck-connector.something.workers.dev`. Copy it into your notes.
7. Write each presenter's **connector link** in your notes: the Worker address, then `/mcp/`, then their string:
   ```
   https://deck-connector.something.workers.dev/mcp/FIRST-STRING
   ```
   This one link reaches every talk that person may open, now and later. Claude asks which talk you mean.

Treat these links like passwords. Anyone with one can edit that person's sections.

## Part 5. Connect Claude (5 minutes, each presenter)

Send your co-presenter their link privately, not in a shared document. Then each of you:

1. In Claude.ai, go to **Customize** → **Connectors** → **Add custom connector**.
2. Name it "Slide decks" (or anything you like) and paste your connector link. Save. You only do this once: the same connector reaches every talk you're part of.
   *Using a Claude Project?* Turn the connector on in a chat inside the Project, and Claude can draw on the Project's files (your past decks, notes and sources) while it writes your sections.
3. Start a new chat, make sure the connector is switched on, and type: **Get started with the deck.**

Claude lists your talks (just `my-talk` for now). Pick one, and Claude shows its sections and who owns each. You're set.

**To attach images, theme files and downloads in chat:** in Claude.ai's settings, turn on code execution (the option that lets Claude run code and create files), and add your Worker's domain (`deck-connector.something.workers.dev`) to the domains it may reach over the network. This lets Claude send a picture you attach straight into the deck, and hand you the deck or handout as a file. Without it, everything else still works, but you'll add images to `my-talk/images/` on GitHub yourself. On an institutional plan, an administrator may control this setting.

---

## Things to try

- "Add a slide to my opening section about ___."
- "Show me the slides." (Pictures take about three minutes to appear after a save.)
- "Suggest a change to Sam's section." (Claude can't edit someone else's section, but it can leave them a suggestion.)
- "Give me the link to the whole deck."
- "Start a new talk with Sam about ___. Let's begin with an outline." (Organizer only; see [Another talk](#another-talk).)

**Changing how the deck looks:** the deck starts in the Swiss theme, and four more come with it. See [QUARTO.md](QUARTO.md) for pictures of each.

**Giving the talk and sharing it afterwards:** see [PRESENTING.md](PRESENTING.md).

## If something goes wrong

- **Claude says "Not found" or can't connect.** Check the connector link: no extra spaces, the right string, and nothing after the string. Check that `USERS` has straight quotes `"` rather than curly ones, and that the `"person"` matches a key in that talk's `deck.json` exactly.
- **Claude says `USERS` is not valid.** A quote, comma or brace is missing. Paste it into a JSON checker, fix it, and save it again.
- **Claude says it can't save.** The GitHub token may be missing **Contents: Read and write**, may point at the wrong repo, or may have expired. Make a new one and replace `GITHUB_TOKEN`.
- **No slide pictures after several minutes.** Open the **Actions** tab in your deck repo. If "Slide previews" shows a red ✗, click it to see why. To force a rebuild, click **Slide previews** → **Run workflow**, tick **all**, and click **Run workflow**.
- **Cutting someone off:** remove their line from `USERS`. Their link stops working right away.

## Rearranging sections

Claude can add a section, including one for a co-presenter to fill in ("add a section called Case studies for Sam"). It can't delete, reorder or rename sections, or change who owns one. Do those on GitHub, in two files that have to agree:

- **`deck.json`:** the `"sections"` list sets the order, the titles and the owners.
- **`index.qmd`:** one `{{< include sections/... >}}` line per section, in the same order as `deck.json`.

To delete a section, remove it from both files, then delete its file in `sections/`. To reorder, move it in both lists. To change an owner, edit `"owner"` in `deck.json`.

## Adding a presenter

Any number of people can work on a deck. For each new person:

1. In the deck's `deck.json`, add them under `"people"` (a key and a name), and make them the `"owner"` of any sections that are theirs. Add their name to `author:` (and the `footer:` line, if you like) in `index.qmd`.
2. Make a secret string for them (Part 3).
3. In Cloudflare, open the Worker → **Settings** → **Variables and Secrets** → edit `USERS`. Add an entry inside the `{ }` that names the talk folders they can open, separated from the entry before it by a comma:
   ```
   "THIRD-STRING": {"person": "lee", "decks": ["my-talk"]}
   ```
   Save and deploy.
4. Send them their connector link privately (Part 4, step 7). They do Part 5. If they're already set up from another talk, skip steps 2 and 4: add the talk to their `decks` list, and their existing link reaches it.

## Another talk

One setup holds all your talks, each in its own folder, and each talk can have its own collaborators: Sam on one, Lee and Pat on the next. Each person sees only the talks you list for them, so Sam never sees Lee and Pat's deck.

1. **Ask Claude to start it.** In a chat with the connector on, say something like: *"Start a new talk called 2027-fall-cle, 'AI and the Duty of Competence', with Lee and Pat, based on my-talk. Let's begin with an outline."* Or begin with slides instead: *"…and set up a draft deck with an opening (shared), a section for Lee and a section for Pat."* Claude creates the folder with the same look and house rules as the talk it's based on. Only the organizer (the person with `"*"`) can start a talk.
2. **Outline or deck.** An outline-first talk has an outline (`outline.md`) and no slides yet. Every presenter on the talk can read and edit it through Claude. When you've agreed on it, ask Claude to set up sections from it. A deck-first talk starts with the sections you named, each with a placeholder slide.
3. **Let your co-presenters in.** In Cloudflare, edit `USERS`: add the new folder name to each co-presenter's `decks` list, for example `"decks": ["my-talk", "2027-fall-cle"]`, and add an entry for anyone new (see Adding a presenter). Their existing link then reaches the new talk; nobody adds another connector.

You don't need a new token, Worker or connector.

**Themes:** each talk has its own copy of the themes, taken from the talk it was based on. Changing a theme in one talk doesn't change the others.

**Retiring a talk:** remove its name from people's `decks` lists. To remove it entirely, delete the folder. Its slide pictures disappear from the `previews` branch at the next build.
