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
import { join } from "node:path";
import { eventually } from "../wait.ts";
import { leavePage, openPage, ROOT, SITE, site, wordsOf } from "./site-demo/page.ts";

const read = (file: string) => readFileSync(join(SITE, file), "utf8");

type Machine = "linux" | "pi" | "mac" | "docker" | "alpine";
type Options = { network: boolean; packages: boolean; port: number };
type Own = Record<"check" | "library" | "compose" | "start" | "tunnel" | "byHand", string>;
type Step = { say: string; code?: string; file?: string };
type Words = { machines: Record<Machine, string>; steps: Record<string, string>; copy: string; address: string };
const { MACHINES, PLAIN, installCommand, openInstall, ownCommands, portOf, stepsFor, stepsMarkup } = await site<{
  MACHINES: Record<Machine, { tab: string; switches: string[] }>;
  PLAIN: Options;
  installCommand: (machine: Machine, options: Options) => string;
  openInstall: (root: unknown) => void;
  ownCommands: (body: string, installer: string) => Own;
  portOf: (typed: string) => number;
  stepsFor: (machine: Machine, options: Options, own: Own) => Step[];
  stepsMarkup: (steps: Step[], words: Words) => string;
}>("demos/install.mjs");
const consts = await site<{ TOKENS: Record<string, string>; INSTALL_COMMAND: string; MAC_INSTALL_COMMAND: string }>("consts.mjs");
const PAGES = { en: read("src/content/docs/en/docs/start/install.mdx"), id: read("src/content/docs/id/docs/start/install.mdx") };
/** The page as a reader sees it, its values put in. */
const shown = (page: string) => page.replace(/@@([A-Z_]+)@@/g, (_, name: string) => consts.TOKENS[name]!);
const INSTALLER = readFileSync(join(ROOT, "scripts/install.sh"), "utf8");
const own = ownCommands(PAGES.en, INSTALLER);
const WORDS = { en: await wordsOf<Words>("install", "en"), id: await wordsOf<Words>("install", "id") };
const [LINUXES, EVERY] = [["linux", "pi", "alpine"] as const, Object.keys(MACHINES) as Machine[]];

