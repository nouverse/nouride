/**
 * The Agents page's demo: the agent it makes is the one Nouride makes.
 *
 * Somebody reads there what a character is and what its files say, and then makes one. So each is made for real here,
 * by the service behind the dashboard's New Agent form, and the demo's files, its id, the line the other agents read
 * and its cat are held to what came of it.
 */

import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentRegistry } from "@nouride/persona";
import { SecretStore } from "@nouride/secrets";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import { busConventionLines, describePeers } from "@/modules/router/agent-mentions.ts";
import { PRESETS } from "@/modules/setup/presets.ts";
import { SetupService } from "@/modules/setup/service.ts";
import { leavePage, type Locale, openPage, type Page, ROOT, SITE, site, wordsOf } from "./site-demo/page.ts";

type Character = "nourider" | "researcher" | "assistant" | "developer";
type Ask = "missed" | "slow" | "note";
type Look = Record<string, string>;
type Agent = { name: string; headline: string; character: Character };
type Words = { asks: Record<Ask, string>; answers: Record<Character, Record<Ask, string>> };
const { CHARACTERS, START, idOf, identityOf, lookOf, openAgents, peerLine, ruleOf, soulOf, startsAs } = await site<{
  CHARACTERS: Record<Character, { label: string; headline: string; soul: string; look?: Look; shows: Record<Ask, number> }>;
  START: { name: string; character: Character; ask: Ask };
  idOf: (name: string) => string;
  identityOf: (agent: Agent) => string;
  lookOf: (id: string) => Look;
  openAgents: (root: unknown) => void;
  peerLine: (agent: Agent) => string;
  ruleOf: (character: Character, ask: Ask) => string;
  soulOf: (character: Character) => string;
  startsAs: (agent: Agent) => Look;
}>("demos/agents.mjs");
const WORDS = { en: await wordsOf<Words>("agents", "en"), id: await wordsOf<Words>("agents", "id") };
const NAMES = Object.keys(CHARACTERS) as Character[];
const ASKS = Object.keys(WORDS.en.asks) as Ask[];

// By paths that are put together: the dashboard's own types are not this package's to check.
const cats = join(ROOT, "apps/dashboard/src/commons/cat");
const office = (await import(join(cats, "look.ts"))) as { lookOf: (id: string) => Look };
const { compose } = (await import(join(cats, "compose.ts"))) as { compose: (look: Look, pose: string) => (string | null)[][] };

afterEach(leavePage);

