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

The look (colors, fonts, layout details) applies to the whole deck, so agree on it with your co-presenter first. Then just ask Claude: "switch the deck to wayfinding." The new look shows up in about three minutes.

### The themes included

Your deck starts in **Swiss**. Five themes come with it, each based on a named design tradition. All of them pass accessibility contrast standards (WCAG AA), and all of them support the same slide layouts (dividers, columns, big numbers, quotes, figure panels), so you can switch at any point without rewriting slides.

**Swiss:** strict grid, flush-left type, black plus one red. The safest choice for anything.

![Four sample slides in the Swiss theme](docs/themes/swiss.jpg)

**Modernist:** geometric type, cobalt bars and bands, numbered sections. Good for tech, AI and workshop talks.

![Four sample slides in the Modernist theme](docs/themes/modernist.jpg)

**Mono:** all monospace on white, bold in reverse video, a block cursor after headings. For tech talks with a hacker-ish tone.

![Four sample slides in the Mono theme](docs/themes/mono.jpg)

**Wayfinding:** like transit signage, with headings on black sign panels, a signal-yellow stripe, and arrows for bullets. Built for step-by-step workshops and legible from the back row.

![Four sample slides in the Wayfinding theme](docs/themes/wayfinding.jpg)

**De Stijl:** Mondrian's black lines and primary colors. Each section takes the next color, so the audience can tell where they are in a long workshop.

![Four sample slides in the De Stijl theme](docs/themes/destijl.jpg)

### Matching your organization's colors

Every theme has one accent color. Ask Claude to change it ("use our school color, #0B3D91, as the accent"). Text in the accent color has to stay readable (4.5:1 contrast on white), and Claude checks this. If your color is too light, Claude uses a darker shade for text and keeps your color for bars and fills.

### Making your own theme, or using someone else's

- **Ask Claude to design one.** Describe what you want ("navy and cream, a serif font for headings, lots of white space"). Claude writes it as a new theme alongside the others, so you can always switch back.
- **Use a theme file someone else made.** A theme is a single `.scss` file. Attach it in your Claude chat and Claude adds it to the deck, adjusting it to work with the deck's layouts if needed. (This needs code execution switched on in Claude.ai; see Part 5 of [SETUP.md](SETUP.md).)
- **Learn how themes work:** Quarto's [theme guide](https://quarto.org/docs/presentations/revealjs/themes.html) explains the format, and its [extensions list](https://quarto.org/docs/extensions/) has more slide styles from the community.

The themes here are built on Grant McDermott's [clean-revealjs](https://github.com/grantmcdermott/quarto-revealjs-clean) format (included in `my-talk/_extensions/`).
