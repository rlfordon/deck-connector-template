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
- The look of the deck (colors, fonts) lives in `theme.scss` and applies to every slide. Change it with `save_theme` only when the presenter asks, and check the slide pictures afterwards.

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
