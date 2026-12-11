#!/usr/bin/env python3
"""A chart as a page on the dashboard (an artifact): one HTML file, the chart in it as inline SVG.

The SVG is the very figure the PNG for a chat app is saved from, so the page and the picture show the same thing. Its
words stay text (`svg.fonttype: none`), which the dashboard lets a person edit and a phone draws sharp at any width.
Nothing in the page runs or is fetched: no script, no chart library, no font from another host. The figure is marked
as computed (`data-computed`), so an edit there is said to change its words only.

The PNG goes outside the page's folder: that folder is what a Share serves, and a picture beside the page is a second
thing in it.
"""

from __future__ import annotations

import html
import io
import os
import re


def outside(png: str, page: str) -> str | None:
    """Why `png` may not be written where it is, or None: never inside the page's folder."""
    folder = os.path.dirname(os.path.abspath(page))
    out = os.path.abspath(png)
    if out == folder or out.startswith(folder + os.sep):
        return (f"the PNG {png} is inside the page's folder ({folder}): write it to a folder of your own outside it, "
                "e.g. --out $TMPDIR/chart.png. The page's folder is what a Share serves")
    return None


def figure_svg(fig, facecolor: str | None = None) -> str:
    """`fig` as SVG, its words kept as text."""
    import matplotlib.pyplot as plt

    buf = io.StringIO()
    with plt.rc_context({"svg.fonttype": "none"}):
        fig.savefig(buf, format="svg", **({"facecolor": facecolor} if facecolor else {}))
    return buf.getvalue()


def inline(svg: str, label: str) -> str:
    """The SVG as it goes into the page: no XML prolog, doctype or metadata, and its size the page's to set."""
    body = svg[svg.find("<svg"):]
    body = re.sub(r"<metadata>.*?</metadata>\s*", "", body, count=1, flags=re.S)
    root = re.match(r"<svg\b[^>]*>", body)
    if not root:
        raise ValueError("no <svg> element in the figure")
    tag = root.group(0)
    width = re.search(r'\swidth="([\d.]+)pt"', tag)
    # Its own width in pt is the most it is drawn at; under it, as wide as the page. The height follows its viewBox.
    sized = re.sub(r'\s(?:width|height)="[^"]*"', "", tag)
    style = f' style="width:100%;height:auto;max-width:{width.group(1)}pt"' if width else ' style="width:100%;height:auto"'
    sized = sized[:-1] + style + f' role="img" aria-label="{html.escape(label)}">'
    return sized + body[len(tag):]


def write_page(page: str, svg: str, *, title: str, lang: str, source: str, background: str = "#ffffff", color: str = "#1f2430") -> None:
    """Write the page: the chart, and nothing else, centred on its own ground."""
    doc = f"""<!doctype html>
<html lang="{html.escape(lang or 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title or 'Chart')}</title>
<style>
  body {{ margin: 0; background: {background}; color: {color}; font-family: system-ui, sans-serif; }}
  main {{ box-sizing: border-box; max-width: 1200px; margin: 0 auto; padding: 24px 16px; }}
  figure {{ margin: 0; }}
  figure svg {{ display: block; margin: 0 auto; }}
</style>
</head>
<body>
<main>
<figure data-computed="{html.escape(source)}">
{inline(svg, title or 'Chart')}
</figure>
</main>
</body>
</html>
"""
    folder = os.path.dirname(os.path.abspath(page))
    os.makedirs(folder, exist_ok=True)
    with open(page, "w", encoding="utf-8") as f:
        f.write(doc)
