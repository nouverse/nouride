/**
 * The Install page's picker: what it tells somebody to run is what the page says and what the installer takes.
 *
 * A command with a flag the installer refuses stops a stranger at the first step, and one that has drifted from the
 * page under it leaves them with two answers. So every command it can make is read by the installer's own option loop,
 * and what is not a constant of the site is held to come out of the page itself.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { borrowedGlobals } from "../../../dashboard/tests/borrowed-globals.ts";
import { eventually } from "../wait.ts";

const ROOT = join(import.meta.dir, "../../../..");
const SITE = join(ROOT, "apps/site");
const read = (file: string) => readFileSync(join(SITE, file), "utf8");

type Machine = "linux" | "pi" | "mac" | "docker" | "alpine";
type Options = { network: boolean; packages: boolean; port: number };
type Own = Record<"check" | "library" | "compose" | "start" | "tunnel", string>;
type Step = { say: string; code?: string; file?: string };
type Words = { machines: Record<Machine, string>; steps: Record<string, string>; copy: string; address: string };
const { MACHINES, PLAIN, installCommand, openInstall, ownCommands, portOf, stepsFor, stepsMarkup } = (await import(join(SITE, "src/demos/install.mjs"))) as {
  MACHINES: Record<Machine, { tab: string; switches: string[] }>;
  PLAIN: Options;
  installCommand: (machine: Machine, options: Options) => string;
  openInstall: (root: unknown) => void;
  ownCommands: (body: string) => Own;
  portOf: (typed: string) => number;
  stepsFor: (machine: Machine, options: Options, own: Own) => Step[];
  stepsMarkup: (steps: Step[], words: Words) => string;
};
const consts = (await import(join(SITE, "src/consts.mjs"))) as { TOKENS: Record<string, string>; INSTALL_COMMAND: string; MAC_INSTALL_COMMAND: string };
const PAGES = { en: read("src/content/docs/en/docs/start/install.mdx"), id: read("src/content/docs/id/docs/start/install.mdx") };
/** The page as a reader sees it, its values put in. */
const shown = (page: string) => page.replace(/@@([A-Z_]+)@@/g, (_, name: string) => consts.TOKENS[name]!);
const own = ownCommands(PAGES.en);
const WORDS = (await import(join(SITE, "src/i18n/demos/install.mjs"))) as Record<"en" | "id", Words>;
const [LINUXES, EVERY] = [["linux", "pi", "alpine"] as const, Object.keys(MACHINES) as Machine[]];

