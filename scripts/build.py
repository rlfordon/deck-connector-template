#!/usr/bin/env python3
"""Prepare the deck for rendering, whichever format it is in.

deck.json "format" decides what happens:

  quarto  Sections are .qmd files included by index.qmd. Nothing to assemble;
          `quarto render index.qmd` does the work.
  html    Sections are HTML fragments (one or more slide elements each).
          They are stitched into shell.html at the <!-- slides --> marker
          and written to index.html.

With --tag (used by the preview job, on a throwaway checkout) every slide is
also marked with data-section="<section file name>", so the screenshot step
can tell which section each slide came from. For Quarto this rewrites the
section files in place, so do not use --tag on your working copy.
"""
import json
import re
import sys
from pathlib import Path

HEADING = re.compile(r"^(#{1,2})\s+\S")
FENCE = re.compile(r"^\s*(```|~~~)")
SLIDE_TAG = re.compile(r"<section\b(?![^>]*\bdata-section=)", re.IGNORECASE)
MARKER = "<!-- slides -->"


def tag_quarto(text: str, name: str) -> str:
    out, in_fence = [], False
    for line in text.split("\n"):
        if FENCE.match(line):
            in_fence = not in_fence
        elif not in_fence and HEADING.match(line):
            stripped = line.rstrip()
            attr = f'data-section="{name}"'
            if stripped.endswith("}") and "{" in stripped:
                line = stripped[:-1].rstrip() + f" {attr}}}"
            else:
                line = f"{stripped} {{{attr}}}"
        out.append(line)
    return "\n".join(out)


def tag_html(text: str, name: str) -> str:
    return SLIDE_TAG.sub(f'<section data-section="{name}"', text)


def main() -> None:
    tag = "--tag" in sys.argv
    deck = json.loads(Path("deck.json").read_text(encoding="utf-8"))
    fmt = deck.get("format", "quarto")
    paths = [Path(s["file"]) for s in deck["sections"]]

    if fmt == "quarto":
        if tag:
            for path in paths:
                path.write_text(tag_quarto(path.read_text(encoding="utf-8"), path.stem), encoding="utf-8")
                print(f"tagged {path}")
        return

    if fmt == "html":
        shell = Path("shell.html").read_text(encoding="utf-8")
        if MARKER not in shell:
            sys.exit(f"shell.html has no {MARKER} marker")
        parts = []
        for path in paths:
            text = path.read_text(encoding="utf-8")
            parts.append(tag_html(text, path.stem) if tag else text)
        Path("index.html").write_text(shell.replace(MARKER, "\n".join(parts)), encoding="utf-8")
        print(f"assembled index.html from {len(paths)} sections")
        return

    sys.exit(f"unknown format in deck.json: {fmt}")


if __name__ == "__main__":
    main()
