# Setting up deck-connector for your talk

This guide gets you and a co-presenter writing one slide deck together, each from your own Claude chat. It uses two presenters and one talk to keep things simple. Once it works, adding more presenters or more talks takes a few minutes each (see the end of this guide). You don't need to write any code. Everything happens in your web browser except one optional Terminal command.

**Time:** about 45 minutes, done once by one person (the "organizer"). Your co-presenter only does Part 5.

**You'll need:**
- A GitHub account (free)
- A Cloudflare account (free; you'll make one in Part 3)
- Claude.ai, for each presenter

Keep a notes file open as you go. You'll collect four things along the way: a **GitHub token**, **one secret string per presenter**, your **Worker address**, and each presenter's **connector link**.

---

## Part 1. Make your deck repo (5 minutes)

1. Go to **https://github.com/rlfordon/deck-connector-template** and click the green **Use this template** button, then **Create a new repository**.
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
5. Open `my-talk` → `index.qmd` the same way, and change the title, the two author names and the `footer:` line. Commit.
6. Open `my-talk` → `HOUSE-RULES.md` and skim it. Every presenter's Claude reads this file first and follows it. Edit it now or later to describe your slide style.

Don't worry about adding sections now. Claude can add them later.

## Part 3. Make the keys (10 minutes)

**A GitHub token**, so the connector can save to your repo:

1. On GitHub, click your photo (top right) → **Settings** → **Developer settings** (bottom of the left menu) → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. Name it `deck-connector`. Set the expiration a few months out, past your talk date.
3. Under **Repository access**, choose **Only select repositories** and pick your deck repo.
4. Under **Permissions**, choose **Repository permissions** → **Contents** → **Read and write**. Leave everything else alone.
5. Click **Generate token** and copy it into your notes. GitHub shows it only once.

**A secret string for each presenter**, so the connector knows who's who. Each string should be long, random, and only letters and numbers. On a Mac, open Terminal and run this once per presenter:

```
openssl rand -hex 24
```

Or use a password manager's generator: 40 or more characters, letters and numbers only, no symbols. Label each string in your notes with the presenter's key (`maria: 3f9a...`).

## Part 4. Start the connector on Cloudflare (15 minutes)

1. Sign up or sign in at **https://dash.cloudflare.com**. The free plan is all you need.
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
   `"*"` gives the organizer every deck in the repo. The co-presenter gets just this one.

   Click **Deploy** (or **Save**) when you're done.
6. Find your Worker's address on its page. It looks like `https://deck-connector.something.workers.dev`. Copy it into your notes.
7. Write each presenter's **connector link** in your notes: the Worker address, then `/mcp/`, their string, `/`, and the deck folder:
   ```
   https://deck-connector.something.workers.dev/mcp/FIRST-STRING/my-talk
   ```

Treat these links like passwords. Anyone with one can edit that person's sections.

## Part 5. Connect Claude (5 minutes, each presenter)

Send your co-presenter their link privately, not in a shared document. Then each of you:

1. In Claude.ai, go to **Customize** → **Connectors** → **Add custom connector**.
2. Name it after the talk (e.g. "Spring talk deck") and paste your connector link. Save.
3. Start a new chat, make sure the connector is switched on, and type: **Get started with the deck.**

Claude should greet you by name and list the sections and who owns each. You're set.

**To send images to slides by attaching them in chat:** in Claude.ai settings, turn on code execution and allow network access to your Worker's domain (`deck-connector.something.workers.dev`). Without this everything else still works, but you'll have to add images to the repo's `my-talk/images/` folder on GitHub yourself.

---

## Things to try

- "Add a slide to my opening section about ___."
- "Show me the slides." (Pictures take about three minutes to appear after a save.)
- "Suggest a change to Sam's section." (Claude can't edit someone else's section, but it can leave them a suggestion.)
- "Give me the link to the whole deck."

**Changing how the deck looks:** the deck starts in the Swiss theme, and four more come with it. See [QUARTO.md](QUARTO.md) for pictures of each.

**Giving the talk and sharing it afterwards:** see [PRESENTING.md](PRESENTING.md).

## If something goes wrong

- **Claude says "Not found" or can't connect.** Check the connector link: no extra spaces, the right string, and `/my-talk` at the end. Check that `USERS` is pasted exactly, with straight quotes `"` rather than curly ones.
- **Claude says it can't save.** The GitHub token may be missing **Contents: Read and write**, may point at the wrong repo, or may have expired. Make a new one and replace `GITHUB_TOKEN`.
- **No slide pictures after several minutes.** Open the **Actions** tab in your deck repo. If "Slide previews" shows a red ✗, click it to see why. To force a rebuild, click **Slide previews** → **Run workflow**, tick **all**, and click **Run workflow**.
- **Cutting someone off:** remove their line from `USERS`. Their link stops working right away.

## Adding a presenter

Any number of people can work on a deck. For each new person:

1. In the deck's `deck.json`, add them under `"people"` (a key and a name), and make them the `"owner"` of any sections that are theirs.
2. Make a secret string for them (Part 3).
3. In Cloudflare, open the Worker → **Settings** → **Variables and Secrets** → edit `USERS`. Add an entry inside the `{ }` that names the talk folders they can open, separated from the entry before it by a comma:
   ```
   "THIRD-STRING": {"person": "lee", "decks": ["my-talk"]}
   ```
   Save and deploy.
4. Send them their connector link privately (Part 4, step 7). They do Part 5.

## Another talk

One setup can hold all your talks, each in its own folder, and each talk can have its own collaborators: Sam on one, Lee and Pat on the next. Each person sees only the talks you list for them, so Sam never sees Lee and Pat's deck.

1. **Make the folder** by copying `my-talk` under a new name. Use only letters, numbers and dashes, such as `2027-fall-cle`, and don't start the name with `_`. GitHub's website can't copy a folder, and the connector can't create one, so use one of these:
   - **Claude Code** on your computer: *"Copy my-talk to a new talk folder called 2027-fall-cle, clear out its sections, and push it."*
   - **GitHub Desktop:** clone the repo, copy the folder in Finder, then commit and push.
2. **Edit its `deck.json` and `index.qmd`** as in Part 2.
3. **Update `USERS`.** Your own entry has `"decks": ["*"]`, so you can already open every talk. Add the new folder name to each co-presenter's `decks` list, for example `"decks": ["my-talk", "2027-fall-cle"]`, and add an entry for anyone new.
4. **Connect.** Each person adds one more connector in Claude.ai, with the new folder name at the end of their link instead of `my-talk`, for example `.../mcp/FIRST-STRING/2027-fall-cle`. Name each connector after its talk so you can tell them apart.

You don't need a new token or Worker, and people already set up keep their secret strings.
