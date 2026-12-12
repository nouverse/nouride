---
name: diagrams
description: Draw a diagram (architecture, network map, flowchart, process, data flow, org chart, steps, a timeline, a before and after) as a page with inline SVG, Graphviz laying out boxes and arrows from a short JSON list, and its PNG for a chat app. Use when asked to draw, sketch, map, diagram or visualise how something connects, and for a report's picture
when: Draw a diagram (architecture, network map, flowchart, process, data flow, org chart, steps, a timeline, a before and after) as a page. Use when asked to draw, sketch, map, diagram or visualise how something connects, and for a report's picture.
requires: dot, python3
needs_tools: exec, read, write, send_file
author: Nouride
---

# Drawing a diagram

A diagram is for seeing the shape of a thing at a glance. **Every diagram made for a person is a page on the dashboard
(an artifact) from its first line**: `artifacts/<name>/index.html` in your own folder, the picture in it as inline SVG.
The dashboard puts a card under your answer with Open, which is the preview. Ask nothing before the first one: what the
request leaves open you choose, and say what in a line. In a chat app (Telegram, WhatsApp, Discord), where no card is
drawn, its PNG and its link go with your answer (§5).

What the picture is laid out by:

- **What branches, crosses or comes back** (an architecture, a network, a flowchart with a decision, a data flow, an
  org chart): **Graphviz**. You write *what* is connected to *what* as a short JSON list; `scripts/diagram.py` turns it
  into Graphviz with a consistent style, writes the page with Graphviz's SVG in it, and renders the PNG from the same
  layout. Below, `DIAGRAM` stands for that script's full path: write it out in each command, e.g.
  `python3 /opt/nouride/skills/diagrams/scripts/diagram.py`.
- **What runs one way** (steps, a timeline, a before and after, steps with what each produced): **plain HTML and
  CSS**, §6, where a browser is already set up to draw and measure it. Where none is, the same steps are a Graphviz
  chain (`"kind": "step"`, `"direction": "LR"`).

No mermaid, no chart or diagram library, no script in the page, no online renderer, and never SVG coordinates written
by hand: Graphviz computes a graph's layout and a browser lays out a page's.

## This machine: run this before anything else

```sh
command -v dot >/dev/null && echo "graphviz: here" || echo "graphviz: missing"
ls <private>/browser/node_modules/playwright-core >/dev/null 2>&1 && echo "browser: set up" || echo "browser: not set up"
echo "pages: $(ls <private>/artifacts 2>/dev/null | tr '\n' ' ')"
```

`<private>` is your own folder, the one your instructions say is yours alone (on a coding CLI, the folder your conversation starts in), the one `artifacts/` is in: its whole path, never the folder above it.
`pages:` names the pages already there: the one you make gets a name apart from them (`artifacts/<name>/`, `<name>`
short, from the request: `order-flow`), so an earlier page and its edits are never written over.

| It says | Then |
|---|---|
| `browser: set up` | steps, a timeline, a before and after: HTML and CSS, §6. What branches or crosses: Graphviz, §1 to §4 |
| `browser: not set up` | everything with Graphviz, §1 to §4, steps as a chain. **Do not set a browser up for a diagram**: that is hundreds of MB for a picture Graphviz draws, on the person's machine |
| `graphviz: missing` | install the `graphviz` package the way your instructions say to install software (`apt install graphviz`, `brew install graphviz`). Until it is there, only §6 draws, and only where the browser is set up |

Either way the rule is the same: render, look, fix, then answer. Renders (the PNG, the `.dot`, the `.svg`, the check
pictures) go in a folder of your own **outside the page's folder** (`$TMPDIR/<name>`): that folder is what a Share
serves, and both scripts refuse to write there.

Light. Graphviz and the helper peaked at about 13 MB for a small diagram (measured on a Linux box), so they run on a
512 MB board.

## 1. Draw less than you know

