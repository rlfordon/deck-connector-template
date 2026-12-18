# deck-connector

Plan and write a slide deck with your co-presenters, each of you working from your own Claude chat. Each of you owns your own sections: Claude can edit yours and the shared ones, and leaves suggestions on everyone else's. After each save you get pictures of the slides and a link to the whole deck.

- **Any number of presenters per deck.** The example has two, but three or more works the same way, each with their own sections.
- **Many talks, one setup, one link.** Your repo holds a folder for each talk, and you choose who can open which. Start a new talk by asking Claude, from an outline or straight into a draft deck. Each person has one connector link that reaches all of their talks, and co-presenters see only their own.

## Why bother?

Claude can already make slides. I built this because the way it does that didn't fit how I give talks.

- **Claude's own slides look like Claude's slides.** They drift toward the same look (cream backgrounds, warm serif type, terracotta accents) and carry too many words. Here, the look comes from a theme, not from the chat. The house rules hold Claude to a few words per slide, and every theme meets accessibility contrast standards and keeps text above a minimum size.
- **One look across all my talks.** The themes live in my repo, and each new talk starts from a copy of them, so my talks look like mine from one year to the next. I don't have to describe my style again in every chat.
- **Co-presenting across organizations.** My co-presenters are usually at other institutions: no shared drive, no shared institutional Claude account, and they don't use Quarto. Before this I tried PDFs, Word round trips, converting to PowerPoint and back, and a browser-based review copy. Every one of those ended with someone merging changes by hand. Now each of us works in our own Claude, on the real deck. Each of us edits only our own sections, and nobody overwrites anyone else's work.
- **Everyone brings their own knowledge bank.** Many presenters have years of decks, notes and sources, often already in a Claude Project. Because each presenter works in their own Claude, each can draw on their own material when writing their sections, without handing their archive to anyone.
- **Plan first, then slides.** I start every talk with an outline my co-presenters and I agree on. Here the outline sits next to the deck, any of us can edit it through our own Claude, and once we agree, Claude turns it into sections with owners. After that the deck moves on from the outline, and that's fine.
- **Claude sees what it made.** After each save, Claude gets pictures of the slides, so it can catch text that runs off the edge before you do.
- **Plain text that you own.** The deck is text files in your own GitHub repo. Every change is kept in its history, slides are easy to reuse in the next talk, and you aren't locked into a slide service.
- **A link, not a file.** The finished deck is a web page. Present from any browser, send attendees the link, or print it to PDF.

## How a talk comes together

1. **Set up once.** Make your own copy of this template and connect Claude: [SETUP.md](SETUP.md). It's click-by-click, takes about 45 minutes, and needs no coding. Each presenter ends up with one connector link that reaches all of their talks.
2. **Start a talk.** Ask Claude: *"Start a new talk with Sam about ___. Let's begin with an outline."* Or skip straight to a draft deck with sections for each of you. Then let your co-presenters into it with one line in your Cloudflare settings. See [Another talk](SETUP.md#another-talk).
3. **Agree on the outline.** Each of you works on it through your own Claude: audience, running order, who does what, timing.
4. **Turn it into sections.** Ask Claude to set up a section for each part of the outline, each owned by the presenter doing it.
5. **Write your sections.** Each of you drafts your own sections with your own Claude, and leaves suggestions on the others'. Pictures of the slides come back after every save.
6. **Settle the look.** Five themes come with the deck, and you can match your organization's colors or have Claude design one: [QUARTO.md](QUARTO.md).
7. **Give the talk and share it.** Rehearse in speaker view, present in the room or on Zoom, and send attendees a handout with your speaker notes removed: [PRESENTING.md](PRESENTING.md).

## Get started

Click **Use this template** → **Create a new repository**, make it **Private**, and follow [SETUP.md](SETUP.md).

### The guides

- **[SETUP.md](SETUP.md):** setting up, connecting Claude, adding presenters, starting another talk, rearranging sections, and fixing problems.
- **[QUARTO.md](QUARTO.md):** what the slide files look like, the five themes (with pictures), matching your colors, and making your own theme.
- **[PRESENTING.md](PRESENTING.md):** rehearsing, presenting in the room or on Zoom, and sharing the slides and handout afterwards.

### What's in here

- `my-talk/`: the example talk. `deck.json` lists the presenters and who owns each section, `HOUSE-RULES.md` is what every presenter's Claude follows, and `sections/` holds the slides. A talk started from an outline also has `outline.md`. Each new talk gets its own folder like this one.
- `_connector/`: the connector itself (`worker.js`), which you paste into Cloudflare during setup. Its [README](_connector/README.md) explains how it works and lists every tool Claude gets.
- `.github/`, `scripts/` and `_handout/`: after each change, take a picture of every slide and build the attendee handout.

## Credits

**Built with** [Quarto](https://quarto.org) and [reveal.js](https://revealjs.com) for the slides, [Playwright](https://playwright.dev) for the slide pictures, [Cloudflare Workers](https://workers.cloudflare.com) to run the connector, and the [Model Context Protocol](https://modelcontextprotocol.io) to connect it to Claude. The slide themes are built on Grant McDermott's [clean-revealjs](https://github.com/grantmcdermott/quarto-revealjs-clean) format (MIT; its license is in `my-talk/_extensions/grantmcdermott/clean/`). Their idea of following a named design tradition comes from John Hartnup's [AI event posters](https://john.hartnup.uk/2026/06/07/ai-event-posters.html). Their fonts come from [Google Fonts](https://fonts.google.com). Thanks to the people who make them.

## License

MIT. See [LICENSE](LICENSE).
