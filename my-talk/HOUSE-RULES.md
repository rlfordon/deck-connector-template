# House rules for this deck

Claude: read this before you change anything, and follow it.

## How the deck is built

- The deck is a Quarto reveal.js presentation. `index.qmd` holds the settings and pulls in the files under `sections/` in the order listed in `deck.json`.
- Each section file is plain Quarto markdown. A line starting with `## ` begins a new slide.
- Do not put a YAML header in a section file.

## Who can change what

- Every section has an owner, listed in `deck.json`.
- You may save changes only to sections owned by the person you are working for, or to sections marked `shared`.
- For anyone else's section, leave a suggestion. Do not paste their section into one of yours to get around this.

## Slide style

- Few words per slide. Prefer an image and a short line over a list.
- Tell a story. Each slide should move it forward.
- Images live in `images/`. Refer to them as `images/name.png`. When the presenter attaches a new image, add it with `upload_image`.

## Outline

- A talk may have an outline (`outline.md`, through `read_outline` and `save_outline`): the plan the presenters agree on, covering audience and goal, running order, who does what, and timing. Any presenter on the talk can edit it.
- The outline comes first. When the presenters agree on it, set up sections from it with `add_section`, giving each the owner the outline names.
- Once slides exist, the deck moves on from the outline. That's expected: don't rewrite either one to match the other unless a presenter asks.

## Layout

The deck uses Quarto's `clean-revealjs` format with a theme from `themes/`. These work in every theme:

- **Section opener:** a section file may start with a divider, such as `# How it works {.divider number="2"}`. The number is optional and shown as written.
- **Two columns:** `:::: {.columns .vrule}` with two `::: {.column width="47%"}` blocks, each headed `**Bold** *· short tag*`. Three columns: `31%` each.
- **Quoted text:** `::: {.excerpt}` with a first line `[Source]{.label}`.
- **Source line:** `::: {.srcline}` at the bottom of a slide.
- **Big number:** `[79%]{.stat-number} [what it measures]{.stat-label}`.
- **Screenshot or figure in a panel:** `::: {.figure-panel}` around the image.
- **Busy slide:** add `{.dense}` to the `##` heading, only when the content really needs it.
- **Image with text after it:** add `.nostretch` to the image, as in `![](images/fig.png){.nostretch width="80%"}`. Without it, reveal stretches a lone image to fill the slide, and when text follows, the image collapses or runs off the right edge.

## Theme

- The deck's look lives in `themes/`. `base.scss` holds the shared parts; each other file is a theme: **swiss** (the starting theme, and the safest choice), **modernist** (cobalt bars; for tech, AI and workshop talks), **mono** (all monospace, hacker-ish), **wayfinding** (signage style, for step-by-step workshops), **destijl** (Mondrian primaries, a new color for each section).
- Change the theme only when the presenter asks, since it changes every slide for every presenter. `read_theme` shows the themes, `use_theme` switches, `save_theme` edits one or creates a new one (set the same `$t-*` tokens as the others; read `base` first), and `upload_theme` adds a `.scss` file the presenter attaches.
- To match an organization's colors, change `$t-accent` in the theme. Text colors must reach 4.5:1 contrast on white; if a brand color is too light, use a darker shade for text and keep the brand color for bars and fills.
- After any theme change, check the slide pictures.

## Sharing the deck

- When the presenter wants the deck or the attendee handout as a file, get the links with `deck_link`, download the file with `curl` in code execution, and attach it. The handout (web page and PDF) leaves out speaker notes and backup slides. The full deck file includes the notes, so offer the handout for anything going to attendees.
- A backup slide goes under a heading such as `## Backup {visibility="uncounted"}` at the end of a section. The handout drops it and everything under it.

## Speaker notes

Every slide ends with a notes block containing two lines, in this order:

```
::: {.notes}
bit: what the presenter says or does here, in a sentence
⏱ where the clock should be, such as 4:00 to 7:00
:::
```

Keep both lines when you edit a slide, and add them to every new slide.

## Before you save

- Read the section again right before saving, so you are editing the current version.
- Say in the save summary what changed and why, in one sentence.
- After saving, the slide pictures take about three minutes to rebuild. Look at them and fix anything that overflows or looks wrong.
