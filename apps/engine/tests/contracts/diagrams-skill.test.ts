/**
 * The built-in `diagrams` skill (0.8.12), from an older `draw-diagram`: what it learned in use — draw less first,
 * look before sending, Graphviz rather than an online renderer — and a helper that turns a short JSON list of boxes and
 * arrows into Graphviz, so a small model writes data instead of DOT. The helper's checks run here without `dot`: they
 * come before it.
 */

import { describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { whichBinary } from "@nouride/runtime";

const DIR = join(import.meta.dir, "../../../../content/skills/diagrams");
const SCRIPT = join(DIR, "scripts/diagram.py");
const skill = readFileSync(join(DIR, "SKILL.md"), "utf8").replace(/\s+/g, " ");

/** The helper's `to_dot`, called on a spec: the DOT it writes and the warnings it collects. */
function toDot(spec: unknown): { dot: string; warnings: string[] } {
  const code = `import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("d", ${JSON.stringify(SCRIPT)}); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
w = []; print(json.dumps({"dot": m.to_dot(json.loads(sys.stdin.read()), w), "warnings": w}))`;
  return JSON.parse(execFileSync("python3", ["-c", code], { input: JSON.stringify(spec) }).toString());
}

describe("the skill", () => {
  test("draws little first, looks before it answers, and never through an online renderer", () => {
    expect(skill).toContain("the first diagram has **3 to 7 boxes**");
    expect(skill).toContain("**`read` the PNG** and look");
    expect(skill).toContain("**No online renderers**: Mermaid.ink, Kroki");
  });

  /**
   * A diagram was a PNG sent to the chat, which the dashboard drew no card for, and a chat app got a picture and no way
   * to the page. Every diagram is a page from its first line now, and in a chat app its PNG and its link go too.
   */
  test("every diagram for a person is a page from its first line, with no question first, its renders outside its folder", () => {
    expect(skill).toContain("**Every diagram made for a person is a page on the dashboard (an artifact) from its first line**: `artifacts/<name>/index.html` in your own folder, the picture in it as inline SVG.");
    expect(skill).toContain("Ask nothing before the first one: what the request leaves open you choose, and say what in a line.");
    expect(skill).toContain(`echo "pages: $(ls <private>/artifacts 2>/dev/null | tr '\\n' ' ')"`);
    expect(skill).toContain("the one you make gets a name apart from them");
    expect(skill).toContain("(on a coding CLI, the folder your conversation starts in), the one `artifacts/` is in: its whole path, never the folder above it.");
    expect(skill).toContain("go in a folder of your own **outside the page's folder** (`$TMPDIR/<name>`): that folder is what a Share serves, and both scripts refuse to write there.");
    expect(skill).toContain("No mermaid, no chart or diagram library, no script in the page, no online renderer, and never SVG coordinates written by hand");
  });

  test("on the dashboard the card is the answer; in a chat app its PNG and its link from the `nouride` tool", () => {
    expect(skill).toContain("**On the dashboard**, the page is shown already: its card is under your answer.");
    expect(skill).toContain("Never its path, the file to download, a server or a tunnel of your own to see it.");
    expect(skill).toContain("where no card is drawn and none is to be named: `send_file` the PNG");
    expect(skill).toContain("`send_file` the PNG, with those lines as its caption, and the page's link: `nouride artifact link artifacts/<name>/index.html`, with your `nouride` tool, prints it. Never write a dashboard address yourself");
  });
});

/**
 * Asked for a diagram in a group, an agent ended its answer by saying it had checked the picture's shape and that no
 * arrows crossed: the skill's own render-look-fix loop, read back to the person as if it were a finding.
 */
test("its checks are the agent's own, never said in the answer: only a reading of its own and a forced crossing are", () => {
  const answer = skill.slice(skill.indexOf("## 5. Answer"), skill.indexOf("## 6. Steps"));
  expect(answer).toContain("**Your checks are yours, never part of the answer.**");
  expect(answer).toContain('That you rendered it, looked at it, counted its crossings or cleared a finding is how the picture got right: say none of it ("I checked its shape", "no arrows cross").');
  expect(answer).toContain("Only what they would otherwise misread is said: a part that is your reading, a crossing the shape forces.");
  // The one crossing that is said, where the crossings are counted, agrees with it.
  expect(skill).toContain("A crossing the shape forces (each of three things wired to each of three others) stays: say so when you answer.");
});

describe("what lays it out: Graphviz for what branches, HTML and CSS for what runs one way, and the machine for the rest", () => {
  test("a browser already set up draws steps as HTML; none means Graphviz for all of it, and never a browser set up for a diagram", () => {
    expect(skill).toContain("## This machine: run this before anything else");
    expect(skill).toContain('ls <private>/browser/node_modules/playwright-core >/dev/null 2>&1 && echo "browser: set up" || echo "browser: not set up"');
    expect(skill).toContain('command -v dot >/dev/null && echo "graphviz: here" || echo "graphviz: missing"');
    expect(skill).toContain("- **What branches, crosses or comes back** (an architecture, a network, a flowchart with a decision, a data flow, an org chart): **Graphviz**.");
    expect(skill).toContain("- **What runs one way** (steps, a timeline, a before and after, steps with what each produced): **plain HTML and CSS**, §6, where a browser is already set up to draw and measure it. Where none is, the same steps are a Graphviz chain");
    expect(skill).toContain("| `browser: not set up` | everything with Graphviz, §1 to §4, steps as a chain. **Do not set a browser up for a diagram**");
    expect(skill).toContain("It exits 3 where no browser starts: that is Graphviz, §1 to §4, not a browser to install.");
  });

  test("Graphviz writes the page and the PNG from one layout", () => {
    expect(skill).toContain('python3 DIAGRAM render "$TMPDIR/home-setup/home.json" --out "$TMPDIR/home-setup/home" --page <private>/artifacts/home-setup/index.html');
    expect(skill).toContain("and the page, with Graphviz's SVG inline (its words text, so the person can change them on the page)");
  });

  test("as HTML: the browser places things, an arrow is drawn, a phone gets a column, a branch is still computed, and it is looked at", () => {
    expect(skill).toContain("**The browser places things, you do not.**");
    expect(skill).toContain("No `position: absolute`, no pixel coordinates, no hand-written `<svg>` of boxes");
    expect(skill).toContain("**An arrow is drawn, not typed.**");
    expect(skill).toContain("**At a phone's width the row is a column** (a media query)");
    expect(skill).toContain("**What branches inside it is still Graphviz's**");
    expect(skill).toContain('node PICTURE <private>/artifacts/<name>/index.html --browser-dir <private>/browser --out "$TMPDIR/<name>/<name>.png"');
    expect(skill).toContain("**Fix every finding and render again**, then **`read` the PNG** as in §3");
  });

  test("in a mission's report the picture is handed back and named where it belongs, and the report still reads without it", () => {
    expect(skill).toContain("**hand the PNG back among the mission's files**");
    expect(skill).toContain("**Name it in the report where it belongs**, by its file's name: `![How a message travels now](flow.png)`");
    expect(skill).toContain("a report must still read without it");
    expect(skill).toContain("A list of things with their state is a table, not a picture.");
  });
});

describe("picture.mjs, run as an agent runs it", () => {
  const PICTURE = join(DIR, "scripts/picture.mjs");
  const PAGES = join(import.meta.dir, "fixtures/diagram-pages");
  const runner = whichBinary("node") ?? process.execPath;
  const run = (args: string[]) => {
    const done = spawnSync(runner, [PICTURE, ...args], { encoding: "utf8", env: { ...process.env } });
    return { code: done.status, out: done.stdout, err: done.stderr };
  };

  test("bad arguments exit 1, a page that is not there exits 2, and no browser to borrow exits 3 saying Graphviz, not an install", () => {
    expect(run([])).toMatchObject({ code: 1 });
    // A picture is never written into the page's folder, which is what a Share serves.
    const inside = run([join(PAGES, "good.html"), "--out", join(PAGES, "good.png")]);
    expect(inside.code).toBe(1);
    expect(inside.err).toContain("is inside the page's folder: write the PNG to a folder of your own outside it");
    expect(run([join(PAGES, "good.html"), join(PAGES, "faults.html")]).err).toContain("one page at a time");
    expect(run([join(PAGES, "good.html"), "--width", "90"]).err).toContain("--width is a whole number of pixels, 320 to 2400");
    expect(run([join(PAGES, "not-there.html")])).toMatchObject({ code: 2 });
    const none = run([join(PAGES, "good.html"), "--browser-dir", join(tmpdir(), "no-browser-here"), "--out", join(tmpdir(), "nouride-picture-none.png")]);
    // 3 where this machine has no Playwright to find; where it has one, the page is drawn and that is not this case.
    if (none.code === 3) {
      expect(none.err).toContain("Draw it with Graphviz instead: this skill's steps 2 to 5.");
      expect(none.err).not.toMatch(/install-browser|npm i/);
    }
  });

  const BROWSER = process.env.NOURIDE_TEST_BROWSER_DIR;
  const drawn = describe.skipIf(!BROWSER);
  drawn("in a real browser (NOURIDE_TEST_BROWSER_DIR)", () => {
    const out = mkdtempSync(join(tmpdir(), "nouride-picture-"));
    const chromium = process.env.NOURIDE_TEST_CHROMIUM ? ["--chromium", process.env.NOURIDE_TEST_CHROMIUM] : [];
    const draw = (page: string) => run([join(PAGES, page), "--browser-dir", BROWSER!, "--out", join(out, page.replace(".html", ".png")), ...chromium]);

    test("a page laid out by the browser measures clean and is written at twice its size", () => {
      const good = draw("good.html");
      expect(good.code).toBe(0);
      expect(good.out).toContain("nothing found. Now read the PNG and look");
      const png = readFileSync(join(out, "good.png"));
      // A PNG's width, from its header: the picture is 1200 wide, written at 2400.
      expect(png.readUInt32BE(16)).toBe(2400);
    });

    test("each fault is found and named: cut, small, an arrow typed, contrast, past the edge, text over text", () => {
      const faults = draw("faults.html");
      expect(faults.code).toBe(4);
      for (const kind of ["cut:", "small:", "typed:", "contrast:", "outside:", "overlap:"]) expect(faults.out).toContain(kind);
      expect(faults.out).toContain('"Service one" is over "Service two"');
      expect(readFileSync(join(out, "faults-check.png")).length).toBeGreaterThan(1000);
    });
  });
});

describe("the helper's page", () => {
  /** `write_page` on an SVG as Graphviz writes one: its prolog, its comments, a size in pt on a root over two lines. */
  const GRAPHVIZ_SVG = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<!-- Generated by graphviz version 2.43.0 -->
<!-- Title: G Pages: 1 -->
<svg width="626pt" height="144pt"
 viewBox="0.00 0.00 626.00 144.00" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
<g id="graph0" class="graph"><text text-anchor="middle" x="40" y="-20">Pesanan masuk</text></g>
</svg>
`;

  test("holds Graphviz's SVG inline, as wide as the page up to its own size, its words text, and the caption under it", () => {
    const dir = mkdtempSync(join(tmpdir(), "diagrams-page-"));
    try {
      writeFileSync(join(dir, "flow.svg"), GRAPHVIZ_SVG);
      const page = join(dir, "own/artifacts/order-flow/index.html");
      const code = `import importlib.util, sys
spec = importlib.util.spec_from_file_location("d", ${JSON.stringify(SCRIPT)}); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
m.write_page(${JSON.stringify(page)}, ${JSON.stringify(join(dir, "flow.svg"))}, "Alur pesanan", "light", "Langkah 3 masih dugaan.", "id")`;
      execFileSync("python3", ["-c", code]);
      const html = readFileSync(page, "utf8");
      expect(html).toStartWith('<!doctype html>\n<html lang="id">');
      expect(html).toContain("<title>Alur pesanan</title>");
      expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
      expect(html).toContain('style="width:100%;height:auto;max-width:626pt" role="img" aria-label="Alur pesanan">');
      expect(html).toContain('<text text-anchor="middle" x="40" y="-20">Pesanan masuk</text>');
      expect(html).toContain("<p>Langkah 3 masih dugaan.</p>");
      // Nothing of the file's prolog in a page, and no fixed size: a phone draws it at its own width.
      expect(html).not.toMatch(/<\?xml|<!DOCTYPE svg|Generated by graphviz|width="626pt"|<script/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("its renders are refused inside the page's folder, before anything is drawn", () => {
    const dir = mkdtempSync(join(tmpdir(), "diagrams-page-"));
    try {
      writeFileSync(join(dir, "spec.json"), JSON.stringify({ nodes: [{ id: "a" }, { id: "b" }], edges: [{ from: "a", to: "b" }] }));
      const page = join(dir, "own/artifacts/ab/index.html");
      const run = spawnSync("python3", [SCRIPT, "render", join(dir, "spec.json"), "--out", join(dir, "own/artifacts/ab/ab"), "--page", page]);
      expect(run.status).toBe(1);
      expect(run.stderr.toString()).toContain("is inside the page's folder");
      expect(run.stderr.toString()).toContain("The page's folder is what a Share serves");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the helper", () => {
  test("its example is a spec it accepts: groups, kinds and edge styles in the DOT", () => {
    const example = JSON.parse(execFileSync("python3", [SCRIPT, "example"]).toString());
    const { dot, warnings } = toDot(example);
    expect(dot).toContain('subgraph "cluster_home"');
    expect(dot).toContain('"cam" [label="CCTV", shape=box');
    expect(dot).toContain('"ha" -> "cam" [label=" RTSP ", style=dashed];');
    expect(warnings.filter((w) => !w.includes("is installed"))).toEqual([]);
  });

  test("an arrow to a node that is not there stops it, naming the id", () => {
    const dir = mkdtempSync(join(tmpdir(), "diagrams-"));
    try {
      writeFileSync(join(dir, "bad.json"), JSON.stringify({ nodes: [{ id: "a" }], edges: [{ from: "a", to: "b" }] }));
      const run = spawnSync("python3", [SCRIPT, "render", join(dir, "bad.json"), "--out", join(dir, "bad")]);
      expect(run.status).toBe(1);
      expect(run.stderr.toString()).toContain("edge a -> b: no node with id 'b'");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("what makes a diagram hard to read is warned about", () => {
    const nodes = Array.from({ length: 13 }, (_, i) => ({ id: `n${i}`, label: i === 0 ? "a label far longer than thirty-two characters" : `N${i}` }));
    const edges = nodes.slice(1, 12).map((n) => ({ from: "n0", to: n.id }));
    const { warnings } = toDot({ nodes, edges, theme: "neon" });
    expect(warnings).toContain("13 nodes: past 12 a first diagram is hard to read. Offer a simpler one with the main parts");
    expect(warnings).toContain("node 'n12' has no edge: is a line missing?");
    expect(warnings.some((w) => w.startsWith("label of 'n0' is over 32 characters"))).toBe(true);
    expect(warnings).toContain('theme "neon" is not light or dark; light used');
  });

  /**
   * Arrows that wind (0.8.12, after Nouva rated Graphviz poor at complex diagrams). Rendered for real on the box: a
   * nine-box shop diagram had no crossing at all, yet put its mobile app at the far right under an arc, because dot
   * turned the main path (mobile -> API) around to break the loop that a `push` arrow closed.
   */
  test("an arrow going back is named by the spec's order — not the main path — and constraint: false quiets it", () => {
    const nodes = ["web", "mobile", "api", "orders", "pay", "queue"].map((id) => ({ id }));
    const edges = [
      { from: "web", to: "api" }, { from: "mobile", to: "api" }, { from: "api", to: "orders" },
      { from: "orders", to: "pay" }, { from: "orders", to: "queue" },
      { from: "queue", to: "web", label: "notify" }, { from: "pay", to: "orders", label: "webhook" },
      { from: "queue", to: "mobile", label: "push" },
    ];
    const tangled = toDot({ nodes, edges }).warnings.find((w) => w.startsWith("arrows going back against the flow"));
    expect(tangled).toContain("long arc: queue -> web, pay -> orders, queue -> mobile. Mark each one \"constraint\": false");
    const fixed = toDot({
      nodes: nodes.map((n) => (n.id === "web" || n.id === "mobile" ? { ...n, rank: "clients" } : n)),
      edges: edges.map((e) => (e.label ? { ...e, constraint: false } : e)),
      splines: "ortho",
    });
    expect(fixed.warnings.filter((w) => !w.includes("is installed"))).toEqual([]);
    expect(fixed.dot).toContain('{ rank=same; "web"; "mobile"; }');
    expect(fixed.dot).toContain("splines=ortho, newrank=true");
    // A label on a right-angled arrow is one Graphviz cannot place: it goes beside it.
    expect(fixed.dot).toContain('"queue" -> "web" [xlabel=" notify ", constraint=false];');
  });

  test("the crossings dot's layout ended with are printed — the whole graph's, not a cluster's — and past one warned", () => {
    const dir = mkdtempSync(join(tmpdir(), "diagrams-"));
    try {
      const PY = execFileSync("python3", ["-c", "import sys; print(sys.executable)"]).toString().trim();
      mkdirSync(join(dir, "bin"));
      // A stand-in dot: the files it is asked for, and on -v the lines a real one prints at the end of mincross.
      writeFileSync(join(dir, "bin/dot"), `#!${PY}
import os, sys
a = sys.argv[1:]; out = a[a.index("-o") + 1]; fmt = next(x[2:] for x in a if x.startswith("-T"))
if "-v" in a: sys.stderr.write("mincross cluster_home: 9 crossings, 0.00 secs.\\nmincross G: " + os.environ["CROSS"] + " crossings, 0.00 secs.\\n")
data = b"\\x89PNG\\r\\n\\x1a\\n\\x00\\x00\\x00\\rIHDR\\x00\\x00\\x02\\x00\\x00\\x00\\x01\\x00" if fmt == "png" else b"<svg/>"
open(out, "wb").write(data)
`);
      chmodSync(join(dir, "bin/dot"), 0o755);
      writeFileSync(join(dir, "s.json"), JSON.stringify({ nodes: [{ id: "a" }, { id: "b" }], edges: [{ from: "a", to: "b" }] }));
      const draw = (cross: string) =>
        spawnSync(PY, [SCRIPT, "render", join(dir, "s.json"), "--out", join(dir, "out/s")], { env: { PATH: join(dir, "bin"), CROSS: cross } });
      const three = draw("3").stdout.toString();
      expect(three).toContain("crossings: 3");
      expect(three).toContain("warning: 3 arrows cross each other, and a reader loses which goes where.");
      const one = draw("1").stdout.toString();
      expect(one).toContain("crossings: 1");
      expect(one).not.toContain("arrows cross each other");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