The most common correction is "too complicated, I meant a simple one". So the first diagram has **3 to 7 boxes**,
one direction, short labels, and no inner detail. Offer the detailed version ("want the agents and the review loop in
it too?") instead of drawing it first. When the person says it is too busy, do not trim a little: start again from the
3 to 5 main parts and the arrows between them.

Every box and arrow is something you know from what they told you, their files or what you checked. A part you are
guessing at is left out, or drawn dashed and said to be a guess when you send it. Its words are in the person's
language.

## 2. Write the spec

Start from the example (`python3 DIAGRAM example`) and change it. Write the file with your `write` tool, in
`$TMPDIR/<name>/`:

```json
{
  "title": "Home setup",
  "lang": "en",
  "caption": "The CCTV link is RTSP, read from the camera's settings.",
  "direction": "LR",
  "theme": "light",
  "groups": [{"id": "home", "label": "Home network"}],
  "nodes": [
    {"id": "phone", "label": "Phone", "kind": "user"},
    {"id": "box", "label": "Nouride box", "kind": "service", "group": "home"},
    {"id": "ha", "label": "Home Assistant", "kind": "service", "group": "home"},
    {"id": "cam", "label": "CCTV", "kind": "device", "group": "home"}
  ],
  "edges": [
    {"from": "phone", "to": "box", "label": "Tailscale"},
    {"from": "box", "to": "ha", "label": "REST"},
    {"from": "ha", "to": "cam", "label": "RTSP", "style": "dashed"}
  ]
}
```

| Field | What it takes |
|---|---|
| `title` | what it shows, in the person's language: the picture's title and the page's |
| `lang`, `caption` | the page's language (`id`, `en`), and one or two lines under the picture: what is a guess, where it came from |
| `direction` | `LR` (left to right) for a chain or a flow; `TB` (top to bottom) for a hierarchy, or when a chain runs long |
| `theme` | `light` for a document, a README, a website and the dashboard; `dark` for a dark slide |
| `kind` | service or app (box), db or storage (cylinder), queue, user or person (oval), external, cloud, device, network (hexagon), decision (diamond, for a flowchart's question), step (a plain step in a process), note |
| `group` | puts a node in a dashed frame: a network, a machine, a team, a phase |
| edge `style` | `solid` (default), `dashed` (optional, async or guessed), `dotted`, `bold` (the main path) |
| edge `both` | `true` for a two-way arrow |
| edge `constraint` | `false` for an arrow that goes back (a reply, a callback, a notification): drawn, but it no longer drags the layout (§3) |
| node `rank` | any name: nodes that share it are drawn side by side (the two client apps, the three databases) |
| `splines` | `spline` (curves, the default), `ortho` (right angles, for an architecture; labels go beside the arrows), `polyline` |
| `label` | short: a box over 32 characters is warned about; break a long one with `\n` |

Kind is one meaning per shape: every database is a `db`, every person a `user`, so the picture reads the same way all
over. Colour comes from the kind; do not ask for colours one by one.

## 3. Render, then look

```sh
python3 DIAGRAM render "$TMPDIR/home-setup/home.json" --out "$TMPDIR/home-setup/home" --page <private>/artifacts/home-setup/index.html
```

It writes `home.dot`, `home.svg` and `home.png` where `--out` says, and the page, with Graphviz's SVG inline (its words
text, so the person can change them on the page), as wide as the page up to its own size. It prints each with its
size, then any warning: an arrow to a node that does not exist (it stops), a node with no arrow, a label too long, more
than 12 nodes, a picture so long and thin it shrinks to nothing on a phone. **Fix every warning before you go on.**
Each one is something the person would see.

Then **`read` the PNG** and look: every label whole, every arrow pointing the way the thing flows, nothing on top of
anything, the groups holding what they should. The page shows the same layout. A file that exists is not a diagram
that reads. If your model cannot see images, say so when you answer, and do not describe it as clean.

A flowchart that reads top to bottom is `"direction": "TB"` with `decision` nodes; a yes/no branch is two edges from
the decision, labelled `yes` and `no`.

### Arrows that cross or wind

It prints `crossings: N` (how many arrows cross, from Graphviz's own layout) and warns past one. It also names every
arrow that goes back against the flow: Graphviz drags the box such an arrow points at to the far end, and brings the
arrow back as a long arc over everything. That shows no crossing at all. In a test, a nine-box shop diagram put its
mobile app at the far right under an arc across the top, because of one `push` arrow. Fix them in this order:

1. **The main path first in `edges`**, the arrows that come back after it; the helper reads them in that order to tell
   which ones go back.
2. **`"constraint": false`** on each arrow it names: still drawn, no longer dragging the layout.
3. **`"rank"`** on the nodes that belong side by side.
4. **The other direction**, `LR` ↔ `TB`.
5. **`"splines": "ortho"`** for an architecture.
6. **Past 12 boxes**: an overview of the main parts, and one diagram per part.

A crossing the shape forces (each of three things wired to each of three others) stays: say so when you answer.

## 4. What the spec cannot say

For what the spec has no field for (ports on a record, a legend, a group inside a group), write Graphviz yourself, starting
from the `.dot` the spec made, and render it with the same checks and the same page:

```sh
python3 DIAGRAM dot "$TMPDIR/home-setup/home.dot" --out "$TMPDIR/home-setup/home-v2" --page <private>/artifacts/home-setup/index.html --title "Home setup"
```

Keep the font the helper chose; `python3 DIAGRAM fonts` says which is installed. A font that is not installed is
replaced silently, and the boxes then fit their text badly.

## 5. Answer

- **On the dashboard**, the page is shown already: its card is under your answer. Say in one or two lines what it
  shows and which parts are your reading rather than known. Never its path, the file to download, a server or a tunnel
  of your own to see it.
- **In a chat app** (your message's header names the platform), where no card is drawn and none is to be named:
  `send_file` the PNG, with those lines as its caption, and the page's link: `nouride artifact link artifacts/<name>/index.html`, with your
  `nouride` tool, prints it. Never write a dashboard address yourself; without the tool, say the page is on the
  dashboard, in your chat there.
- **Your checks are yours, never part of the answer.** That you rendered it, looked at it, counted its crossings or
  cleared a finding is how the picture got right: say none of it ("I checked its shape", "no arrows cross"). The
  person sees the picture. Only what they would otherwise misread is said: a part that is your reading, a crossing
  the shape forces.
- A change asked for later is an edit of the spec and the same command, written over the same page: keep the spec
  where the work lives (`$TMPDIR/<name>` for a turn; a repository's `docs/` when the diagram belongs to one). The page
  is the person's to change words in: read its `changes.jsonl` first and carry them into the spec.
- For a website or a document they asked for, the `.svg` or the PNG, sent with `send_file`.

## 6. Steps, a timeline, a before and after: HTML and CSS

Where "This machine" said `browser: set up`, what runs one way is drawn as the page itself. Below, `PICTURE` stands for the
full path of `scripts/picture.mjs` in this skill's folder, as `DIAGRAM` does for the other.

**Write the page**, `artifacts/<name>/index.html`, with your `write` tool, whose picture is one element with
`id="picture"`:

```html
<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>How an order is packed</title><style>
  body { margin: 0; background: #fff; font-family: system-ui, sans-serif; color: #1f2430; }
  #picture { max-width: 1200px; margin: 0 auto; box-sizing: border-box; padding: 40px; display: flex; flex-direction: column; gap: 28px; }
  @media (max-width: 600px) { #picture { padding: 20px; } }
</style></head><body><main id="picture">
  ...
</main></body></html>
```

- **The browser places things, you do not.** Rows and columns are `display: flex` or `display: grid` with a `gap`.
  No `position: absolute`, no pixel coordinates, no hand-written `<svg>` of boxes: those are where a picture comes out
  with one label over another.
- **An arrow is drawn, not typed.** `→` is blank on a machine whose font has no such glyph. Between two steps in a
  row: a narrow cell holding a line with a CSS triangle, or a small inline `<svg>` of one line and one arrowhead.
- **At a phone's width the row is a column** (a media query), the arrows turned down: the dashboard shows the page at
  a phone's width too.
- **What branches inside it is still Graphviz's**: render that part with §2 and §3 and put its SVG in the page, inline,
  the title and the notes the page's own.
- **As little as says it**: 3 to 7 parts, one font family, text 16px or more, dark text on a light ground or the
  reverse. Every word in it is something you know from what they told you, their files or what you checked.
- **Nothing fetched**: the styles in a `<style>`, no font from another host, no script. Its words are in the file.

**Render, then look:**

```sh
node PICTURE <private>/artifacts/<name>/index.html --browser-dir <private>/browser --out "$TMPDIR/<name>/<name>.png"
```

It writes the PNG at twice its size, so it stays sharp when a chat shrinks it, and prints what it measured: text cut
off by its own box, anything past the picture's edge, text over other text, text under 14px, low contrast, an arrow
typed as a character, a picture more than five times as wide as tall. With findings it also writes `<name>-check.png`,
each one outlined and numbered. **Fix every finding and render again**, then **`read` the PNG** as in §3: measured
clean is not the same as reads well. `--width 390` with another `--out` draws the phone's picture; in a chat app send
both, the desktop's first. It exits 3 where no browser starts: that is Graphviz, §1 to §4, not a browser to install.

Answer as in §5.

## In a mission's report

A report is read on the mission's page and in the chat it reports to. Where the work has a shape (what now connects
to what, the steps it took, before and after), one picture says it faster than three paragraphs.

- Draw it by this skill, its renders in the mission's folder, and **hand the PNG back among the mission's files**: the
  chat receives it as a picture. A page in `artifacts/` is not needed for a report's picture.
- **Name it in the report where it belongs**, by its file's name: `![How a message travels now](flow.png)`. The
  mission's page draws it there. Say in the words under it what it shows; a report must still read without it.
- One or two pictures. A list of things with their state is a table, not a picture.

## Not this way

- **No online renderers**: Mermaid.ink, Kroki or any site you paste the diagram into. They send the person's
  architecture to someone else's server, and the PNGs come back with empty boxes and broken fonts often enough not to
  rely on. Graphviz runs here.
- **Not a picture of a chart.** Numbers over time, shares, comparisons are a chart (the `data-sheets` skill), not a
  diagram.
