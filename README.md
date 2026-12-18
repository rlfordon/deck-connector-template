# deck-connector

Write a slide deck with a co-presenter, each of you working from your own Claude chat. Each of you owns your own sections: Claude can edit yours and the shared ones, and leaves suggestions on the other person's. After each save you get pictures of the slides and a link to the whole deck.

**To use it:** click **Use this template** → **Create a new repository**, make it **Private**, and follow **[SETUP.md](SETUP.md)**. It's click-by-click, takes about 45 minutes, and needs no coding.

What's in here:

- `my-talk/`: your deck. `deck.json` lists the presenters and who owns each section. `HOUSE-RULES.md` is what every presenter's Claude follows. `sections/` holds the slides.
- [QUARTO.md](QUARTO.md): what the slide files look like, how to present, and the five themes that come with the deck (with pictures).
- `_connector/`: the connector itself (`worker.js`), which you paste into Cloudflare during setup. Its [README](_connector/README.md) explains how it works.
- `.github/` and `scripts/`: take a picture of every slide after each change.

## Credits

**Built with** [Quarto](https://quarto.org) and [reveal.js](https://revealjs.com) for the slides, [Playwright](https://playwright.dev) for the slide pictures, [Cloudflare Workers](https://workers.cloudflare.com) to run the connector, and the [Model Context Protocol](https://modelcontextprotocol.io) to connect it to Claude. The slide themes are built on Grant McDermott's [clean-revealjs](https://github.com/grantmcdermott/quarto-revealjs-clean) format (MIT; its license is in `my-talk/_extensions/grantmcdermott/clean/`). Their idea of following a named design tradition comes from John Hartnup's [AI event posters](https://john.hartnup.uk/2026/06/07/ai-event-posters.html). Their fonts come from [Google Fonts](https://fonts.google.com). Thanks to the people who make them.

## License

MIT. See [LICENSE](LICENSE).
