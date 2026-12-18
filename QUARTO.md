# About the slides: Quarto

Your deck is a **Quarto** presentation. [Quarto](https://quarto.org) is free software that turns plain-text files into web pages and documents. Here it turns the files in `my-talk/sections/` into a **reveal.js** slideshow that plays in a web browser. You never have to install or run Quarto yourself: GitHub builds the deck after every save and Claude gives you the link.

You also don't have to learn the format. Claude writes it for you. This page is for when you're curious, or want to change how the deck looks.

## The basics

Each section file is plain text, with a few markers:

```
## A slide title

Some text, or a list:

- first point
- second point

![](images/photo.png)

::: {.notes}
What I'll say on this slide (only I see this, in speaker view).
:::
```

- `## ` at the start of a line begins a new slide.
- `::: {.notes}` … `:::` holds speaker notes. Press **S** while presenting to open speaker view.
- Images live in `my-talk/images/`. Attach one in your Claude chat and ask Claude to add it.

Quarto can also do two-column layouts, points that appear one at a time, code, tables, and more. Ask Claude for what you want ("put the photo on the left and the quote on the right", "make these bullets appear one at a time"). For the full list, see the Quarto guide to [reveal.js presentations](https://quarto.org/docs/presentations/revealjs/).

**Presenting:** open the deck link Claude gives you and press **F** for full screen. **S** opens speaker view, **O** shows an overview of all the slides, and **E** switches to a printable layout (print to PDF from your browser).

## Changing the look

The look (colors, fonts, backgrounds) applies to the whole deck, so agree on it with your co-presenter first. There are three ways to change it.

**1. Ask Claude to design one.** This is the easiest. Describe what you want ("navy and cream, a serif font for headings, lots of white space", or "match our school colors, #BB0000 and gray"). Claude writes a theme file, saves it, and switches the deck to it. Check the slide pictures afterwards. You can keep several themes and ask Claude to switch between them.

**2. Use one of Quarto's built-in themes.** Quarto comes with 12: `default`, `simple`, `serif`, `sky`, `beige`, `solarized`, `dark`, `night`, `moon`, `blood`, `league` and `dracula`. You can see them in Quarto's [theme guide](https://quarto.org/docs/presentations/revealjs/themes.html). To pick one, open `my-talk/index.qmd` on GitHub, click the pencil, and add a `theme:` line under `revealjs:`, indented to match the lines around it:

```
format:
  revealjs:
    theme: simple
```

Commit the change. The new look shows up in about three minutes.

**3. Use a theme someone else made.** A Quarto theme is a single `.scss` file. You can download one and attach it in your Claude chat, and Claude adds it to the deck. Places to find them:

- Quarto's [theme guide](https://quarto.org/docs/presentations/revealjs/themes.html) explains how theme files work, if you'd like to adjust one yourself.
- Quarto's [extensions list](https://quarto.org/docs/extensions/) includes complete slide styles from the community, such as [clean-revealjs](https://github.com/grantmcdermott/quarto-revealjs-clean). These are bigger than a single theme file and need a computer with Quarto installed (or Claude Code) to add. Often it's easier to ask Claude to make a theme "in the style of" one you like.

Attaching files needs code execution switched on in Claude.ai. See Part 5 of [SETUP.md](SETUP.md).
