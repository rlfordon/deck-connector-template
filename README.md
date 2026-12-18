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
- **Claude sees what it made.** After each save, Claude gets pictures of the slides, so it can catch text that runs off the edge before you do.
- **Plain text that you own.** The deck is text files in your own GitHub repo. Every change is kept in its history, slides are easy to reuse in the next talk, and you aren't locked into a slide service.
- **A link, not a file.** The finished deck is a web page. Present from any browser, send attendees the link, or print it to PDF.

## Get started

**To use it:** click **Use this template** → **Create a new repository**, make it **Private**, and follow **[SETUP.md](SETUP.md)**. It's click-by-click, takes about 45 minutes, and needs no coding.

What's in here:

- `my-talk/`: your deck. `deck.json` lists the presenters and who owns each section. `HOUSE-RULES.md` is what every presenter's Claude follows. `sections/` holds the slides.
- [QUARTO.md](QUARTO.md): what the slide files look like, how to present, and the five themes that come with the deck (with pictures).
- [PRESENTING.md](PRESENTING.md): rehearsing, presenting in the room or on Zoom, and sharing the slides afterwards (PDF, web version, resource list).
- `_connector/`: the connector itself (`worker.js`), which you paste into Cloudflare during setup. Its [README](_connector/README.md) explains how it works.
- `.github/`, `scripts/` and `_handout/`: after each change, take a picture of every slide and build the attendee handout.

## Credits

**Built with** [Quarto](https://quarto.org) and [reveal.js](https://revealjs.com) for the slides, [Playwright](https://playwright.dev) for the slide pictures, [Cloudflare Workers](https://workers.cloudflare.com) to run the connector, and the [Model Context Protocol](https://modelcontextprotocol.io) to connect it to Claude. The slide themes are built on Grant McDermott's [clean-revealjs](https://github.com/grantmcdermott/quarto-revealjs-clean) format (MIT; its license is in `my-talk/_extensions/grantmcdermott/clean/`). Their idea of following a named design tradition comes from John Hartnup's [AI event posters](https://john.hartnup.uk/2026/06/07/ai-event-posters.html). Their fonts come from [Google Fonts](https://fonts.google.com). Thanks to the people who make them.

## License

MIT. See [LICENSE](LICENSE).
