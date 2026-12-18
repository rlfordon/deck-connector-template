# Presenting and sharing your deck

Your deck is a web page, so you present it from a browser. Afterwards, you share a handout with your speaker notes removed. This page covers the days before the talk, the talk itself, and what to send people afterwards.

## Before the talk

- **Rehearse in speaker view.** Open your deck link and press **S**. A second window opens with your notes, the next slide, and a timer. If your notes include target times (the starter's notes have a ⏱ line), you can see at a glance whether you're running long.
- **Decide who advances the slides.** With co-presenters, the simplest plan is for one person to run the slides for the whole talk while the others say "next slide". The other plan is to hand over screen sharing at each section, which takes rehearsal.
- **Get a backup copy.** Conference Wi-Fi fails. Ask Claude: *"Give me the deck as a file."* Claude downloads it and attaches it in the chat. The file holds everything, fonts and pictures included, and opens in any browser with no internet connection. Get a fresh copy after any last-minute change. (This uses the same Claude.ai setting as attaching images; see Part 5 of [SETUP.md](SETUP.md). Without it, see [Getting the files from GitHub](#getting-the-files-from-github) below.)
- **Test on the computer you'll present from,** especially a borrowed one: open the link or the downloaded file, press **F**, and click through a few slides.

## During the talk

| Key | What it does |
|---|---|
| **→** / **Space** | Next slide (**←** goes back) |
| **F** | Full screen (**Esc** leaves it) |
| **S** | Speaker view: notes, next slide, timer |
| **O** or **Esc** | Overview of every slide. Click one to jump to it. |
| **B** | Black the screen to pause, then press **B** again to come back |
| **?** | List every shortcut |

The ☰ button in the corner opens a menu with the same tools and a list of slides. Presentation clickers work too.

**In the room, with a projector:** open speaker view (**S**), drag the slides window to the projector and press **F** there, and keep speaker view on your laptop.

**On Zoom or Teams:** open speaker view, then share **only the slides window**, not your whole screen, so your notes stay private. Press **F** in the slides window before you share.

## After the talk: sharing the slides

Every time the deck changes, GitHub also builds an **attendee handout**: the same deck with your **speaker notes and any backup slides removed**, as a scrolling web page and as a PDF (one slide per page). Most of the time the handout is what you want to send.

Ask Claude for whichever you need:

- *"Give me the handout PDF."* This works for everyone and can be posted or emailed anywhere.
- *"Give me the handout page."* A single web file that keeps links, headings and image descriptions (alt text), so it's the most accessible version for screen-reader users. It has its own Download as PDF and Download as HTML buttons.
- *"Give me the handout links."* View links you can send to an organizer before the event.

Claude attaches the file, or gives you the link. Post the files to an event page, LibGuide or course site, or attach them to your follow-up email.

**Keep the notes private.** The full deck file (your backup copy) **includes your speaker notes**: anyone who opens it and presses **S** can read them. Share the handout, not the deck file.

**Backup slides:** to keep a slide in the deck for questions but out of the handout, put it under a heading such as `## Backup {visibility="uncounted"}` at the end of a section. Everything under that heading is dropped from the handout. Ask Claude to set this up.

**Links don't last forever.** The deck and handout links always show the latest version, and they stop working if that person's access is removed. For anything permanent, post the files, not the links.

**A resource list** is often more useful to attendees than the slides. Ask Claude: *"List every source, case, tool and link mentioned in the deck, grouped by section, as a handout I can send attendees."*

### Getting the files from GitHub

If Claude can't download files for you, everything is on GitHub. Open your repo, switch the branch menu (top left, it says `main`) to **previews**, and open your talk's folder. `deck.html` is the full deck, and `handout.html` and `handout.pdf` are the handout. Click a file, then click the download button (**Download raw file**).

## When the talk is over

- **Save a final copy** (the deck file and the handout) wherever you keep finished talks.
- **Close up access if you like.** Removing a co-presenter's line from `USERS` (see [SETUP.md](SETUP.md)) ends their editing, and their deck link stops working. Copies already downloaded keep working.
- **Keep the deck.** It stays in your repo, and your next talk can reuse its slides. Switch on both talks' connectors in the same chat, and ask Claude to bring a slide or a whole section over to the new deck.
