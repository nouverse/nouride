/**
 * The shipped `share-preview` skill puts a local port in front of someone: through an ssh tunnel, on the tailnet, or
 * on a public address. The one thing it must never show is this daemon itself, and it names the dashboard's and the
 * model gateway's ports to say so — read here from the defaults, so a port that moves cannot leave the skill guarding
 * the old one (0.8.12).
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";

const source = readFileSync(join(import.meta.dir, "../../../../content/skills/share-preview/SKILL.md"), "utf8");
// As one line: where Markdown wraps a sentence is not part of what it says.
const skill = source.replace(/\s+/g, " ");

test("never tunnels this daemon's own ports, named as the defaults have them", () => {
  expect(skill).toContain(`Never this daemon's own ports, the dashboard (\`${DEFAULT_CONFIG.dashboard.port}\`) and the model gateway (\`${DEFAULT_CONFIG.nougate.port}\`)`);
  expect(skill).toContain("nor a database, an admin panel or anything that answers without a login it should have");
});

test("says who can open it with the way in, and takes it down after", () => {
  expect(skill).toContain("**Anyone with the link can open it**");
  expect(skill).toContain("Send the way in with one line on who can open it: only them through the ssh tunnel, the tailnet's devices, or, for a quick tunnel, that the link is public and temporary.");
  expect(skill).toContain("stop the jobs (the app, and the tunnel or `tailscale serve` where one runs)");
});

test("binds the app to loopback, so the way picked is the only way in", () => {
  expect(skill).toContain("bound to `127.0.0.1` where it lets you choose (the way you pick below is the only way in)");
  expect(source).toContain("cloudflared tunnel --no-autoupdate --url http://127.0.0.1:8787");
});

/**
 * One way was known, the public link, so every preview went on the internet: a person at the next desk, or on the same
 * tailnet, got an address anyone could open. The closest way that reaches whoever looks is the one taken, and these
 * are the words that carry the choice.
 */
describe("three ways, the closest first", () => {
  test("picked by who looks and from where, each row saying who else can open it", () => {
    expect(skill).toContain("the one to take is the closest that reaches whoever looks");
    expect(source).toContain("| The person, at a computer they ssh into this machine from | an ssh tunnel (step 4) | nobody: nothing is opened on this machine |");
    expect(source).toContain("| The person, on a device that is on this machine's tailnet, a phone included | the tailnet (step 5) | the devices of that tailnet, and nobody outside it |");
    expect(source).toContain("| Someone outside: a client, a friend, a device with neither | a quick tunnel (step 6) | **anyone with the link** |");
  });

  test("an ssh tunnel opens nothing to anyone else: the port stays on loopback, and the person runs the line", () => {
    expect(source).toContain("ssh -N -L 8787:127.0.0.1:8787 <their user>@<this machine>");
    expect(skill).toContain("**The port stays on `127.0.0.1` here: the tunnel opens nothing to anyone else**");
    expect(skill).toContain("Nothing starts on this machine. The person runs one line on their own computer");
    expect(skill).toContain("Then they open `http://localhost:8787/` in their own browser.");
  });

  test("the tailnet only where this machine and their device are both on it, and never set up for one preview", () => {
    expect(skill).toContain("**Only where this machine and the device they look from are both on the same tailnet**");
    expect(skill).toContain("Tailscale missing here, or their device not in the list: another way.");
    expect(skill).toContain("the person's call, not something to do for one preview");
    // Run on the version named: the app stays on loopback, and only the name `serve` prints answers.
    expect(source).toContain("tailscale serve --http=8787 8787");
    expect(skill).toContain("on another version read `tailscale serve --help` first");
    expect(skill).toContain("send that one, since the machine's bare address answers 404 through `serve`");
    // A user who may not run `serve` is not stopped: the app binds the tailnet address itself.
    expect(source).toContain('python3 -m http.server 8787 --bind "$(tailscale ip -4)"');
  });

  test("a quick tunnel is said to be public before it is opened, and never opened to save a question", () => {
    expect(skill).toContain("**A quick tunnel is public, and you say so before you open it**");
    expect(skill).toContain("it is opened when a public link is what was asked for (a link to send someone, a demo URL), or after you said that anyone with the link can open it and they said yes");
    expect(skill).toContain("When you do not, ask once, in one line that names the three in plain words");
    expect(skill).toContain("Never open the public one to save the question.");
  });

  test("the description names the three, and the line it is listed by says when and not how", () => {
    const description = /^description: (.*)$/m.exec(source)![1]!;
    const when = /^when: (.*)$/m.exec(source)![1]!;
    for (const way of ["an ssh tunnel that opens nothing to anyone else", "the tailnet", "a public trycloudflare.com link"]) expect(description).toContain(way);
    expect(when).toStartWith("Show the person something running on this machine");
    expect(when).not.toContain("public link");
  });
});

/**
 * A link to a page nobody looked at (0.8.12, found reviewing browser-automation): the skill checked only that the
 * server answered, and a blank page, an error overlay or a layout broken at a phone's width all answer 200.
 */
describe("the page is looked at before the link goes", () => {
  test("through browser-automation, at a laptop's width and a phone's, with the page's own errors", () => {
    expect(skill).toContain("**And you look at the page before you send it**: a server that answers is not a page that works.");
    expect(skill).toContain("**Load the `browser-automation` skill**");
    expect(source).toContain("npx playwright-cli open http://127.0.0.1:8787/");
    expect(source).toContain("npx playwright-cli open --mobile http://127.0.0.1:8787/");
    expect(source).toContain("npx playwright-cli console error");
    expect(skill).toContain("`read` both pictures, and the errors.");
    // To read the pictures the skill needs the tool that opens them.
    expect(source).toMatch(/^needs_tools: exec, read$/m);
  });

  test("what is wrong is fixed or said — and a machine with no browser says it has not seen the page", () => {
    expect(skill).toContain("Something wrong is fixed before the way in goes, or said in the message with it, never found by the person first.");
    expect(skill).toContain("say in the message that you have not seen the page, only that it answers");
  });

  test("the public link is checked to answer before it is sent", () => {
    expect(source).toContain('curl -fsS -o /dev/null --max-time 5 "$u"');
    expect(skill).toContain("Say what you saw at both widths in a few words, and anything still wrong.");
  });
});