describe("the installer's commands", () => {
  test("every one it can make is taken by the installer as it was meant", () => {
    const loop = /^while \[ \$# -gt 0 \]; do\n[\s\S]*?^done$/m.exec(INSTALLER)![0];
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
    const meant = asked.map(({ machine, options }) => [options.network ? "0.0.0.0" : "", options.port, options.packages && (machine === "linux" || machine === "pi") ? "1" : ""].join("|"));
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
    expect(EVERY.filter((machine) => MACHINES[machine].switches.includes("packages"))).toEqual(["linux", "pi"]);
    // Alpine has no systemd, and there the installer passes the flag by.
    expect(INSTALLER).toContain('warn "--allow-packages needs systemd on Linux; skipped"');
    for (const machine of ["mac", "docker", "alpine"] as const) {
      for (const { code = "" } of stepsFor(machine, { ...PLAIN, packages: true }, own)) expect(code).not.toContain("--allow-packages");
    }
    for (const page of Object.values(PAGES)) expect(page).toMatch(/`--allow-packages` \(/);
  });
});

describe("what comes out of the page itself, and out of the installer", () => {
  test("both languages say the same to run, and the picker says it as they do", () => {
    const runs = { check: "uname -m", library: "apk add libstdc++", start: "docker compose up -d" };
    expect(own).toMatchObject({ ...runs, tunnel: "ssh -L 18254:127.0.0.1:18254 you@your-server" });
    // Whose machine it is, is said in the page's language.
    expect(ownCommands(PAGES.id, INSTALLER)).toMatchObject({ ...runs, tunnel: "ssh -L 18254:127.0.0.1:18254 kamu@server-kamu" });
    for (const locale of ["en", "id"] as const) {
      const { compose } = ownCommands(PAGES[locale], INSTALLER);
      expect(compose.split("\n")[0]).toBe("services:");
      for (const line of compose.split("\n")) expect(shown(PAGES[locale])).toContain(`    ${line}\n`);
      expect(compose).toContain(`image: ${consts.TOKENS.DOCKER_IMAGE}\n`);
      expect(compose).not.toContain("@@");
    }
  });

  test("a system without systemd is told what the installer tells it: how to start Nouride as its own user", () => {
    // As its end prints it on such a system, run here with nothing but that end.
    const end = /^elif \[ "\$OS" = "Darwin" \][\s\S]*?^else\n([\s\S]*?)^fi$/m.exec(INSTALLER.slice(INSTALLER.indexOf('step "systemd unit"')))![1]!;
    const [user, dir] = ["SERVICE_USER", "INSTALL_DIR"].map((name) => new RegExp(`^${name}=.*$`, "m").exec(INSTALLER)![0]);
    const out = spawnSync("sh", ["-c", `step() { :; }\nsay() { echo "$1"; }\n${user}\n${dir}\n${end}`], { encoding: "utf8" });
    expect(out.stdout.split("\n").map((line) => line.trim())).toContain(own.byHand);
    expect(own.byHand).toBe("su -s /bin/sh nouride -c 'cd /srv/nouride && ./nouride start'");
  });

  test("a page or an installer that no longer says one of them stops the build", () => {
    const lost: Record<string, string> = { "uname -m": "64-bit", "apk add": "Alpine", "docker compose up": "container", "`ssh -L": "tunnel", '"127.0.0.1:@@PORT@@:': "compose file" };
    for (const [line, said] of Object.entries(lost)) expect(() => ownCommands(PAGES.en.replaceAll(line, "…"), INSTALLER)).toThrow(said);
    expect(() => ownCommands(PAGES.en, INSTALLER.replaceAll("nouride start", "nouride run"))).toThrow("by hand");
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
    expect(says("alpine")).toEqual(["library", "runRoot", "byHand", "open", "tunnel"]);
    expect(says("mac")).toEqual(["runMac", "open"]);
    expect(says("docker")).toEqual(["file", "start", "open", "tunnel"]);
    // Open to the network there is no tunnel to make, and something to mind.
    for (const machine of EVERY) expect(says(machine, { network: true }).slice(-2)).toEqual(["openNetwork", "mind"]);
  });

  test("on Alpine one is root: nothing needs `sudo`, and `curl` is there before it is used", () => {
    const [library, run, start] = stepsFor("alpine", { ...PLAIN, port: 8080, network: true }, own).map(({ code = "" }) => code);
    expect(library).toBe(`${own.library} curl`);
    expect(run).toBe(`${consts.MAC_INSTALL_COMMAND} -s -- --host 0.0.0.0 --port 8080`);
    expect([library, run, start].join(" ")).not.toContain("sudo");
  });

  test("the address to open is the one it was installed at", () => {
    const code = (options: Partial<Options>, say: string) => stepsFor("linux", { ...PLAIN, ...options }, own).find((step) => step.say === say)!.code;
    expect(code({}, "open")).toBe(consts.TOKENS.DASHBOARD_URL);
    expect(code({ port: 8080 }, "open")).toBe("http://127.0.0.1:8080/dashboard/");
    expect(code({ port: 8080 }, "tunnel")).toBe("ssh -L 8080:127.0.0.1:8080 you@your-server");
    expect(code({ port: 8080, network: true }, "openNetwork")).toBe("http://<address>:8080/dashboard/");
    // From elsewhere it has a name only its owner knows, and the step says which word stands for it.
    for (const locale of ["en", "id"] as const) {
      const markup = stepsMarkup(stepsFor("linux", { ...PLAIN, network: true }, own), WORDS[locale]);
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
  afterEach(leavePage);

  async function page(open = "Linux") {
    const body = `${EVERY.map((machine) => `<label><input type="radio" name="demo-machine" value="${machine}"${machine === "linux" ? " checked" : ""}></label>`).join("")}
      ${["network", "packages"].map((name) => `<label data-switch="${name}"><input type="checkbox"></label>`).join("")}<input data-port type="number" value="18254"><ol data-steps></ol>`;
    const beside = `<starlight-tabs data-sync-key="platform"><ul role="tablist">${["Linux", "macOS", "Docker"].map((tab) => `<li><a role="tab" aria-selected="${tab === open}"> ${tab} </a></li>`).join("")}</ul></starlight-tabs>`;
    const at = await openPage("install", body, { words: await wordsOf("install", "en"), own, beside });
    const { document, MutationObserver } = at.window;
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    // As the site's own tabs do it: the one pressed is the one selected.
    for (const tab of tabs) tab.addEventListener("click", () => tabs.forEach((one) => one.setAttribute("aria-selected", String(one === tab))));
    openInstall(at.root);
    const radio = (machine: string) => at.find(`[value="${machine}"]`);
    return {
      ...at,
      tabs,
      radio,
      code: () => at.all("[data-code]").map((code) => code.textContent),
      picked: () => EVERY.find((machine) => radio(machine).checked),
      /** Whether what the picker hears of the tabs has reached it: this one is told after it. */
      tabsHeard() {
        let heard = false;
        new MutationObserver(() => (heard = true)).observe(document.querySelector('[role="tablist"]')!, { subtree: true, attributeFilter: ["aria-selected"] });
        return () => heard;
      },
      open: () => tabs.find((tab) => tab.getAttribute("aria-selected") === "true")!.textContent.trim(),
    };
  }

  test("a machine picked shows its commands, and opens the page's tab about it", async () => {
    const at = await page();
    expect(at.code()).toEqual([consts.INSTALL_COMMAND, consts.TOKENS.DASHBOARD_URL!, own.tunnel]);
    at.set(at.radio("docker"), { checked: true });
    expect([at.open(), at.code()[1]]).toEqual(["Docker", "docker compose up -d"]);
    expect(at.find('[data-switch="packages"]').hidden).toBe(true);
    at.set(at.find('[data-switch="network"] input'), { checked: true });
    expect(at.code()[0]).toContain('- "18254:18254"');
    at.set(at.radio("pi"), { checked: true });
    expect([at.open(), at.code()[0], at.code()[1]]).toEqual(["Linux", "uname -m", `${consts.INSTALL_COMMAND} -s -- --host 0.0.0.0`]);
    expect(at.find("[data-live]").textContent).toBe("Raspberry Pi: 4 steps.");
  });

  test("a port nobody can use does not stay in the field while the commands have another", async () => {
    const at = await page();
    const port = at.find("[data-port]");
    for (const [typed, used] of [["70000", "18254"], ["8080", "8080"], ["", "18254"]] as const) {
      at.set(port, { value: typed }, "input");
      at.set(port, {});
      expect([typed, port.value, at.code()[1]]).toEqual([typed, used, `http://127.0.0.1:${used}/dashboard/`]);
    }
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
    const [button] = at.all("[data-copy]");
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
    const port = at.find("[data-port]");
    at.set(port, { value: "8080" });
    const [button] = at.all("[data-copy]");
    // The field loses the focus to the button, and says "changed" between the press and its end.
    at.set(port, {});
    expect(at.all("[data-copy]")[0]).toBe(button!);
    expect(at.code()[0]).toContain("--port 8080");
  });

  test("what the page has before a script runs is what the script draws first", async () => {
    const at = await page();
    // Read back out of an element, so both are written the way this browser writes markup.
    const before = at.find("[data-live]");
    before.innerHTML = stepsMarkup(stepsFor("linux", PLAIN, own), WORDS.en);
    expect(at.find("[data-steps]").innerHTML).toBe(before.innerHTML);
  });
});
