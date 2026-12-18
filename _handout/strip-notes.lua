-- Handout filter (used by scripts/render-handout.sh through _handout/handout.yml).
-- 1. Drop speaker notes (::: {.notes} blocks).
-- 2. Collapse progressive-reveal image stacks (::: {.r-stack}) to their final state,
--    so the scrolling page shows one picture instead of every click-state.
--    Add .handout-all to a stack whose clicks are different pictures (not build-up
--    states): the handout then lists every one, in order.
-- 3. Drop backup slides: any header carrying visibility="uncounted", plus everything
--    under it until the next header of the same or higher level. Exception: headers
--    with the class .resources (the linked source list) are kept.
-- 4. Drop raw HTML comments (<!-- ... -->), so instructor asides never reach the
--    page source of a file attendees download.

function Div(el)
  if el.classes:includes("notes") then return {} end
  if el.classes:includes("r-stack") and el.classes:includes("handout-all") then
    local out = {}
    for _, b in ipairs(el.content) do
      if b.t == "Div" then
        b.classes = b.classes:filter(function(c) return c ~= "fragment" and not c:match("^fade") end)
        b.attributes["fragment-index"] = nil
      end
      table.insert(out, b)
    end
    return out
  end
  if el.classes:includes("r-stack") and #el.content > 1 then
    local last = el.content[#el.content]
    -- strip the fragment classes/attrs so nothing tries to hide it
    pandoc.walk_block(last, { Image = function(img)
      img.classes = img.classes:filter(function(c) return c ~= "fragment" end)
      img.attributes["fragment-index"] = nil
      return img
    end })
    return pandoc.Div({ last })
  end
end

local function html_comment(el)
  return el.format:match("^html")
     and el.text:match("^%s*<!%-%-.*%-%->%s*$") ~= nil
end

function RawBlock(el)  if html_comment(el) then return {} end end
function RawInline(el) if html_comment(el) then return {} end end

function Pandoc(doc)
  local out = {}
  local skip_level = nil
  for _, b in ipairs(doc.blocks) do
    if b.t == "Header" then
      if skip_level and b.level <= skip_level then skip_level = nil end
      if not skip_level and b.attributes["visibility"] == "uncounted"
         and not b.classes:includes("resources") then
        skip_level = b.level
      end
    end
    if not skip_level then table.insert(out, b) end
  end
  doc.blocks = out
  return doc
end