describe("the installer's commands", () => {
  test("every one it can make is taken by the installer as it was meant", () => {
    const script = readFileSync(join(ROOT, "scripts/install.sh"), "utf8");
    const loop = /^while \[ \$# -gt 0 \]; do\n[\s\S]*?^done$/m.exec(script)![0];
    const asked: Array<{ command: string; machine: Machine; options: Options }> = [];
    for (const machine of [...LINUXES, "mac"] as const) {
      for (const network of [false, true]) {
        for (const packages of [false, true]) {
          for (const port of [18254, 8080]) asked.push({ command: installCommand(machine, { network, packages, port }), machine, options: { network, packages, port } });
        }
      }
    }
    // The shell reads each line as it would after the pipe; the download itself is left out.
    const read = asked.map(({ command }) => {
      const args = command.replace(/^curl -fsSL https:\/\/\S+ \| (sudo )?sh/, "").replace(/^ -s --/, "");
      expect(args).not.toContain("curl");
      return `(set -- ${args}\nBIND_HOST= PORT=18254 PACKAGES=\n${loop}\necho "$BIND_HOST|$PORT|$PACKAGES")`;
    });
    const out = spawnSync("sh", ["-c", `usage() { echo usage; }\n${read.join("\n")}`], { encoding: "utf8" });
    expect(out.stderr).toBe("");
    const meant = asked.map(({ machine, options }) => [options.network ? "0.0.0.0" : "", options.port, options.packages && machine !== "mac" ? "1" : ""].join("|"));
    expect(out.stdout.trim().split("\n")).toEqual(meant);
  });

  test("they are the page's own, in both languages: plain, for a Mac, and open to the network", () => {
    for (const page of Object.values(PAGES).map(shown)) {
      expect(page).toContain(`    ${installCommand("linux", PLAIN)}\n`);
      expect(page).toContain(`    ${installCommand("mac", PLAIN)}\n`);
      expect(page).toContain(`    ${installCommand("linux", { ...PLAIN, network: true })}\n`);
    }
    expect(installCommand("linux", PLAIN)).toBe(consts.INSTALL_COMMAND);
    expect(installCommand("mac", PLAIN)).toBe(consts.MAC_INSTALL_COMMAND);
    expect(installCommand("mac", PLAIN)).not.toContain("sudo");
  });

  test("what does not apply to a machine is not offered there", () => {
    expect(EVERY.filter((machine) => MACHINES[machine].switches.includes("packages"))).toEqual(["linux", "pi", "alpine"]);
    for (const machine of ["mac", "docker"] as const) {
      for (const { code = "" } of stepsFor(machine, { ...PLAIN, packages: true }, own)) expect(code).not.toContain("--allow-packages");
    }
    for (const page of Object.values(PAGES)) expect(page).toMatch(/`--allow-packages` \(/);
  });
});

describe("what comes out of the page itself", () => {
  test("both languages say the same to run, and the picker says it as they do", () => {
    const runs = { check: "uname -m", library: "apk add libstdc++", start: "docker compose up -d" };
    expect(own).toMatchObject({ ...runs, tunnel: "ssh -L 18254:127.0.0.1:18254 you@your-server" });
    // Whose machine it is, is said in the page's language.
    expect(ownCommands(PAGES.id)).toMatchObject({ ...runs, tunnel: "ssh -L 18254:127.0.0.1:18254 kamu@server-kamu" });
    for (const locale of ["en", "id"] as const) {
      const { compose } = ownCommands(PAGES[locale]);
      expect(compose.split("\n")[0]).toBe("services:");
      for (const line of compose.split("\n")) expect(shown(PAGES[locale])).toContain(`    ${line}\n`);
      expect(compose).toContain(`image: ${consts.TOKENS.DOCKER_IMAGE}\n`);
      expect(compose).not.toContain("@@");
    }
  });

  test("a page that no longer says one of them stops the build", () => {
    const lost: Record<string, string> = { "uname -m": "64-bit", "apk add": "Alpine", "docker compose up": "container", "`ssh -L": "tunnel", '"127.0.0.1:@@PORT@@:': "compose file" };
    for (const [line, said] of Object.entries(lost)) expect(() => ownCommands(PAGES.en.replaceAll(line, "…"))).toThrow(said);
  });

  test("the compose file publishes the port that was asked for, to the machine alone or to the network", () => {
    const portIn = (options: Partial<Options>) => /- "(.+:18254)"/.exec(stepsFor("docker", { ...PLAIN, ...options }, own)[0]!.code!)![1];
    expect([portIn({}), portIn({ port: 8080 }), portIn({ network: true }), portIn({ network: true, port: 8080 })]).toEqual(["127.0.0.1:18254:18254", "127.0.0.1:8080:18254", "18254:18254", "8080:18254"]);
  });
});

describe("the steps", () => {
  const says = (machine: Machine, options: Partial<Options> = {}) => stepsFor(machine, { ...PLAIN, ...options }, own).map((step) => step.say);

  test("each machine has its own, in the order they are done", () => {
    expect(says("linux")).toEqual(["run", "open", "tunnel"]);
    expect(says("pi")).toEqual(["check", "run", "open", "tunnel"]);
    expect(says("alpine")).toEqual(["library", "run", "open", "tunnel"]);
    expect(says("mac")).toEqual(["runMac", "open"]);
    expect(says("docker")).toEqual(["file", "start", "open", "tunnel"]);
    // Open to the network there is no tunnel to make, and something to mind.
    for (const machine of EVERY) expect(says(machine, { network: true }).slice(-2)).toEqual(["openNetwork", "mind"]);
  });

  test("the address to open is the one it was installed at", () => {
    const code = (options: Partial<Options>, say: string) => stepsFor("linux", { ...PLAIN, ...options }, own).find((step) => step.say === say)!.code;
    expect(code({}, "open")).toBe(consts.TOKENS.DASHBOARD_URL);
    expect(code({ port: 8080 }, "open")).toBe("http://127.0.0.1:8080/dashboard/");
    expect(code({ port: 8080 }, "tunnel")).toBe("ssh -L 8080:127.0.0.1:8080 you@your-server");
    expect(code({ port: 8080, network: true }, "openNetwork")).toBe("http://<address>:8080/dashboard/");
    // From elsewhere it has a name only its owner knows, and the step says which word stands for it.
    for (const locale of ["en", "id"] as const) {
      const markup = stepsMarkup(stepsFor("linux", { ...PLAIN, network: true }, own), { ...WORDS[locale], copy: "Copy" });
      expect(markup).toContain(`<code>${WORDS[locale].address}</code>`);
      expect(markup.replace(/<\/?span>/g, "")).toContain(`>http://${WORDS[locale].address}:18254/dashboard/<`);
    }
  });

  test("a port nobody can use is the usual one", () => {
    expect(["8080", "1", "65535"].map(portOf)).toEqual([8080, 1, 65535]);
    for (const typed of ["", "0", "-1", "65536", "80.5", "x", "8080; rm -rf ~"]) expect([typed, portOf(typed)]).toEqual([typed, 18254]);
  });
});

describe("the picker on its page", () => {
  const globals = borrowedGlobals();
  afterEach(() => globals.giveBack());

  interface El {
    textContent: string;
    innerHTML: string;
    hidden: boolean;
    checked: boolean;
    value: string;
    dataset: Record<string, string>;
    click: () => void;
    setAttribute: (name: string, value: string) => void;
    addEventListener: (what: string, hear: () => void) => void;
    dispatchEvent: (event: object) => boolean;
    querySelector: (found: string) => El | null;
    querySelectorAll: (found: string) => Iterable<El>;
  }
  async function page(open = "Linux") {
    const { en: frame } = (await import(join(SITE, "src/i18n/demos/frame.mjs"))) as { en: object };
    const dom = (await import(createRequire(join(ROOT, "apps/dashboard/package.json")).resolve("happy-dom"))) as { Window: new (options: object) => Record<string, unknown> & { document: El & { body: El; activeElement: El; addEventListener: El["addEventListener"] }; Event: new (what: string, how: object) => object; MutationObserver: new (hear: () => void) => { observe: (el: El, how: object) => void } } };
    const window = new dom.Window({ url: "https://nouride.com/en/docs/start/install/" });
    const { document } = window;
    document.body.innerHTML = `<section data-demo="install">${EVERY.map((machine) => `<label><input type="radio" name="demo-machine" value="${machine}"${machine === "linux" ? " checked" : ""}></label>`).join("")}
      ${["network", "packages"].map((name) => `<label data-switch="${name}"><input type="checkbox"></label>`).join("")}<input data-port type="number" value="18254"><ol data-steps></ol><p data-live></p></section>
      <starlight-tabs data-sync-key="platform"><ul role="tablist">${["Linux", "macOS", "Docker"].map((tab) => `<li><a role="tab" aria-selected="${tab === open}"> ${tab} </a></li>`).join("")}</ul></starlight-tabs>`;
    const root = document.querySelector("section")!;
    Object.assign(root.dataset, { words: JSON.stringify({ ...WORDS.en, ...frame }), own: JSON.stringify(own) });
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    // As the site's own tabs do it: the one pressed is the one selected.
    for (const tab of tabs) tab.addEventListener("click", () => tabs.forEach((one) => one.setAttribute("aria-selected", String(one === tab))));
    globals.borrow({ window, document, navigator: window.navigator, Element: window.Element, HTMLElement: window.HTMLElement, MutationObserver: window.MutationObserver, CustomEvent: window.CustomEvent });
    let cheers = 0;
    document.addEventListener("nouride:cheer", () => cheers++);
    openInstall(root);
    const radio = (machine: string) => root.querySelector(`[value="${machine}"]`)!;
    return {
      tabs,
      radio,
      code: () => [...root.querySelectorAll("[data-code]")].map((code) => code.textContent),
      cheers: () => cheers,
      root,
      picked: () => EVERY.find((machine) => radio(machine).checked),
      /** Whether what the picker hears of the tabs has reached it: this one is told after it. */
      tabsHeard() {
        let heard = false;
        new window.MutationObserver(() => (heard = true)).observe(document.querySelector('[role="tablist"]')!, { subtree: true, attributeFilter: ["aria-selected"] });
        return () => heard;
      },
      open: () => tabs.find((tab) => (tab as unknown as { getAttribute: (name: string) => string }).getAttribute("aria-selected") === "true")!.textContent.trim(),
      set(el: El, how: Partial<El>) {
        Object.assign(el, how);
        el.dispatchEvent(new window.Event("change", { bubbles: true }));
      },
    };
  }

  test("a machine picked shows its commands, and opens the page's tab about it", async () => {
    const at = await page();
    expect(at.code()).toEqual([consts.INSTALL_COMMAND, consts.TOKENS.DASHBOARD_URL!, own.tunnel]);
    at.set(at.radio("docker"), { checked: true });
    expect([at.open(), at.code()[1]]).toEqual(["Docker", "docker compose up -d"]);
    expect(at.root.querySelector('[data-switch="packages"]')!.hidden).toBe(true);
    at.set(at.root.querySelector('[data-switch="network"] input')!, { checked: true });
    expect(at.code()[0]).toContain('- "18254:18254"');
    at.set(at.radio("pi"), { checked: true });
    expect([at.open(), at.code()[0], at.code()[1]]).toEqual(["Linux", "uname -m", `${consts.INSTALL_COMMAND} -s -- --host 0.0.0.0`]);
    expect(at.root.querySelector("[data-live]")!.textContent).toBe("Raspberry Pi: 4 steps.");
  });

  test("a tab picked by hand, or kept from another visit, is the machine it shows", async () => {
    const kept = await page("macOS");
    expect([kept.picked(), kept.code()[0]]).toEqual(["mac", consts.MAC_INSTALL_COMMAND]);
    kept.tabs[0]!.click();
    await eventually(() => kept.picked() === "linux");
    expect(kept.code()[0]).toBe(consts.INSTALL_COMMAND);
    // The tab the picker opens itself is heard of too: it does not make of an Alpine the first of the Linux ones.
    kept.set(kept.radio("mac"), { checked: true });
    const heard = kept.tabsHeard();
    kept.set(kept.radio("alpine"), { checked: true });
    await eventually(heard);
    expect([kept.open(), kept.picked()]).toEqual(["Linux", "alpine"]);
  });

  test("a command copied is the demo played to its end, once", async () => {
    const at = await page();
    const copied: string[] = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } });
    const [button] = [...at.root.querySelectorAll("[data-copy]")];
    button!.click();
    await eventually(() => at.cheers() === 1);
    expect([copied, button!.textContent]).toEqual([[consts.INSTALL_COMMAND], "Copied"]);
    button!.textContent = "";
    button!.click();
    await eventually(() => button!.textContent === "Copied");
    expect([copied.length, at.cheers()]).toEqual([2, 1]);
  });

  test("a button is still there when a field above it says once more that it changed", async () => {
    const at = await page();
    const port = at.root.querySelector("[data-port]")!;
    at.set(port, { value: "8080" });
    const [button] = [...at.root.querySelectorAll("[data-copy]")];
    // The field loses the focus to the button, and says "changed" between the press and its end.
    at.set(port, {});
    expect([...at.root.querySelectorAll("[data-copy]")][0]).toBe(button!);
    expect(at.code()[0]).toContain("--port 8080");
  });

  test("what the page has before a script runs is what the script draws first", async () => {
    const { en: frame } = (await import(join(SITE, "src/i18n/demos/frame.mjs"))) as { en: { copy: string } };
    const at = await page();
    // Read back out of an element, so both are written the way this browser writes markup.
    const before = at.root.querySelector("[data-live]")!;
    before.innerHTML = stepsMarkup(stepsFor("linux", PLAIN, own), { ...WORDS.en, ...frame });
    expect(at.root.querySelector("[data-steps]")!.innerHTML).toBe(before.innerHTML);
  });
});
