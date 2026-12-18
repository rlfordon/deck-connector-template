#!/bin/sh
# Handout copy of any deck in this repo: one scrolling, self-contained HTML page with speaker
# notes and backup slides removed, headings / lists / alt text intact (the accessible version),
# plus a 16:9 one-slide-per-page PDF. Leaves the slide deck alone.
#
# Usage (from anywhere):
#   scripts/render-handout.sh my-talk/index.qmd
#   EMBED_PDF=1 scripts/render-handout.sh <deck>.qmd     # also embed the PDF in the page
#
# Output: <deck folder>/out/handout/<name>.html and .pdf, where <name> is the deck file's name,
# or the talk folder's name when the deck is index.qmd. out/ is gitignored; copy the files
# wherever attendees get them.
#
# Shared pieces live in _handout/ (settings, filter, base CSS, PDF button). A deck can add its
# own handout.css next to the .qmd: theme colors and fonts (override the --h-* variables) and
# any slide styles it defines under .reveal. It loads after the base CSS.
#
# Slide conventions the handout respects (see _handout/strip-notes.lua):
#   ::: {.notes}                    dropped
#   ## Backup {visibility="uncounted"}   dropped, with everything under it
#   ## Sources {visibility="uncounted" .resources}   kept
#   ::: {.r-stack}                  last picture only; add .handout-all to keep every picture
#   <!-- comments -->               dropped
#
# Needs Quarto; the PDF needs Google Chrome. The slide-previews workflow runs it for every
# deck it builds, so presenters get the handout without installing anything.

[ -n "$1" ] || { echo "usage: $0 path/to/deck.qmd"; exit 1; }
case "$1" in
  *.qmd) ;;
  *) echo "error: expected a .qmd file, got '$1'"; exit 1 ;;
esac
[ -f "$1" ] || { echo "error: no such deck: $1"; exit 1; }

REPO="$(cd "$(dirname "$0")/.." && pwd)"
HANDOUT="$REPO/_handout"
DECKDIR="$(cd "$(dirname "$1")" && pwd)"
DECK="$(basename "$1")"
base="${DECK%.qmd}"
name="$base"
[ "$base" = "index" ] && name="$(basename "$DECKDIR")"
OUT="$DECKDIR/out/handout"
mkdir -p "$OUT" || exit 1

# Fill in the shared settings: absolute paths, and the deck's own CSS if it has one.
META="$(mktemp "${TMPDIR:-/tmp}/handout-meta.XXXXXX")" || exit 1
trap 'rm -f "$META"' EXIT
if [ -f "$DECKDIR/handout.css" ]; then
  deckcss="  - \"$DECKDIR/handout.css\""
else
  deckcss=""
fi
awk -v h="$HANDOUT" -v d="$deckcss" '
  /^@DECKCSS@$/ { if (d != "") print d; next }
  { gsub(/@HANDOUT@/, h); print }' "$HANDOUT/handout.yml" > "$META" || exit 1

tmp="$base.handout-tmp.html"
( cd "$DECKDIR" && quarto render "$DECK" --to html --metadata-file "$META" -o "$tmp" ) || exit 1
[ -f "$DECKDIR/$tmp" ] || { echo "FAIL: no handout produced"; exit 1; }
mv "$DECKDIR/$tmp" "$OUT/$name.html" || exit 1
rm -rf "$DECKDIR/${base}.handout-tmp_files"

# The leak strip-notes.lua exists to prevent: raw HTML comments from the .qmd reaching a file
# attendees download. Quarto emits its own layout markers, so ignore those.
leak=$(grep -o "<!--[^>]*" "$OUT/$name.html" \
       | grep -vE "^<!-- ?/(main column|content|/?[a-z-]+)" \
       | head -3)
if [ -n "$leak" ]; then
  echo "WARNING: an HTML comment survived into the handout — check _handout/strip-notes.lua:"
  echo "$leak" | sed 's/^/    /'
fi
# Speaker notes must never survive.
if grep -q 'class="notes"' "$OUT/$name.html"; then
  echo "WARNING: speaker notes survived into the handout — check _handout/strip-notes.lua"
fi

echo "Handout page: $OUT/$name.html  ($(du -h "$OUT/$name.html" | cut -f1))"

# Companion PDF: the same print stylesheet attendees get from the button, run through headless Chrome.
for chrome in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
              "$(command -v google-chrome 2>/dev/null)" "$(command -v chromium 2>/dev/null)"; do
  [ -n "$chrome" ] && [ -x "$chrome" ] || continue
  "$chrome" --headless=new --disable-gpu --no-pdf-header-footer \
            --print-to-pdf="$OUT/$name.pdf" "file://$OUT/$name.html" >/dev/null 2>&1 \
    && echo "Handout PDF:  $OUT/$name.pdf  ($(du -h "$OUT/$name.pdf" | cut -f1))" \
    || echo "note: Chrome could not print the PDF (the .html still has its Download-as-PDF button)"
  break
done

# Optional (EMBED_PDF=1): embed that PDF in the page, so its "Download as PDF" button hands over
# this exact file (fitted text, page numbers) in every browser. Off by default: it roughly
# doubles the page. Use it when the HTML travels without the PDF. Without it the button opens
# the print dialog, which is good in Chrome/Edge; Firefox and Safari print smaller text and no
# page numbers.
if [ -n "$EMBED_PDF" ] && [ -f "$OUT/$name.pdf" ]; then
  python3 -I - "$OUT/$name.html" "$OUT/$name.pdf" "$name.pdf" <<'PY' || echo "note: could not embed the PDF (button will open the print dialog)"
import base64, re, sys
html, pdf, name = sys.argv[1:]
h = open(html, encoding="utf-8").read()
h = re.sub(r'<script type="text/plain" id="handout-pdf"[^>]*>[^<]*</script>\n?', "", h)  # re-runs replace, not stack
b64 = base64.b64encode(open(pdf, "rb").read()).decode()
tag = '<script type="text/plain" id="handout-pdf" data-name="%s">%s</script>\n' % (name, b64)
h, n = re.subn(r"(<body[^>]*>)", lambda m: m.group(1) + "\n" + tag, h, count=1)
if not n: sys.exit("no <body> tag")
open(html, "w", encoding="utf-8").write(h)
PY
  echo "Embedded the PDF in the handout page ($(du -h "$OUT/$name.html" | cut -f1))"
fi