describe("the agent it makes", () => {
  let home = "";
  let made: { setup: SetupService; registry: AgentRegistry };
  const create = (agent: Agent, headline?: string) =>
    made.setup.createAgent({ id: idOf(agent.name), displayName: agent.name, systemPrompt: "", model: "gpt-4o", actor: "t", preset: agent.character, ...(headline ? { headline } : {}) });
  const file = (id: string, name: string) => readFileSync(join(home, "agents", id, name), "utf8");
  /** What the others' prompt says of it. */
  const others = (id: string) => busConventionLines({ others: [id], hasTool: true, about: describePeers([id], (one) => made.registry.get(one)) });

  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), "nouride-site-agents-"));
    const [dataDir, agentsDir] = [join(home, "data"), join(home, "agents")];
    for (const dir of [dataDir, agentsDir]) mkdirSync(dir);
    const config = structuredClone(DEFAULT_CONFIG);
    Object.assign(config.daemon, { dataDir, agentsDir, workspaceDir: join(home, "workspace"), orchestrator: "" });
    config.providers = {};
    const secrets = await SecretStore.open(dataDir, {});
    const providers = new ProviderRegistry(config.providers, secrets);
    const registry = await AgentRegistry.create({ agentsDir, llmDefaults: config.llm.defaults, knownProviders: () => providers.names() });
    const fetchImpl = (async () => Response.json({ data: [{ id: "gpt-4o" }] })) as unknown as typeof fetch;
    const setup = new SetupService({ config, configPath: join(home, "config.toml"), dataDir, agentsDir, secrets, providers, registry, userCount: () => 1, fetchImpl });
    await setup.saveProvider({ kind: "openai", baseUrl: "https://x/v1", apiKey: "sk-test-key-value", actor: "t" });
    made = { setup, registry };
  });
  afterAll(() => rmSync(home, { recursive: true, force: true }));

  test("each character is one a new agent can start as, in the product's words", () => {
    const own = ({ label, headline, soul, look }: { label: string; headline: string; soul: string; look?: object }) => ({ label, headline, soul, look });
    expect(NAMES.map((id) => ({ id, ...own(CHARACTERS[id]) }))).toEqual(PRESETS.filter(({ id }) => id !== "custom").map((preset) => ({ id: preset.id as Character, ...own(preset) })));
  });

  test("its two files are the ones that are written, and the others read of it what it says", async () => {
    for (const character of NAMES) {
      const agent = { name: `Mira's ${character} **1**`, character, headline: CHARACTERS[character].headline };
      const id = idOf(agent.name);
      expect(await create(agent)).toMatchObject({ ok: true, id: `mira-s-${character}-1` });
      expect(file(id, "IDENTITY.md")).toBe(identityOf(agent));
      expect(file(id, "SOUL.md")).toBe(soulOf(character));
      expect(others(id)).toContain(`  - ${peerLine(agent)}`);
      expect(made.registry.get(id)!.config.look ?? null).toEqual(CHARACTERS[character].look ?? null);
    }
  });

  test("so are the ones with a headline of their own, up to the longest that can be typed", async () => {
    const component = readFileSync(join(SITE, "src/components/demos/Agents.astro"), "utf8");
    const [name, headline] = [/<input [^>]*maxlength="(\d+)"/, /<textarea [^>]*maxlength="(\d+)"/].map((field) => Number(field.exec(component)![1]));
    const typed = [
      ["Gudang", "**Stok** barang: __hitung__, catat >>> dan pesan"],
      ["- Loki", "- what is left of a list"],
      ["Same", "Same"],
      ["n".repeat(name!), "word ".repeat(headline! / 5 - 1).concat("words")],
    ] as const;
    for (const [called, purpose] of typed) {
      const agent: Agent = { name: called, character: "assistant", headline: purpose };
      expect(await create(agent, purpose)).toMatchObject({ ok: true });
      expect(file(idOf(called), "IDENTITY.md")).toBe(identityOf(agent));
      expect(others(idOf(called))).toContain(`  - ${peerLine(agent)}`);
    }
  });

  test("its id is the one the setup makes of the name, and never one that is refused", () => {
    const [service, wizard, own] = ["apps/engine/src/modules/setup/service.ts", "apps/dashboard/src/modules/setup/AgentStep.tsx", "apps/site/src/demos/agents.mjs"].map((path) => readFileSync(join(ROOT, path), "utf8"));
    // The rule is written inside the wizard's form, so the two are compared as they are written.
    const rule = (source: string) => /\.toLowerCase\(\)\s*(\.replace\([\s\S]*?\.slice\(0, \d+\))/.exec(source)![1]!.replace(/\s+/g, "").replaceAll("'", '"');
    expect(rule(own!)).toBe(rule(wizard!));
    const names = ["Pixel", "Kopi Hitam", " -x9- ", "R2-D2!", "Größe", "Mira & Co.", "a".repeat(60), `${"ab-".repeat(11)}c`];
    expect(names.map(idOf)).toEqual(["pixel", "kopi-hitam", "x9", "r2-d2", "gr-e", "mira-co", "a".repeat(32), "ab-".repeat(10).concat("ab")]);
    // One it cannot have, of any kind, is another in its place.
    const reserved = [.../RESERVED_AGENT_IDS = new Set\(\[(.+?)\]\)/.exec(service!)![1]!.matchAll(/"([a-z]+)"/g)].map((word) => word[1]!);
    expect(reserved.length).toBeGreaterThan(5);
    for (const refused of [...reserved, "gone-7", "x", "2 cats", "!!!", "", "ありがとう"]) {
      expect([refused, made.setup.agentIdProblem(refused) === null, idOf(refused)]).toEqual([refused, false, "my-agent"]);
    }
    for (const id of [...names.map(idOf), "my-agent", "gone-fishing", "sharedthing"]) expect([id, made.setup.agentIdProblem(id), idOf(id)]).toEqual([id, null, id]);
  });

  test("its cat is the one it has in the Office", () => {
    const ids = ["pixel", "nouva", "my-agent", ...[...Array(600).keys()].map((n) => `agent-${n * 7919}`)];
    const looks = ids.map((id) => office.lookOf(id));
    expect(ids.map(lookOf)).toEqual(looks);
    // Both ways a pair of headphones goes were among them: worn, and left off under a hat.
    expect(new Set(looks.map((look) => look.hat)).size).toBe(6);
    expect(startsAs({ name: "Kopi Hitam", headline: "", character: "developer" })).toEqual(office.lookOf("kopi-hitam"));
    expect(startsAs({ name: "Kopi Hitam", headline: "", character: "nourider" })).toEqual({ ...PRESETS[0]!.look });
  });
});

describe("what it answers", () => {
  test("each answer is another line of that character's, and no two answers are the same", () => {
    for (const character of NAMES) {
      const lines = CHARACTERS[character].soul.split("\n").filter((line) => line.startsWith("- "));
      const shown = ASKS.map((ask) => `- ${ruleOf(character, ask)}`);
      expect([character, new Set(shown).size, shown.filter((line) => !lines.includes(line))]).toEqual([character, ASKS.length, []]);
      // The last is every character's, so an answer that shows it shows nothing of this one.
      expect(shown).not.toContain(lines.at(-1)!);
    }
    for (const { answers } of [WORDS.en, WORDS.id]) expect(new Set(NAMES.flatMap((character) => ASKS.map((ask) => answers[character][ask]))).size).toBe(NAMES.length * ASKS.length);
  });
});

describe("on its page", () => {
  const radio = (name: string, options: string[], picked: string) => options.map((value) => `<input type="radio" name="demo-${name}" value="${value}"${value === picked ? " checked" : ""}>`).join("");
  const BODY = `<canvas data-cat></canvas><input data-name><textarea data-headline></textarea>${radio("character", NAMES, START.character)}${radio("ask", ASKS, START.ask)}
    <ol data-chat></ol>${["behind", "soul", "identity", "peer", "folder"].map((name) => `<div data-${name}></div>`).join("")}`;
  /** Its page, the picture on its canvas, and what it does once it has waved. */
  async function open(locale: Locale = "en") {
    const page = await openPage("agents", BODY, { words: WORDS[locale] });
    const picture = Array.from({ length: 32 }, () => Array<string | null>(32).fill(null));
    const paper = { fillStyle: "", clearRect: () => picture.forEach((row) => row.fill(null)), fillRect: (x: number, y: number) => (picture[y]![x] = paper.fillStyle) };
    Object.assign(page.find("[data-cat]"), { getContext: () => paper });
    openAgents(page.root);
    return { page, picture };
  }
  const pick = (page: Page, name: "character" | "ask", value: string) => page.set(page.find(`[name="demo-${name}"][value="${value}"]`), { checked: true });
  const text = (page: Page, part: string) => page.find(`[data-${part}]`).textContent;
  const chat = (page: Page) => page.all("[data-chat] li").map((line) => ("mine" in line.dataset ? "?" : `${line.querySelector("b")!.textContent}: `) + line.querySelector("div")!.textContent);
  /** An answer as it looks in the chat, its code no longer between marks. */
  const says = (character: Character, ask: Ask) => WORDS.en.answers[character][ask].replaceAll("`", "");

  test("it opens on one that has answered, with the line behind it marked in its file", async () => {
    const { page } = await open();
    const agent = { name: START.name, character: START.character, headline: CHARACTERS[START.character].headline };
    expect(chat(page)).toEqual([`?${WORDS.en.asks[START.ask]}`, `Pixel · Assistant: ${says(START.character, START.ask)}`]);
    expect(page.find("[data-soul] [data-code]").textContent).toBe(soulOf(START.character));
    expect(page.find("[data-soul] mark").textContent).toBe(ruleOf(START.character, START.ask));
    expect(text(page, "behind")).toContain(`“${ruleOf(START.character, START.ask)}”`);
    expect(page.find("[data-identity] [data-code]").textContent).toBe(identityOf(agent));
    expect(page.find("[data-identity]").querySelector("mark")).toBeNull();
    expect([text(page, "peer"), text(page, "live"), page.cheers()]).toEqual([peerLine(agent), "", 0]);
    expect(text(page, "folder")).toContain(".nouride/agents/pixel/");
    expect(page.find("[data-headline]").getAttribute("placeholder")).toBe(agent.headline);
  });

  test("the same question to another character is answered under the first, and that is its end", async () => {
    const { page } = await open();
    pick(page, "ask", "slow");
    expect(chat(page).slice(2)).toEqual([`?${WORDS.en.asks.slow}`, `Pixel · Assistant: ${says("assistant", "slow")}`]);
    expect([text(page, "live"), page.cheers()]).toEqual([`Pixel: ${says("assistant", "slow")}`, 0]);
    pick(page, "character", "developer");
    expect(chat(page).slice(3)).toEqual([`Pixel · Assistant: ${says("assistant", "slow")}`, `Pixel · Developer: ${says("developer", "slow")}`]);
    expect(page.find("[data-soul] mark").textContent).toBe(ruleOf("developer", "slow"));
    expect([text(page, "peer"), page.cheers()]).toEqual([`pixel: Pixel. ${CHARACTERS.developer.headline}`, 1]);
    // An answer is said without a chat's own marks, and only the last few are kept.
    pick(page, "ask", "note");
    expect(text(page, "live")).toContain("one line in hours.json and");
    for (const character of [...NAMES, ...NAMES]) pick(page, "character", character);
    expect(chat(page).filter((line) => !line.startsWith("?"))).toEqual([...NAMES, ...NAMES].map((character) => `Pixel · ${CHARACTERS[character].label}: ${says(character, "note")}`));
  });

  test("a name and a headline of the reader's go everywhere as they are typed, as text, and nothing is asked again", async () => {
    const { page } = await open("id");
    const [name, headline] = [page.find("[data-name]"), page.find("[data-headline]")];
    page.set(name, { value: "  <b>Kopi</b> \n Hitam " }, "input");
    expect(chat(page)).toEqual([`?${WORDS.id.asks.missed}`, `<b>Kopi</b> Hitam · Assistant: ${WORDS.id.answers.assistant.missed}`]);
    expect(page.find("[data-identity] [data-code]").textContent).toContain("- **Name:** <b>Kopi</b> Hitam\n");
    expect(page.all("[data-identity] b, [data-peer] b, [data-chat] b b")).toEqual([]);
    expect(page.all(".demo-file").map((file) => file.textContent)).toEqual(["b-kopi-b-hitam/SOUL.md", "b-kopi-b-hitam/IDENTITY.md"]);
    page.set(headline, { value: "Kopi\nuntuk <i>tamu</i>" }, "input");
    expect(page.find("[data-identity] [data-code]").textContent).toEndWith("- **Headline:** Kopi untuk <i>tamu</i>\n");
    // The answer does not come in again while somebody types, and what changed is said once they are done.
    expect(["still" in page.find("[data-chat]").dataset, text(page, "live")]).toEqual([true, ""]);
    page.set(headline, {});
    expect(text(page, "live")).toBe("b-kopi-b-hitam: <b>Kopi</b> Hitam. Kopi untuk <i>tamu</i>");
    expect([chat(page).length, page.cheers()]).toEqual([2, 0]);
    // A field emptied is what it was before.
    page.set(headline, { value: " " }, "input");
    page.set(name, { value: "" }, "input");
    expect(text(page, "peer")).toBe(`pixel: Pixel. ${CHARACTERS.assistant.headline}`);
    pick(page, "character", "nourider");
    expect(["still" in page.find("[data-chat]").dataset, chat(page).length]).toEqual([false, 3]);
  });

  test("where there is no room for its name beside the cat, the name stands under it", () => {
    expect(readFileSync(join(SITE, "src/styles/demos.css"), "utf8")).toMatch(/\n@media \(max-width: 18rem\) \{\n {2}\.demo-who \{\n {4}grid-template-columns: minmax\(0, 1fr\);/);
  });

  test("its cat waves once it has answered, and stands where a reader asked for less motion", async () => {
    let later = () => {};
    const timer = spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void) => ((later = run), 7)) as unknown as typeof setTimeout);
    const cat = (name: string, character: Character, pose: string) => compose(startsAs({ name, headline: "", character }), pose);
    try {
      const { page, picture } = await open();
      expect(picture).toEqual(cat("Pixel", "assistant", "stand"));
      page.set(page.find("[data-name]"), { value: "Loki" }, "input");
      expect(picture).toEqual(cat("Loki", "assistant", "stand"));
      pick(page, "character", "nourider");
      expect(picture).toEqual(cat("Loki", "nourider", "wave"));
      later();
      expect(picture).toEqual(cat("Loki", "nourider", "stand"));
      Object.assign(globalThis, { matchMedia: () => ({ matches: true }) });
      pick(page, "character", "researcher");
      expect(picture).toEqual(cat("Loki", "researcher", "stand"));
    } finally {
      timer.mockRestore();
      Reflect.deleteProperty(globalThis, "matchMedia");
    }
    expect(cat("Loki", "nourider", "wave")).not.toEqual(cat("Loki", "nourider", "stand"));
  });
});
