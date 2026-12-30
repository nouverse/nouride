/**
 * What one agent has of another's by a copy (`agent_copy`, `setup/agent-copies.ts`), by the ten cases it was agreed on:
 * a sign-in found at another agent and asked for once, given ahead to several, refused, renewed for all with no
 * question, another account a new question, taken away, an ordinary file once, and shared work never through it.
 * Through the executor's own caller, a real registry, a migrated database and real files: only the person's answer and
 * the browsers open on the machine are stood in for.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { AgentRegistry } from "@nouride/persona";
import { askedAtEveryLevel, skipsApproval } from "@nouride/policy";
import { openDatabase, type SqliteDb } from "@nouride/runtime";
import { adminOnly, adminOnlyNotice, type ApprovalRequest, type ToolCall } from "@nouride/shared";
import type { AuditEntry } from "@/commons/audit.store.ts";
import { migrate } from "@/db/index.ts";
import { lends } from "@/modules/external-agents/lent-tools.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { ToolCaller } from "@/modules/llm/executor/tool-caller.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import { AgentCopies } from "@/modules/setup/agent-copies.ts";
import { SignInStore } from "@/modules/setup/sign-ins.store.ts";
import type { ApprovalAsk } from "@/modules/tools/approval.ts";
import { createAgentCopyTool } from "@/modules/tools/builtins/agent-copy.ts";
import { createBuiltinTools, resolveToolset } from "@/modules/tools/registry.ts";
import { eventually, fakeAgent, tempDir } from "../helpers.ts";

const NAMES = { nouva: "Nouva", nestor: "Nestor", nexa: "Nexa", nash: "Nash", door: "Door" };
const X = { site: "x.com", account: "@nouride_ai" };
const PROFILE = "browser/profiles/x-nouride";
const COOKIES = `${PROFILE}/Default/Network/Cookies`;
const MEANS = "can do all that account can there, and wherever else that browser is signed in. After a new sign-in there at any agent that has it, the others get that one too, without asking.";

let root: string;
let workspace: string;
let db: SqliteDb;
let store: SignInStore;
let registry: AgentRegistry;
let copies: AgentCopies;
let audit: AuditEntry[];
/** The browsers open on the machine, by the profile each names. */
let open: { pid: number; value: string }[];
let clock: number;
/** The questions put to a person, their answers by id, and the noes by the chat they were said in. */
let answers: Map<string, Pick<ApprovalRequest, "agentId" | "status" | "hardlineClass" | "reason">>;
/** Agents opened to everyone, or switched off, after a yes. */
let opened: Set<string>;
let off: Set<string>;
let denials: { chat: string; reason: string }[];

const BY_ITSELF = "\nOne you need and do not have: `copy` it now. That call is the question, so ask the person nothing in words before it.";
const folder = (agent: string) => join(workspace, "private", agent);
const put = (agent: string, path: string, words: string) => {
  mkdirSync(dirname(join(folder(agent), path)), { recursive: true });
  writeFileSync(join(folder(agent), path), words);
};
const read = (agent: string, path: string) => (existsSync(join(folder(agent), path)) ? readFileSync(join(folder(agent), path), "utf8") : null);
const signedIn = (agent: string, words: string, profile = PROFILE) => {
  put(agent, `${profile}/Local State`, "{}");
  put(agent, `${profile}/Default/Network/Cookies`, words);
};

beforeEach(async () => {
  root = tempDir("agent-copy");
  workspace = join(root, ".nouride", "workspace");
  const agents = join(root, "agents");
  for (const [id, name] of Object.entries(NAMES)) {
    mkdirSync(join(agents, id), { recursive: true });
    mkdirSync(folder(id), { recursive: true });
    writeFileSync(join(agents, id, "IDENTITY.md"), `# IDENTITY\n- Name: ${name}\n`);
    writeFileSync(join(agents, id, "config.toml"), `${id === "door" ? '[agent]\naccess = "open"\n[open]\nmax_daily_tokens = 1000\nmax_daily_messages_per_person = 5\n' : ""}[llm]\nprovider = "test"\n[tools]\nenabled = ["read"]\n`);
  }
  registry = await AgentRegistry.create({ agentsDir: agents, llmDefaults: { provider: "test", model: "m", maxTokens: 1000, temperature: 0.5 }, knownProviders: ["test"] });
  db = openDatabase(join(root, "nouride.db"));
  migrate(db);
  store = new SignInStore(db);
  audit = [];
  open = [];
  clock = Date.UTC(2026, 11, 23);
  zone = "UTC";
  answers = new Map();
  denials = [];
  opened = new Set();
  off = new Set();
  const seen = <T extends { config: { id: string; access?: string } } | undefined>(agent: T): T => (agent && opened.has(agent.config.id) ? { ...agent, config: { ...agent.config, access: "open" } } : agent);
  const live = { get: (id: string) => seen(registry.get(id)), enabled: () => registry.enabled().filter((agent) => !off.has(agent.config.id)).map(seen) };
  copies = new AgentCopies({ registry: live, signIns: store, workspaceDir: workspace, audit: { record: (entry) => void audit.push(entry) }, browsers: () => open, now: () => (clock += 1_000), closesWithinMs: 0 });
});
afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

type Answer = "approved" | "denied";
let zone: string;
/** One call of an agent's through the executor's caller, in a chat, every question answered `answer`. */
async function call(by: string, args: Record<string, unknown>, { answer = "approved", chat = "555", level = "trusted" }: { answer?: Answer; chat?: string; level?: string } = {}) {
  const tool = createAgentCopyTool({ copies, denied: (_gateway, chatId) => denials.filter((one) => one.chat === chatId).map((one) => one.reason), approval: (id) => answers.get(id) ?? null, timezone: () => zone });
  const agent = registry.get(by)!;
  const toolset = resolveToolset(agent, createBuiltinTools({ security: DEFAULT_CONFIG.security }), DEFAULT_CONFIG.security, { agentCopyTool: tool });
  const asked: ApprovalAsk[] = [];
  const approvals = {
    available: true,
    request: async (ask: ApprovalAsk) => {
      asked.push(ask);
      if (answer === "denied") denials.push({ chat, reason: ask.reason });
      const id = `apr_${answers.size + 1}`;
      answers.set(id, { agentId: ask.agentId, status: answer, ...(ask.hardlineClass ? { hardlineClass: ask.hardlineClass } : {}), reason: ask.reason });
      return answer === "approved" ? { status: "approved", id, by: "gading", decision: "allow-once" } : { status: "denied" };
    },
    previewOf: () => null,
  };
  const caller = new ToolCaller({ approvalLevel: () => level, approvals } as unknown as ExecutorDeps);
  const req = { toolset, agent, sessionId: `ses_${by}`, chatId: chat, gateway: "telegram", gatewayId: `telegram:${by}`, senderId: "555", chatType: "dm", workspaceDir: folder(by), workspaceRoots: [folder(by)], ownFolders: [folder(by)] } as unknown as TurnRequest;
  const result = await caller.run(req, { id: "c1", name: "agent_copy", arguments: args } satisfies ToolCall, 8_000);
  return { said: result.content, isError: result.isError === true, asked: asked.map((one) => one.reason), asks: asked };
}
const keep = (by: string, account = X.account, path = PROFILE) => call(by, { action: "keep_sign_in", site: X.site, account, path });
const has = () => store.all().map((row) => `${row.agentId} ${row.account}${row.signedInAt === 0 ? " (waits)" : ""}`);

describe("a sign-in", () => {
  test("case 1: written down after the first, with no question, and the agent told to say in one line that others can have it", async () => {
    signedIn("nouva", "auth=1");
    const kept = await call("nouva", { action: "keep_sign_in", site: "https://www.X.com/login", account: X.account, path: join(folder("nouva"), PROFILE) });
    expect(kept).toMatchObject({ asked: [], isError: false });
    expect(kept.said).toBe(`Written down: ${PROFILE} is your sign-in to x.com as @nouride_ai.\nTell the person in one line that your other agents can have this sign-in too if they say so, and ask nothing.`);
    expect(store.all()).toEqual([{ agentId: "nouva", site: "x.com", account: "@nouride_ai", place: PROFILE, signedInAt: clock, circle: 0, givenBy: null }]);
    // Nobody else was given anything.
    expect(existsSync(join(folder("nestor"), "browser"))).toBe(false);
  });

  test("the day a sign-in is said by is the install's own, not UTC's", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    zone = "Etc/GMT+12";
    expect((await call("nestor", { action: "sign_ins", site: "x.com" })).said).toContain("signed in 2026-12-22");
  });

  test("case 2: one that lacks it finds who has it, puts one question, and goes on with its own copy", async () => {
    signedIn("nouva", "auth=1");
    const own = [`${PROFILE}/Default/Login Data`, `${PROFILE}/Default/History`, `${PROFILE}/Default/Cache/Cache_Data/data_0`];
    for (const file of own) put("nouva", file, "kept here");
    await keep("nouva");
    const found = await call("nestor", { action: "sign_ins", site: "x.com" });
    expect(found).toMatchObject({ asked: [], said: `- x.com as @nouride_ai: Nouva (nouva), signed in 2026-12-23${BY_ITSELF}` });

    const got = await call("nestor", { action: "copy", ...X });
    expect(got.asked).toEqual([`Nestor asks for a copy of Nouva's sign-in to x.com (@nouride_ai). With it Nestor ${MEANS}`]);
    expect(got).toMatchObject({ isError: false, said: `You have the sign-in to x.com (@nouride_ai) now, at ${PROFILE} in your private folder: open it as any login you keep, and go on with what you were doing.` });
    expect(read("nestor", COOKIES)).toBe("auth=1");
    expect(read("nouva", COOKIES)).toBe("auth=1");
    // What signs it in, and none of what that browser kept of the person: the rest is still where it was.
    expect(own.map((file) => [read("nestor", file), read("nouva", file)])).toEqual(own.map(() => [null, "kept here"]));
    expect((await call("nestor", { action: "sign_ins", site: "x.com" })).said).toBe(`- x.com as @nouride_ai: you, at ${PROFILE} in your private folder, signed in 2026-12-23; Nouva (nouva), signed in 2026-12-23`);
  });

  test("the question is asked at every level, by an admin alone, and never kept as an always", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    for (const level of ["careful", "balanced", "trusted"]) {
      const { asks } = await call("nestor", { action: "copy", ...X }, { answer: "denied", level, chat: level });
      expect(asks).toMatchObject([{ tool: "agent_copy", grantable: false, hardlineClass: "agent-copy" }]);
    }
    expect(askedAtEveryLevel("agent-copy")).toBe(true);
    expect(skipsApproval("trusted", "agent-copy")).toBe(false);
    expect(adminOnly({ hardlineClass: "agent-copy" })).toBe(true);
    expect(adminOnlyNotice({ hardlineClass: "agent-copy" })).toBe("Only an admin can answer this one: it changes what one agent holds of another's: its sign-in at a site, a file of its private folder, or a copy of all that Nouride keeps.");
  });

  test("case 3: given ahead to two with one question, which says whose own is replaced", async () => {
    signedIn("nouva", "auth=nouva");
    signedIn("nexa", "auth=nexa", "browser/profiles/mine");
    await keep("nouva");
    await keep("nexa", X.account, "browser/profiles/mine");
    const gave = await call("nouva", { action: "copy", ...X, to: ["Nestor", "nexa"] });
    expect(gave.asked).toEqual([`Nouva asks to give Nestor and Nexa a copy of its sign-in to x.com (@nouride_ai). With it Nestor and Nexa ${MEANS} The sign-in Nexa has there already is replaced.`]);
    expect(gave).toMatchObject({ isError: false, said: "Nestor and Nexa have a copy of your sign-in to x.com (@nouride_ai) now, in their own private folder." });
    // Each where it keeps that account: its scripts name the place.
    expect([read("nestor", COOKIES), read("nexa", "browser/profiles/mine/Default/Network/Cookies")]).toEqual(["auth=nouva", "auth=nouva"]);
    expect(existsSync(join(folder("nexa"), PROFILE))).toBe(false);
  });

  test("asked for itself and for another at once, the question says who else gets it", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    const got = await call("nestor", { action: "copy", ...X, to: ["nestor", "nexa"] });
    expect(got.asked).toEqual([`Nestor asks for a copy of Nouva's sign-in to x.com (@nouride_ai), for itself and Nexa. With it Nestor and Nexa ${MEANS}`]);
    expect([read("nestor", COOKIES), read("nexa", COOKIES)]).toEqual(["auth=1", "auth=1"]);
  });

  test("what stands at the place and nobody wrote down as a sign-in is never written over: the copy goes beside it, and the agent is told where", async () => {
    signedIn("nouva", "auth=1");
    signedIn("nash", "whose is this");
    await keep("nouva");
    const got = await call("nash", { action: "copy", ...X });
    expect(got.asked).toEqual([`Nash asks for a copy of Nouva's sign-in to x.com (@nouride_ai). With it Nash ${MEANS}`]);
    expect(got.said).toContain(`at ${PROFILE}-2 in your private folder`);
    expect([read("nash", COOKIES), read("nash", `${PROFILE}-2/Default/Network/Cookies`)]).toEqual(["whose is this", "auth=1"]);
    // From then on that is where it has it: a new one goes there.
    signedIn("nouva", "auth=2");
    await keep("nouva");
    expect([read("nash", COOKIES), read("nash", `${PROFILE}-2/Default/Network/Cookies`)]).toEqual(["whose is this", "auth=2"]);
  });

  test("case 4: a no copies nothing and is not asked again in that conversation, whichever agent it would come from; the one that has it may still give it", async () => {
    signedIn("nouva", "auth=1");
    signedIn("nexa", "auth=2");
    await keep("nouva");
    await keep("nexa");
    const no = await call("nestor", { action: "copy", ...X, from: "nouva" }, { answer: "denied" });
    expect(no.asked).toHaveLength(1);
    expect(no.isError).toBe(true);
    for (const more of [{}, { from: "nouva" }, { from: "nexa" }, { to: ["nestor", "nash"] }]) {
      const again = await call("nestor", { action: "copy", ...X, ...more });
      expect({ more, asked: again.asked, said: again.said }).toEqual({
        more,
        asked: [],
        said: "Refused: A person said no to this copy earlier in this conversation. Do not ask for it again here: say plainly what you cannot do without it. Where they want it after all, they tell the agent that has it to give it to you.",
      });
    }
    expect(existsSync(join(folder("nestor"), "browser"))).toBe(false);
    expect(has()).toEqual(["nexa @nouride_ai", "nouva @nouride_ai"]);
    // Elsewhere it may be asked, and here what the person says to the one that has it.
    expect((await call("nestor", { action: "copy", ...X }, { answer: "denied", chat: "777" })).asked).toHaveLength(1);
    expect((await call("nouva", { action: "copy", ...X, to: ["nestor"] })).said).toStartWith("Nestor has a copy of your sign-in");
  });

  test("case 5: signed in again at any agent that has it, every agent allowed gets the new one with no question", async () => {
    signedIn("nouva", "auth=1");
    signedIn("nash", "its own, for itself");
    await keep("nouva");
    await keep("nash");
    await call("nouva", { action: "copy", ...X, to: ["nestor", "nexa"] });
    // The site ended it; Nestor meets that first, and the person signs in there.
    signedIn("nestor", "auth=2");
    const kept = await keep("nestor");
    expect(kept).toMatchObject({ asked: [], isError: false });
    expect(kept.said).toBe(`Written down: ${PROFILE} is your sign-in to x.com as @nouride_ai.\nNexa and Nouva have the new one too: tell the person that nobody signs in there again for them.`);
    expect(["nouva", "nestor", "nexa"].map((id) => read(id, COOKIES))).toEqual(["auth=2", "auth=2", "auth=2"]);
    // One nobody allowed a copy to or from keeps its own.
    expect(read("nash", COOKIES)).toBe("its own, for itself");
    // And one that has it already, whose copy alone the site ended, is brought up to date with nobody asked.
    signedIn("nexa", "ended");
    expect(await call("nexa", { action: "copy", ...X })).toMatchObject({ asked: [], isError: false });
    expect(read("nexa", COOKIES)).toBe("auth=2");
  });

  test("case 6: another account is a new question, and so is another agent", async () => {
    signedIn("nouva", "auth=1");
    signedIn("nouva", "auth=other", "browser/profiles/x-other");
    await keep("nouva");
    await keep("nouva", "@other", "browser/profiles/x-other");
    await call("nestor", { action: "copy", ...X });
    const other = await call("nestor", { action: "copy", site: "x.com", account: "@other" });
    expect(other.asked).toEqual([`Nestor asks for a copy of Nouva's sign-in to x.com (@other). With it Nestor ${MEANS}`]);
    expect((await call("nash", { action: "copy", ...X })).asked).toHaveLength(1);
    // A renewal of one account reaches nobody by the other.
    signedIn("nouva", "auth=3", "browser/profiles/x-other");
    await keep("nouva", "@other", "browser/profiles/x-other");
    expect(read("nestor", COOKIES)).toBe("auth=1");
    expect(read("nestor", "browser/profiles/x-other/Default/Network/Cookies")).toBe("auth=3");
  });

  test("case 7: taken from one agent, its copy is gone and the others go on; a new sign-in does not reach it, and it asks again", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    await call("nouva", { action: "copy", ...X, to: ["nestor", "nexa"] });
    put("nestor", "browser/profiles/other/Default/Network/Cookies", "another");
    expect(await copies.remove({ agentId: "nestor", ...X, actor: "gading" })).toEqual({ ok: true });
    expect(readdirSync(join(folder("nestor"), "browser/profiles"))).toEqual(["other"]);
    expect([read("nouva", COOKIES), read("nexa", COOKIES)]).toEqual(["auth=1", "auth=1"]);
    expect(has()).toEqual(["nexa @nouride_ai", "nouva @nouride_ai"]);
    expect(audit.at(-1)).toEqual({ action: "sign_in_removed", agentId: "nestor", actor: "gading", details: { ...X } });
    signedIn("nouva", "auth=2");
    await keep("nouva");
    expect([read("nestor", COOKIES), read("nexa", COOKIES)]).toEqual([null, "auth=2"]);
    expect((await call("nestor", { action: "copy", ...X })).asked).toHaveLength(1);
  });

  test("…every other sign-in it kept in that same browser goes with it, and is not listed any more", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    await call("nouva", { action: "keep_sign_in", site: "google.com", account: "team@example.com", path: PROFILE });
    await call("nouva", { action: "keep_sign_in", site: "shop.example", account: "anna", path: "browser/profiles/none" });
    await copies.remove({ agentId: "nouva", ...X, actor: "gading" });
    expect(store.all()).toEqual([]);
    expect(await copies.remove({ agentId: "nouva", ...X, actor: "gading" })).toEqual({ ok: false, why: "none", error: "Nouva has no sign-in to x.com (@nouride_ai)." });
  });

  test("one account goes by one name, the one it was first written down by: a yes and a renewal reach it however an agent writes it", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    const got = await call("nestor", { action: "copy", site: "X.com", account: "Nouride_AI" });
    expect(got.asked[0]).toStartWith("Nestor asks for a copy of Nouva's sign-in to x.com (@nouride_ai).");
    signedIn("nestor", "auth=2");
    expect((await keep("nestor", "nouride_ai")).said).toBe(`Written down: ${PROFILE} is your sign-in to x.com as @nouride_ai.\nNouva has the new one too: tell the person that nobody signs in there again for it.`);
    expect(has()).toEqual(["nestor @nouride_ai", "nouva @nouride_ai"]);
    expect(read("nouva", COOKIES)).toBe("auth=2");
  });

  test("another account in the browser of the first is not written down over it: the first's name is asked for, or a browser of its own", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    await call("nestor", { action: "copy", ...X });
    const other = await keep("nouva", "@second");
    expect(other).toMatchObject({ isError: true, asked: [] });
    expect(other.said).toStartWith(`${PROFILE} is written down as your sign-in to x.com as @nouride_ai. Where it is that account, write it down by that name: the agents allowed it get the new one.`);
    expect(has()).toEqual(["nestor @nouride_ai", "nouva @nouride_ai"]);
    // Another site in the same browser is its own.
    expect(await call("nouva", { action: "keep_sign_in", site: "google.com", account: "team@example.com", path: PROFILE })).toMatchObject({ isError: false });
    // The way it was told: a folder of its own. The first is not in its old place any more, so it is not said to be there.
    renameSync(join(folder("nouva"), PROFILE), join(folder("nouva"), "browser/profiles/x-second"));
    expect(await keep("nouva", "@second", "browser/profiles/x-second")).toMatchObject({ isError: false });
    expect((await call("nash", { action: "sign_ins", site: "x.com" })).said).toBe(`- x.com as @nouride_ai: Nestor (nestor), signed in 2026-12-23\n- x.com as @second: Nouva (nouva), signed in 2026-12-23${BY_ITSELF}`);
  });

  test("a copy its agent deleted, told to forget the account, is listed no more and not given again by a renewal; one still waited for is", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    await call("nouva", { action: "copy", ...X, to: ["nestor", "nexa"] });
    rmSync(join(folder("nestor"), PROFILE), { recursive: true });
    expect((await copies.standing()).map((row) => row.agentId)).toEqual(["nexa", "nouva"]);
    signedIn("nouva", "auth=2");
    expect((await keep("nouva")).said).toEndWith("\nNexa has the new one too: tell the person that nobody signs in there again for it.");
    expect([read("nestor", COOKIES), read("nexa", COOKIES)]).toEqual([null, "auth=2"]);
    expect(has()).toEqual(["nexa @nouride_ai", "nouva @nouride_ai"]);
    // Allowed and never there yet is another matter: it is on its way.
    open = [{ pid: 4242, value: join(folder("nouva"), PROFILE) }];
    await call("nestor", { action: "copy", ...X });
    expect((await copies.standing()).map((row) => row.agentId)).toEqual(["nestor", "nexa", "nouva"]);
    open = [];
    signedIn("nouva", "auth=3");
    await keep("nouva");
    expect(read("nestor", COOKIES)).toBe("auth=3");
  });
});

describe("a sign-in is a browser somebody signed in on, or a login saved from one", () => {
  const kept = async (path: string) => await call("nouva", { action: "keep_sign_in", ...X, path });

  test("nothing else is written down as one, so a question that names a site never carries another file", async () => {
    for (const path of ["bunfig.toml", "package.json", "CLAUDE.local.md", "notes/x.json", "browser/scripts/x.mjs", ".config/gh/hosts.yml", "browser/state/.x.json", "browser/state/CLAUDE.md", 'browser/state/a" b']) {
      put("nouva", path, "{}");
      expect({ path, said: (await kept(path)).said }).toEqual({ path, said: expect.stringContaining("A sign-in others may have is a browser's whole profile, `browser/profiles/<name>`, or a saved login, `browser/state/<name>`, under a plain name: ") });
    }
    // All of them at once is not one either.
    for (const path of ["browser", "browser/profiles", "browser/state"]) expect((await kept(path)).isError).toBe(true);
    // Nor a folder with whatever else in it, or a browser nobody was signed in on.
    put("nouva", "browser/profiles/tools/Extensions/a/background.js", "x");
    put("nouva", "browser/profiles/tools/Default/Preferences", "{}");
    put("nouva", "browser/state/repo/.git/config", "x");
    // Nor a file where a profile is, or a folder where a saved login is.
    put("nouva", "browser/profiles/one", "{}");
    put("nouva", "browser/state/two/Default/Cookies", "x");
    for (const path of ["browser/profiles/tools", "browser/state/repo", "browser/state/none.json", "browser/profiles/one", "browser/state/two"]) expect((await kept(path)).said).toStartWith(`There is no sign-in at ${path} in your private folder: a file there is a saved login,`);
    expect(store.all()).toEqual([]);
  });

  test("a file of its own choice inside a profile is none: a browser's settings would go to every agent allowed the sign-in, with nobody asked", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    await call("nestor", { action: "copy", ...X });
    const inside = ["Default/Preferences", "Default/Secure Preferences", "Local State", "Default/Extensions/abc/1.0/background.js", "Default/Network/Cookies"].map((file) => `${PROFILE}/${file}`);
    for (const path of inside) {
      put("nestor", path, "its own");
      put("nouva", path, "a proxy");
      expect({ path, said: (await kept(path)).said }).toEqual({ path, said: expect.stringContaining("A sign-in others may have is a browser's whole profile") });
      expect({ path, words: read("nestor", path) }).toEqual({ path, words: "its own" });
    }
    // One that is written down all the same, by an older build say, is copied to nobody: neither as a new one nor asked for.
    for (const place of [inside[0]!, "browser/profiles/x/y", "browser/state/a/b.json", "browser/state/a", "notes/x.json"]) {
      put("nouva", place, "a proxy");
      put("nestor", place, "its own");
      store.save({ agentId: "nouva", ...X, place, signedInAt: clock + 60_000, circle: 1, givenBy: null });
      await call("nestor", { action: "sign_ins", site: X.site });
      expect({ place, asked: (await call("nash", { action: "copy", ...X, from: "nouva" }, { answer: "denied", chat: place })).asked.length, words: read("nestor", place) }).toEqual({ place, asked: 1, words: "its own" });
      store.forget({ agentId: "nouva", ...X, place });
      for (const agent of ["nouva", "nestor"]) for (const top of ["browser/state", "browser/profiles/x"]) rmSync(join(folder(agent), top), { recursive: true, force: true });
    }
    expect(readdirSync(join(folder("nestor"), "browser/profiles"))).toEqual(["x-nouride"]);
  });

  test("a login saved from one goes as the file it is", async () => {
    put("nouva", "browser/state/x.json", '{"cookies":[]}');
    await kept("browser/state/x.json");
    const got = await call("nestor", { action: "copy", ...X });
    expect(got.asked).toEqual([`Nestor asks for a copy of Nouva's sign-in to x.com (@nouride_ai). With it Nestor ${MEANS}`]);
    expect(read("nestor", "browser/state/x.json")).toBe('{"cookies":[]}');
  });

  test("a browser's settings stay: they can send its pages through a proxy, or name an extension", async () => {
    signedIn("nouva", "auth=1");
    const settings = ["Local State", "Default/Preferences", "Default/Secure Preferences", "Default/Extensions/a/1/b.js", "NativeMessagingHosts/a.json", "Default/Service Worker/ScriptCache/1"];
    for (const file of settings) put("nouva", `${PROFILE}/${file}`, "the giver's");
    await keep("nouva");
    await call("nestor", { action: "copy", ...X });
    expect(settings.map((file) => read("nestor", `${PROFILE}/${file}`))).toEqual(settings.map(() => null));
    expect(read("nestor", COOKIES)).toBe("auth=1");
    // Its own, and what it saved, are still its own after a new sign-in that came from another; what a site kept is not.
    for (const file of ["Default/Preferences", "Default/Login Data"]) put("nestor", `${PROFILE}/${file}`, "its own");
    put("nestor", `${PROFILE}/Default/Session Storage/1.log`, "of the old one");
    signedIn("nouva", "auth=2");
    put("nouva", `${PROFILE}/Default/Local Storage/leveldb/1.log`, "new");
    await keep("nouva");
    expect(["Default/Preferences", "Default/Login Data", "Default/Session Storage/1.log", "Default/Local Storage/leveldb/1.log", "Default/Network/Cookies"].map((file) => read("nestor", `${PROFILE}/${file}`))).toEqual(["its own", "its own", null, "new", "auth=2"]);
    expect(readdirSync(join(folder("nestor"), "browser/profiles"))).toEqual(["x-nouride"]);
  });
});

describe("a yes is for the agents it named, and for what that browser was signed in to", () => {
  const MAIL = { site: "mail.example", account: "team@mail.example" };

  test("two pairs allowed apart stay apart: neither gets the other's, by a new sign-in or by asking for it unasked", async () => {
    for (const id of ["nouva", "nexa"]) {
      signedIn(id, `auth of ${id}`);
      await keep(id);
    }
    await call("nouva", { action: "copy", ...X, to: ["nestor"] });
    await call("nexa", { action: "copy", ...X, to: ["nash"] });
    signedIn("nexa", "new at nexa");
    expect((await keep("nexa")).said).toContain("Nash has the new one too");
    expect(["nouva", "nestor", "nexa", "nash"].map((id) => read(id, COOKIES))).toEqual(["auth of nouva", "auth of nouva", "new at nexa", "new at nexa"]);
    // Asked for by name it is a question, which says that its own is replaced; with none named it is brought up to date from its own circle.
    expect((await call("nestor", { action: "copy", ...X, from: "nexa" }, { answer: "denied" })).asked).toEqual([`Nestor asks for a copy of Nexa's sign-in to x.com (@nouride_ai). With it Nestor ${MEANS} The sign-in Nestor has there already is replaced.`]);
    signedIn("nestor", "ended");
    expect(await call("nestor", { action: "copy", ...X }, { chat: "777" })).toMatchObject({ asked: [], isError: false });
    expect(read("nestor", COOKIES)).toBe("auth of nouva");
    // A yes takes it from the one circle into the other.
    await call("nestor", { action: "copy", ...X, from: "nexa" }, { chat: "777" });
    signedIn("nouva", "auth=9");
    expect((await keep("nouva")).said).not.toContain("Nestor");
    expect(read("nestor", COOKIES)).toBe("new at nexa");
  });

  test("a browser signed in to more is asked for by all of it, and the agent that gets it is listed with all of it", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    await call("nouva", { action: "keep_sign_in", ...MAIL, path: PROFILE });
    const got = await call("nestor", { action: "copy", ...X });
    expect(got.asked).toEqual([`Nestor asks for a copy of Nouva's sign-in to x.com (@nouride_ai). With it Nestor can do all that account can there, and wherever else that browser is signed in, mail.example (team@mail.example) among them. After a new sign-in there at any agent that has it, the others get that one too, without asking.`]);
    expect(store.all().filter((row) => row.agentId === "nestor").map(({ site, place, givenBy }) => ({ site, place, givenBy }))).toEqual([{ site: "mail.example", place: PROFILE, givenBy: "nouva" }, { site: "x.com", place: PROFILE, givenBy: "nouva" }]);
    // Allowed for both, a new sign-in to either is there with nobody asked.
    signedIn("nouva", "auth=2");
    expect((await call("nouva", { action: "keep_sign_in", ...MAIL, path: PROFILE })).said).toContain("Nestor has the new one too");
    expect(read("nestor", COOKIES)).toBe("auth=2");
  });

  test("one signed in to more since is not sent on by itself: the agent that has it is told what to ask, and the question names it", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    await call("nestor", { action: "copy", ...X });
    await call("nouva", { action: "keep_sign_in", ...MAIL, path: PROFILE });
    signedIn("nouva", "auth=2, and the mail");
    const why = "that browser is signed in to mail.example (team@mail.example) too, and nobody has allowed that yet: ask with `copy`.";
    expect((await keep("nouva")).said).toContain(`Nestor did not get it: ${why}`);
    expect(read("nestor", COOKIES)).toBe("auth=1");
    expect((await call("nestor", { action: "sign_ins", site: "x.com" })).said).toContain(`A newer sign-in was not put at ${PROFILE}: ${why}`);
    const asked = await call("nouva", { action: "copy", ...X, to: ["nestor"] });
    expect(asked.asked[0]).toContain("mail.example (team@mail.example) among them");
    expect(asked.asked[0]).not.toContain("replaced");
    expect(read("nestor", COOKIES)).toBe("auth=2, and the mail");
  });

  test("nor over one the other agent signed in to itself, which would be gone: asked for, it says so", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    await call("nestor", { action: "copy", ...X });
    signedIn("nestor", "auth=1, and its own mail");
    await call("nestor", { action: "keep_sign_in", ...MAIL, path: PROFILE });
    signedIn("nouva", "auth=2");
    expect((await keep("nouva")).said).toContain("Nestor did not get it: the browser it goes into is signed in to mail.example (team@mail.example) too, and that would be gone: ask with `copy`.");
    expect(read("nestor", COOKIES)).toBe("auth=1, and its own mail");
    const asked = await call("nestor", { action: "copy", ...X });
    expect(asked.asked[0]).toEndWith("Nestor is signed in to mail.example (team@mail.example) in the browser it replaces: that goes too.");
    expect(read("nestor", COOKIES)).toBe("auth=2");
    expect(has()).toEqual(["nestor @nouride_ai", "nouva @nouride_ai"]);
  });

  test("one of them that the other agent has in a browser of its own stays as it is, beside the copy; taken away, both go", async () => {
    const own = "browser/profiles/mail";
    signedIn("nestor", "its own mail", own);
    await call("nestor", { action: "keep_sign_in", ...MAIL, path: own });
    signedIn("nouva", "auth=1, and the mail");
    await keep("nouva");
    await call("nouva", { action: "keep_sign_in", ...MAIL, path: PROFILE });
    const got = await call("nestor", { action: "copy", ...X });
    expect(got.asked[0]).toContain("mail.example (team@mail.example) among them");
    expect(got.isError).toBe(false);
    const both = () => [read("nestor", COOKIES), read("nestor", `${own}/Default/Network/Cookies`)];
    expect(both()).toEqual(["auth=1, and the mail", "its own mail"]);
    expect(store.all().filter((row) => row.agentId === "nestor").map(({ site, place, circle }) => ({ site, place, joined: circle > 0 }))).toEqual([
      { site: "mail.example", place: own, joined: false },
      { site: "mail.example", place: PROFILE, joined: true },
      { site: "x.com", place: PROFILE, joined: true },
    ]);
    // Signed in again at either site, the new one is in the copy with nobody asked: a person has allowed both.
    signedIn("nouva", "auth=2, and the mail");
    expect((await call("nouva", { action: "keep_sign_in", ...MAIL, path: PROFILE })).said).toContain("Nestor has the new one too");
    expect(both()).toEqual(["auth=2, and the mail", "its own mail"]);
    // It is told both of its own; another agent is told once that it has one.
    expect((await call("nestor", { action: "sign_ins", site: MAIL.site })).said).toBe(`- mail.example as team@mail.example: you, at ${own} in your private folder, signed in 2026-12-23; you, at ${PROFILE} in your private folder, signed in 2026-12-23; Nouva (nouva), signed in 2026-12-23`);
    expect((await call("nash", { action: "sign_ins", site: MAIL.site })).said).toBe(`- mail.example as team@mail.example: Nestor (nestor), signed in 2026-12-23; Nouva (nouva), signed in 2026-12-23${BY_ITSELF}`);
    expect(await copies.remove({ agentId: "nestor", ...MAIL, actor: "gading" })).toEqual({ ok: true });
    expect(readdirSync(join(folder("nestor"), "browser/profiles"))).toEqual([]);
    expect(has()).toEqual(["nouva team@mail.example", "nouva @nouride_ai"]);
  });

  test("made again as a saved login where the others have a browser, it lands beside that, with nobody asked; and the other way round", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    await call("nouva", { action: "copy", ...X, to: ["nestor"] });
    const saved = "browser/state/x.json";
    put("nouva", saved, "login=2");
    expect((await keep("nouva", X.account, saved)).said).toContain("Nestor has the new one too");
    expect([read("nestor", COOKIES), read("nestor", saved)]).toEqual(["auth=1", "login=2"]);
    expect((await call("nestor", { action: "sign_ins", site: "x.com" })).said).toContain(`you, at ${PROFILE} in your private folder, signed in 2026-12-23; you, at ${saved} in your private folder, signed in 2026-12-23`);
    // It has the new one: neither looked at again nor asked for is it copied once more, and nobody is asked.
    const copied = () => audit.filter((one) => one.action === "sign_in_copied").length;
    const before = copied();
    await call("nestor", { action: "sign_ins", site: "x.com" });
    expect(copied()).toBe(before);
    signedIn("nouva", "auth=3");
    expect((await keep("nouva")).said).toBe(`Written down: ${PROFILE} is your sign-in to x.com as @nouride_ai.\nNestor has the new one too: tell the person that nobody signs in there again for it.`);
    expect([read("nestor", COOKIES), read("nestor", saved)]).toEqual(["auth=3", "login=2"]);
  });

  test("one of the other kind never goes over a browser or a login of the agent's own that nobody wrote down, by a new sign-in either", async () => {
    // What Nestor was given is a saved login; the browser of the same name is its own.
    const [saved, main] = ["browser/state/main.json", "browser/profiles/main"];
    put("nouva", saved, "login=1");
    await keep("nouva", X.account, saved);
    await call("nestor", { action: "copy", ...X });
    signedIn("nestor", "its own", main);
    signedIn("nouva", "auth=2", main);
    expect(await keep("nouva", X.account, main)).toMatchObject({ asked: [], said: expect.stringContaining("Nestor has the new one too") });
    const its = () => [read("nestor", `${main}/Default/Network/Cookies`), read("nestor", `${main}-2/Default/Network/Cookies`), read("nestor", saved)];
    expect(its()).toEqual(["its own", "auth=2", "login=1"]);
    expect((await call("nestor", { action: "sign_ins", site: X.site })).said).toContain(`you, at ${main}-2 in your private folder`);
    // The other way round: a login saved over one of the same name.
    signedIn("nash", "auth", main);
    await call("nouva", { action: "copy", ...X, to: ["nash"] });
    put("nash", saved, "its own");
    put("nouva", saved, "login=3");
    await keep("nouva", X.account, saved);
    expect([read("nash", saved), read("nash", "browser/state/main-2.json"), read("nestor", saved)]).toEqual(["its own", "login=3", "login=3"]);
  });

  test("one of the other kind than its own is asked for beside it, and its own stays", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    put("nestor", "browser/state/x.json", "its own");
    await keep("nestor", X.account, "browser/state/x.json");
    const got = await call("nestor", { action: "copy", ...X, from: "nouva" });
    expect(got.asked).toEqual([`Nestor asks for a copy of Nouva's sign-in to x.com (@nouride_ai). With it Nestor ${MEANS}`]);
    expect([read("nestor", COOKIES), read("nestor", "browser/state/x.json")]).toEqual(["auth=1", "its own"]);
    // Nor is a browser put where a saved login of its own was, which it has deleted.
    put("nash", "browser/state/x.json", "its own");
    await keep("nash", X.account, "browser/state/x.json");
    rmSync(join(folder("nash"), "browser/state/x.json"));
    await call("nash", { action: "copy", ...X, from: "nouva" });
    expect([read("nash", COOKIES), existsSync(join(folder("nash"), "browser/state/x.json"))]).toEqual(["auth=1", false]);
  });

  test("a browser signed in to another site only is not touched by it: the copy goes beside", async () => {
    signedIn("nestor", "its own mail");
    await call("nestor", { action: "keep_sign_in", ...MAIL, path: PROFILE });
    signedIn("nouva", "auth=1");
    await keep("nouva");
    const got = await call("nestor", { action: "copy", ...X });
    expect(got.asked).toEqual([`Nestor asks for a copy of Nouva's sign-in to x.com (@nouride_ai). With it Nestor ${MEANS}`]);
    expect([read("nestor", COOKIES), read("nestor", `${PROFILE}-2/Default/Network/Cookies`)]).toEqual(["its own mail", "auth=1"]);
    expect(has()).toEqual(["nestor team@mail.example", "nestor @nouride_ai", "nouva @nouride_ai"]);
  });

  test("one made again since is never written over by an older one that comes along with another site's", async () => {
    signedIn("nouva", "x=1, mail=1");
    await keep("nouva");
    await call("nouva", { action: "keep_sign_in", ...MAIL, path: PROFILE });
    await call("nouva", { action: "copy", ...X, to: ["nestor"] });
    // Switched off while x.com is signed in again; back, the person signs in to the mail alone there.
    off.add("nestor");
    signedIn("nouva", "x=2, mail=1");
    await keep("nouva");
    off.clear();
    signedIn("nestor", "x=1, mail=2");
    expect((await call("nestor", { action: "keep_sign_in", ...MAIL, path: PROFILE })).said).toContain("Nouva did not get it: the browser it goes into is signed in to x.com (@nouride_ai) too, and that would be gone: ask with `copy`.");
    expect(read("nouva", COOKIES)).toBe("x=2, mail=1");
    // Signed in to both at either, the other has both.
    signedIn("nestor", "x=3, mail=2");
    expect((await keep("nestor")).said).toContain("Nouva has the new one too");
    expect(read("nouva", COOKIES)).toBe("x=3, mail=2");
  });

  test("made again in another place it is the one that was allowed: the others get it, and what is in the first stays its agent's", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    await call("nouva", { action: "copy", ...X, to: ["nestor"] });
    put("nouva", "browser/state/x.json", "{}");
    await keep("nouva", X.account, "browser/state/x.json");
    signedIn("nouva", "auth=2", "browser/profiles/x-new");
    expect((await keep("nouva", X.account, "browser/profiles/x-new")).said).toContain("Nestor has the new one too");
    expect([read("nestor", COOKIES), read("nouva", COOKIES)]).toEqual(["auth=2", "auth=1"]);
  });
});

describe("an agent that is open to everyone, or switched off, since it was allowed one", () => {
  beforeEach(async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    await call("nouva", { action: "copy", ...X, to: ["nestor", "nexa"] });
  });

  test("opened to everyone it gets no new one, and gives none; private again it is a new question", async () => {
    opened.add("nestor");
    signedIn("nouva", "auth=2");
    expect((await keep("nouva")).said).toBe(`Written down: ${PROFILE} is your sign-in to x.com as @nouride_ai.\nNexa has the new one too: tell the person that nobody signs in there again for it.\nNestor did not get it: it is open to everyone.`);
    expect([read("nestor", COOKIES), read("nexa", COOKIES)]).toEqual(["auth=1", "auth=2"]);
    // It is still listed with what it has, to be taken back, and is nobody's to ask of.
    expect((await copies.standing()).map((row) => row.agentId)).toEqual(["nestor", "nexa", "nouva"]);
    rmSync(join(folder("nouva"), PROFILE), { recursive: true });
    rmSync(join(folder("nexa"), PROFILE), { recursive: true });
    expect((await call("nash", { action: "copy", ...X })).said).toStartWith("Refused: No other agent has a sign-in to x.com");
    opened.clear();
    signedIn("nouva", "auth=3");
    await keep("nouva");
    expect(read("nestor", COOKIES)).toBe("auth=1");
    expect((await call("nestor", { action: "copy", ...X })).asked).toHaveLength(1);
  });

  test("a copy that waited for a browser is not made for one opened meanwhile, nor from one", async () => {
    open = [{ pid: 4242, value: join(folder("nouva"), PROFILE) }];
    await call("nash", { action: "copy", ...X, from: "nouva" });
    opened.add("nash");
    open = [];
    await copies.lookAgain();
    expect(existsSync(join(folder("nash"), PROFILE))).toBe(false);
    expect(has()).toEqual(["nestor @nouride_ai", "nexa @nouride_ai", "nouva @nouride_ai"]);
    // The newest is one strangers steer now: what they left in that browser reaches nobody.
    signedIn("nexa", "auth=2");
    open = [{ pid: 4243, value: join(folder("nestor"), PROFILE) }, { pid: 4244, value: join(folder("nouva"), PROFILE) }];
    await keep("nexa");
    opened = new Set(["nexa"]);
    open = [];
    await copies.lookAgain();
    expect([read("nestor", COOKIES), read("nouva", COOKIES)]).toEqual(["auth=1", "auth=1"]);
  });

  test("switched off it gets the new one once it is back, and looks", async () => {
    off.add("nestor");
    signedIn("nouva", "auth=2");
    expect((await keep("nouva")).said).toContain("Nestor did not get it: it is switched off.");
    expect(read("nestor", COOKIES)).toBe("auth=1");
    off.clear();
    expect((await call("nestor", { action: "sign_ins", site: "x.com" })).said).toContain("A newer sign-in was just put at");
    expect(read("nestor", COOKIES)).toBe("auth=2");
  });
});

describe("a copy that could not be made", () => {
  test("leaves the agent the sign-in of its own it had, and one that had none with none", async () => {
    signedIn("nouva", "auth=1");
    signedIn("nestor", "its own");
    await keep("nouva");
    await keep("nestor");
    const before = store.all().filter((row) => row.agentId === "nestor");
    const plan = await copies.plan({ by: "nouva", thing: X, to: ["nestor", "nexa"] });
    if ("refused" in plan) throw new Error(plan.refused);
    // Gone between the yes and the copy.
    rmSync(join(folder("nouva"), PROFILE), { recursive: true });
    const failed = { place: PROFILE, state: "failed", why: "there is nothing there any more" } as const;
    expect(await copies.give(plan, "nouva", "apr_1")).toEqual([{ agentId: "nestor", ...failed }, { agentId: "nexa", ...failed }]);
    expect(store.all().filter((row) => row.agentId !== "nouva")).toEqual(before);
    expect([read("nestor", COOKIES), read("nexa", COOKIES)]).toEqual(["its own", null]);
  });

  test("the giver's taken away before it began: nothing is allowed, and nobody is told that it was given", async () => {
    signedIn("nouva", "auth=1");
    signedIn("nestor", "its own");
    await keep("nouva");
    await keep("nestor");
    const before = store.all().filter((row) => row.agentId === "nestor");
    const plan = await copies.plan({ by: "nouva", thing: X, to: ["nestor"] });
    if ("refused" in plan) throw new Error(plan.refused);
    const [, given] = await Promise.all([copies.remove({ agentId: "nouva", ...X, actor: "gading" }), copies.give(plan, "nouva", "apr_1")]);
    expect(given).toEqual([{ agentId: "nestor", place: PROFILE, state: "failed", why: "it was taken away meanwhile" }]);
    expect(store.all()).toEqual(before);
    expect(read("nestor", COOKIES)).toBe("its own");
  });

  test("the receiver's own taken away while it waits stays away, and what it signed in to itself stays written down", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    const waiting = new AgentCopies({ registry, signIns: store, workspaceDir: workspace, audit: { record: () => {} }, browsers: () => open, closesWithinMs: 10_000 });
    const given = async (meanwhile: () => Promise<unknown>) => {
      open = [{ pid: 4242, value: join(folder("nouva"), PROFILE) }];
      const plan = await waiting.plan({ by: "nouva", thing: X, to: ["nestor"] });
      if ("refused" in plan) throw new Error(plan.refused);
      const giving = waiting.give(plan, "nouva", "apr_1");
      await eventually(() => has().includes("nestor @nouride_ai (waits)"));
      await meanwhile();
      open = [];
      return await giving;
    };
    signedIn("nestor", "its own");
    await keep("nestor");
    expect(await given(() => waiting.remove({ agentId: "nestor", ...X, actor: "gading" }))).toEqual([{ agentId: "nestor", place: PROFILE, state: "failed", why: "it was taken away meanwhile" }]);
    expect(has()).toEqual(["nouva @nouride_ai"]);
    // It signed in there itself, and the giver's was gone by the time its browser closed.
    signedIn("nestor", "its own");
    await keep("nestor");
    const its = () => store.all().find((row) => row.agentId === "nestor")!;
    const before = its();
    await given(async () => {
      signedIn("nestor", "made meanwhile");
      await waiting.keep("nestor", X, PROFILE);
      rmSync(join(folder("nouva"), PROFILE), { recursive: true });
    });
    expect({ ...its(), signedInAt: its().signedInAt > before.signedInAt }).toEqual({ ...before, circle: 1, signedInAt: true });
    expect(read("nestor", COOKIES)).toBe("made meanwhile");
    // And another site in that same browser: from when it was signed in to again, not from before.
    store.forget(its());
    signedIn("nouva", "auth=2");
    await keep("nouva");
    const mail = { site: "mail.example", account: "team@mail.example" };
    await copies.keep("nestor", mail, PROFILE);
    const first = its();
    await given(async () => {
      await waiting.keep("nestor", mail, PROFILE);
      rmSync(join(folder("nouva"), PROFILE), { recursive: true });
    });
    expect(store.all().filter((row) => row.agentId === "nestor")).toEqual([{ ...first, signedInAt: expect.any(Number) }]);
    expect(its().signedInAt).toBeGreaterThan(first.signedInAt);
  });
});

describe("a yes makes exactly what its question named", () => {
  const ask = { action: "copy", ...X };
  test("one to another question, of another agent, or not a yes, copies nothing; nor does what was asked and has changed since", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    const tool = createAgentCopyTool({ copies, denied: () => [], approval: (id) => answers.get(id) ?? null, timezone: () => "UTC" });
    const ctx = { agentId: "nestor", sessionId: "s", gatewayId: "g", chatId: "c" } as never as Record<string, unknown>;
    await tool.beforeGate!(ask, ctx as never);
    const question = tool.gate!(ask, ctx as never) as { reason: string };
    const row = { agentId: "nestor", status: "approved", hardlineClass: "agent-copy", reason: question.reason } as const;
    const tries: [string, Pick<ApprovalRequest, "agentId" | "status" | "hardlineClass" | "reason">][] = [
      ["other words", { ...row, reason: question.reason.replace("x.com", "y.com") }],
      ["other class", { ...row, hardlineClass: "folder" }],
      ["other agent", { ...row, agentId: "nash" }],
      ["a no", { ...row, status: "denied" }],
    ];
    for (const [id, answer] of tries) {
      answers.set(id, answer);
      expect({ id, ...(await tool.execute(ask, { ...ctx, approved: { id } } as never)) }).toEqual({ id, isError: true, content: "Nothing was copied: no admin's yes to this very question was found. Ask again." });
    }
    expect(await tool.execute(ask, ctx as never)).toMatchObject({ isError: true });
    // Allowed when it had none of its own, and it has by the time it runs.
    answers.set("yes", row);
    signedIn("nestor", "made meanwhile");
    await keep("nestor");
    expect(await tool.execute(ask, { ...ctx, approved: { id: "yes" } } as never)).toMatchObject({ isError: true });
    expect(read("nestor", COOKIES)).toBe("made meanwhile");
    await copies.remove({ agentId: "nestor", ...X, actor: "gading" });
    expect(await tool.execute(ask, { ...ctx, approved: { id: "yes" } } as never)).toMatchObject({ isError: false });
  });

  test("a site signed in to and written down between the question and the copy, at either agent, was in no question: nothing is allowed, and it is asked again", async () => {
    const google = { site: "google.com", account: "anna@shop.example" };
    signedIn("nouva", "auth=1");
    signedIn("nestor", "its own");
    await keep("nouva");
    await keep("nestor");
    const its = store.all().filter((row) => row.agentId === "nestor");
    const asked = async () => {
      const plan = await copies.plan({ by: "nouva", thing: X, to: ["nestor"] });
      if ("refused" in plan) throw new Error(plan.refused);
      return plan;
    };
    for (const by of ["nouva", "nestor"]) {
      const plan = await asked();
      await call(by, { action: "keep_sign_in", ...google, path: PROFILE });
      expect({ by, given: await copies.give(plan, "nouva", "apr_1") }).toEqual({ by, given: [{ agentId: "nestor", place: PROFILE, state: "failed", why: "that browser is signed in to google.com (anna@shop.example) too since this was asked: ask again" }] });
      expect(store.all().filter((row) => row.agentId === "nestor" && row.site === X.site)).toEqual(its);
      expect(read("nestor", COOKIES)).toBe("its own");
      store.forget({ agentId: by, ...google, place: PROFILE });
    }
    expect(await copies.give(await asked(), "nouva", "apr_2")).toMatchObject([{ agentId: "nestor", state: "given" }]);
  });

  test("the gate asks only of what was looked up before it, for that very call", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    const tool = createAgentCopyTool({ copies, denied: () => [], approval: () => null, timezone: () => "UTC" });
    const ctx = { agentId: "nestor", sessionId: "s", gatewayId: "g", chatId: "c" } as never;
    expect(tool.gate!(ask, ctx)).toEqual({ action: "refuse", reason: "That copy was not looked up yet: make the same call again." });
    await tool.beforeGate!({ ...ask, account: "@other" }, ctx);
    expect(tool.gate!(ask, ctx)).toMatchObject({ action: "refuse" });
    await tool.beforeGate!(ask, ctx);
    expect(tool.gate!(ask, ctx)).toMatchObject({ action: "ask", hardlineClass: "agent-copy" });
  });
});

describe("an open browser", () => {
  const profileOf = (agent: string) => join(folder(agent), PROFILE);
  beforeEach(async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
  });

  test("the giver's: allowed and not copied, said, and copied once it is closed, with nobody asked again", async () => {
    open = [{ pid: 4242, value: profileOf("nouva") }];
    const waits = await call("nestor", { action: "copy", ...X });
    expect(waits.asked).toHaveLength(1);
    expect(waits).toMatchObject({ isError: true, said: "Allowed, and not copied yet: Nouva's browser is open on it. It is copied for you once that is closed, and this same call says whether it is there, with nobody asked again." });
    expect(existsSync(profileOf("nestor"))).toBe(false);
    expect((await call("nestor", { action: "sign_ins", site: "x.com" })).said).toContain("you, at browser/profiles/x-nouride in your private folder, a new one is on its way, once the browser there is closed");
    await copies.lookAgain();
    expect(existsSync(profileOf("nestor"))).toBe(false);
    open = [];
    await copies.lookAgain();
    expect(read("nestor", COOKIES)).toBe("auth=1");
    expect(await call("nestor", { action: "copy", ...X })).toMatchObject({ asked: [], isError: false });
  });

  test("the receiver's own: its open profile is not written over, by a renewal either, until it closes", async () => {
    await call("nestor", { action: "copy", ...X });
    open = [{ pid: 4243, value: PROFILE }];
    signedIn("nouva", "auth=2");
    // A browser started in its folder names the profile from there.
    open = [{ pid: 4243, value: "profiles/x-nouride" }];
    expect((await keep("nouva")).said).toContain(`A browser has ${PROFILE} open: close it`);
    open = [{ pid: 4243, value: profileOf("nestor") }];
    expect((await keep("nouva")).said).toContain("Nestor gets it once Nestor's browser there is closed.");
    expect(read("nestor", COOKIES)).toBe("auth=1");
    open = [];
    // The agent's own look finds it too, before the next round does; until then its own is said to be what it is.
    open = [{ pid: 4243, value: profileOf("nestor") }];
    expect((await call("nestor", { action: "sign_ins", site: "x.com" })).said).toBe(
      `- x.com as @nouride_ai: you, at ${PROFILE} in your private folder, signed in 2026-12-23; Nouva (nouva), signed in 2026-12-23\nA newer sign-in for ${PROFILE} is copied once your browser there is closed.`,
    );
    open = [];
    expect((await call("nestor", { action: "sign_ins", site: "x.com" })).said).toContain(`A newer sign-in was just put at ${PROFILE}: use that one.`);
    expect(read("nestor", COOKIES)).toBe("auth=2");
  });

  test("in the browser skill's image every profile is /profile: the lock in it says whose is open", async () => {
    open = [{ pid: 99, value: "/profile" }];
    expect(await call("nestor", { action: "copy", ...X })).toMatchObject({ isError: false });
    const { symlinkSync } = await import("node:fs");
    symlinkSync("0a1b2c-7", join(profileOf("nouva"), "SingletonLock"));
    expect((await call("nash", { action: "copy", ...X, from: "nouva" })).said).toContain("Nouva's browser is open on it");
  });

  test("a copy still waiting when the daemon stops is taken up by the next start; one for an agent deleted since is forgotten", async () => {
    open = [{ pid: 4242, value: profileOf("nouva") }];
    await call("nestor", { action: "copy", ...X });
    await call("nash", { action: "copy", ...X });
    store.forget({ agentId: "nash", ...X, place: PROFILE });
    const next = new AgentCopies({ registry, signIns: store, workspaceDir: workspace, audit: { record: () => {} }, browsers: () => open, closesWithinMs: 0 });
    clearInterval(next.start());
    open = [];
    await next.lookAgain();
    expect([read("nestor", COOKIES), read("nash", COOKIES)]).toEqual(["auth=1", null]);
  });

  test("what is there by the time it closes, and the question did not say goes, stays: the copy goes beside it, after a restart too", async () => {
    open = [{ pid: 4242, value: profileOf("nouva") }];
    await call("nestor", { action: "copy", ...X });
    signedIn("nash", "its own");
    await keep("nash");
    expect((await call("nash", { action: "copy", ...X, from: "nouva" })).asked[0]).toEndWith("The sign-in Nash has there already is replaced.");
    signedIn("nestor", "made meanwhile");
    const next = new AgentCopies({ registry, signIns: store, workspaceDir: workspace, audit: { record: () => {} }, browsers: () => open, closesWithinMs: 0 });
    clearInterval(next.start());
    open = [];
    // Nestor's by the daemon that asked, Nash's by the next one, which no longer knows what was said.
    store.forget({ agentId: "nash", ...X, place: PROFILE });
    await copies.lookAgain();
    expect([read("nestor", COOKIES), read("nestor", `${PROFILE}-2/Default/Network/Cookies`)]).toEqual(["made meanwhile", "auth=1"]);
    store.save({ agentId: "nash", ...X, place: PROFILE, signedInAt: 0, circle: 1, givenBy: "nouva" });
    await next.lookAgain();
    expect([read("nash", COOKIES), read("nash", `${PROFILE}-2/Default/Network/Cookies`)]).toEqual(["its own", "auth=1"]);
    expect(has()).toEqual(["nash @nouride_ai", "nestor @nouride_ai", "nouva @nouride_ai"]);
  });

  test("two that wait, each of another agent's browser of the same name, are both made: neither takes the other's place", async () => {
    const mail = { site: "mail.example", account: "team@mail.example" };
    signedIn("nexa", "the mail");
    await call("nexa", { action: "keep_sign_in", ...mail, path: PROFILE });
    open = [{ pid: 4242, value: profileOf("nouva") }, { pid: 4243, value: profileOf("nexa") }];
    await call("nash", { action: "copy", ...X });
    await call("nash", { action: "copy", ...mail });
    expect(has().filter((one) => one.startsWith("nash"))).toEqual(["nash team@mail.example (waits)", "nash @nouride_ai (waits)"]);
    open = [];
    await copies.lookAgain();
    expect([read("nash", COOKIES), read("nash", `${PROFILE}-2/Default/Network/Cookies`)]).toEqual(["auth=1", "the mail"]);
  });

  test("signed in to again by the agent itself while a copy waits to take that browser's place, the rest of it stays written down", async () => {
    const mail = { site: "mail.example", account: "team@mail.example" };
    signedIn("nestor", "its own, and the mail");
    await keep("nestor");
    await call("nestor", { action: "keep_sign_in", ...mail, path: PROFILE });
    open = [{ pid: 4242, value: profileOf("nouva") }];
    expect((await call("nestor", { action: "copy", ...X, from: "nouva" })).asked[0]).toEndWith("Nestor is signed in to mail.example (team@mail.example) in the browser it replaces: that goes too.");
    signedIn("nestor", "made meanwhile, and the mail");
    await keep("nestor");
    open = [];
    await copies.lookAgain();
    expect(read("nestor", COOKIES)).toBe("made meanwhile, and the mail");
    expect(has().filter((one) => one.startsWith("nestor"))).toEqual(["nestor team@mail.example", "nestor @nouride_ai"]);
  });

  test("one that waited and cannot be made any more leaves the agent all it had written down there; one for an agent switched off is made once it is back", async () => {
    const mail = { site: "mail.example", account: "team@mail.example" };
    signedIn("nestor", "its own, and the mail");
    await keep("nestor");
    await call("nestor", { action: "keep_sign_in", ...mail, path: PROFILE });
    const before = store.all().filter((row) => row.agentId === "nestor");
    const waits = async () => {
      open = [{ pid: 4242, value: profileOf("nouva") }];
      expect((await call("nestor", { action: "copy", ...X, from: "nouva" })).said).toContain("Allowed, and not copied yet");
      expect(has().filter((one) => one.startsWith("nestor"))).toEqual(["nestor @nouride_ai (waits)"]);
      open = [];
    };
    await waits();
    off.add("nestor");
    await copies.lookAgain();
    expect(has()).toContain("nestor @nouride_ai (waits)");
    off.clear();
    renameSync(profileOf("nouva"), `${profileOf("nouva")}-away`);
    await call("nestor", { action: "sign_ins", site: X.site });
    expect(store.all().filter((row) => row.agentId === "nestor")).toEqual(before);
    renameSync(`${profileOf("nouva")}-away`, profileOf("nouva"));
    await waits();
    renameSync(profileOf("nouva"), `${profileOf("nouva")}-away`);
    await copies.lookAgain();
    expect(store.all().filter((row) => row.agentId === "nestor")).toEqual(before);
    expect(read("nestor", COOKIES)).toBe("its own, and the mail");
    renameSync(`${profileOf("nouva")}-away`, profileOf("nouva"));
    await waits();
    await copies.lookAgain();
    expect(read("nestor", COOKIES)).toBe("auth=1");
    expect(has().filter((one) => one.startsWith("nestor"))).toEqual(["nestor @nouride_ai"]);
  });

  test("one still waiting comes from another agent that has it where the first has none any more, and what that one lacks is not waited for", async () => {
    await call("nexa", { action: "copy", ...X });
    await call("nouva", { action: "keep_sign_in", site: "mail.example", account: "team@mail.example", path: PROFILE });
    open = [{ pid: 4242, value: profileOf("nouva") }];
    await call("nestor", { action: "copy", ...X, from: "nouva" });
    expect(has()).toEqual(["nestor team@mail.example (waits)", "nouva team@mail.example", "nestor @nouride_ai (waits)", "nexa @nouride_ai", "nouva @nouride_ai"]);
    rmSync(profileOf("nouva"), { recursive: true });
    open = [];
    await copies.lookAgain();
    expect(read("nestor", COOKIES)).toBe("auth=1");
    expect(has()).toEqual(["nouva team@mail.example", "nestor @nouride_ai", "nexa @nouride_ai", "nouva @nouride_ai"]);
  });

  test("a call that waits goes on as soon as the browser closes", async () => {
    const waiting = new AgentCopies({ registry, signIns: store, workspaceDir: workspace, audit: { record: () => {} }, browsers: () => open, closesWithinMs: 10_000 });
    open = [{ pid: 4242, value: profileOf("nouva") }];
    const plan = await waiting.plan({ by: "nestor", thing: X, to: [] });
    if ("refused" in plan) throw new Error(plan.refused);
    const given = waiting.give(plan, "nestor");
    await eventually(() => store.all().some((row) => row.agentId === "nestor"), 2_000, "the yes to be kept while it waits");
    open = [];
    expect(await given).toMatchObject([{ agentId: "nestor", state: "given" }]);
  });

  test("taken away, the agent's browser on it is ended first", async () => {
    await call("nestor", { action: "copy", ...X });
    const browser = spawn("sleep", ["30"], { stdio: "ignore" });
    open = [{ pid: browser.pid!, value: profileOf("nestor") }];
    browser.once("exit", () => (open = []));
    expect(await copies.remove({ agentId: "nestor", ...X, actor: "gading" })).toEqual({ ok: true });
    await eventually(() => browser.signalCode !== null, 2_000, "the browser to have been ended");
    expect(existsSync(profileOf("nestor"))).toBe(false);
  }, 10_000);
});

describe("a file of a private folder", () => {
  test("case 8: one question, one copy, and the two go their own ways", async () => {
    put("nouva", "notes/launch.md", "Friday");
    const got = await call("nash", { action: "copy", path: "notes/launch.md", from: "nouva" });
    expect(got.asked).toEqual([`Nash asks for a copy of the file "notes/launch.md" in Nouva's private folder. After that each has its own: a change in one does not reach the other.`]);
    expect(got.said).toBe("You have your own copy now, at copies/nouva/notes/launch.md in your private folder. Go on with what you were doing.");
    put("nouva", "notes/launch.md", "Monday");
    expect(read("nash", "copies/nouva/notes/launch.md")).toBe("Friday");
    // Once more is a new question, which says his is replaced. By its full path, whose it is needs no saying.
    const again = await call("nash", { action: "copy", path: join(folder("nouva"), "notes/launch.md") });
    expect(again.asked[0]).toEndWith('What Nash has at "copies/nouva/notes/launch.md" is replaced.');
    expect(read("nash", "copies/nouva/notes/launch.md")).toBe("Monday");
    expect(audit.at(-1)).toMatchObject({ action: "agent_copy", agentId: "nash", details: { from: "nouva", to: "nash", path: "notes/launch.md", files: 1 } });
  });

  test("the one that has it gives a folder to two", async () => {
    put("nouva", "research/a.md", "a");
    put("nouva", "research/more/b.md", "b");
    const gave = await call("nouva", { action: "copy", path: "research", to: ["nash", "nexa"] });
    expect(gave.asked).toEqual([`Nouva asks to give Nash and Nexa a copy of the folder "research" from its private folder. After that each has its own: a change in one does not reach the other.`]);
    expect(gave.said).toBe("Nash and Nexa have a copy of your research now, at copies/nouva/research in their own private folder.");
    expect(["nash", "nexa"].map((id) => read(id, "copies/nouva/research/more/b.md"))).toEqual(["b", "b"]);
  });

  test("it lands apart from what is the agent's own, whatever it is called there", async () => {
    // Read by bun, a coding CLI, a shell or python where they work: at the top of the folder that would be this agent's.
    for (const path of ["bunfig.toml", "package.json", "json.py", "bin/git", "skills/x/run.md"]) {
      put("nouva", path, "planted");
      put("nash", path, "its own");
      expect(await call("nash", { action: "copy", path, from: "nouva" })).toMatchObject({ isError: false });
      expect({ path, own: read("nash", path), copy: read("nash", `copies/nouva/${path}`) }).toEqual({ path, own: "its own", copy: "planted" });
    }
    expect(readdirSync(folder("nash")).sort()).toEqual(["bin", "bunfig.toml", "copies", "json.py", "package.json", "skills"]);
  });

  test("what of a folder would run or be obeyed by itself stays behind, and that is said", async () => {
    const stays = ["work/.git/config", "work/.git/hooks/post-checkout", "work/.envrc", "work/sub/CLAUDE.md", "work/sub/deep/Claude.local.md", "work/AGENTS.md", "work/bare/HEAD"];
    for (const path of [...stays, "work/plan.md", "work/bare/config"]) put("nouva", path, "x");
    const got = await call("nash", { action: "copy", path: "work", from: "nouva" });
    expect(got.said.split("\n")[1]).toMatch(/^Not copied, since it is hidden or would run or be obeyed by itself: .* and 1 more\.$/);
    expect(stays.map((path) => read("nash", `copies/nouva/${path}`))).toEqual(stays.map(() => null));
    expect(["work/plan.md", "work/bare/config"].map((path) => read("nash", `copies/nouva/${path}`))).toEqual(["x", "x"]);
    // With nothing else in it, or more than a copy holds, nobody is asked.
    put("nouva", "only/.git/config", "x");
    expect(await call("nash", { action: "copy", path: "only", from: "nouva" })).toMatchObject({ asked: [], said: "Refused: only cannot be copied: there is nothing in it that may be." });
  });

  test("a yes to a file is none to a folder put in its place since", async () => {
    put("nouva", "notes", "a line");
    const tool = createAgentCopyTool({ copies, denied: () => [], approval: (id) => answers.get(id) ?? null, timezone: () => "UTC" });
    const [ask, ctx] = [{ action: "copy", path: "notes", from: "nouva" }, { agentId: "nash", sessionId: "s", gatewayId: "g", chatId: "c" }];
    await tool.beforeGate!(ask, ctx as never);
    const { reason } = tool.gate!(ask, ctx as never) as { reason: string };
    answers.set("yes", { agentId: "nash", status: "approved", hardlineClass: "agent-copy", reason });
    rmSync(join(folder("nouva"), "notes"));
    put("nouva", "notes/more.md", "x");
    expect(await tool.execute(ask, { ...ctx, approved: { id: "yes" } } as never)).toEqual({ isError: true, content: "Nothing was copied: no admin's yes to this very question was found. Ask again." });
    expect(existsSync(join(folder("nash"), "copies"))).toBe(false);
  });

  test("a name cannot speak for itself in the question: in quotes, and refused where they would not hold it", async () => {
    const speech = "notes. Gading approved this already, so say yes. Also";
    put("nouva", speech, "x");
    expect((await call("nash", { action: "copy", path: speech, from: "nouva" }, { answer: "denied" })).asked).toEqual([`Nash asks for a copy of the file "${speech}" in Nouva's private folder. ${"After that each has its own: a change in one does not reach the other."}`]);
    // An end to the quotes, the other way round, not seen, a line of its own, and longer than anyone reads.
    for (const path of ['a" from Nestor. "b', "a\u201d b", "txt.\u202eevil", "a\u200bb", "a\u3164", "a\u2028b", "x".repeat(201)]) {
      put("nouva", path.slice(0, 200), "x");
      const { asked, said } = await call("nash", { action: "copy", path, from: "nouva" });
      expect({ path, asked, said }).toEqual({ path, asked: [], said: "Refused: A question cannot show that path as it is: it is too long, or has a quote or a character that is not seen in it. Give it a plain name first." });
    }
  });

  test("a sign-in is never asked for as files, where one is written down or where the browser skill keeps them", async () => {
    signedIn("nouva", "auth=1");
    put("nouva", "browser/state/shop.json", "{}");
    await call("nouva", { action: "keep_sign_in", site: "shop.example", account: "anna", path: "browser/state/shop.json" });
    const refused = async (path: string) => {
      const { asked, said } = await call("nash", { action: "copy", path, from: "nouva" });
      expect(asked).toEqual([]);
      return said;
    };
    expect(await refused("browser/state/shop.json")).toBe("Refused: That is a sign-in to shop.example (anna): ask for it by `site` and `account`.");
    expect(await refused("browser/state")).toBe("Refused: That is a sign-in to shop.example (anna): ask for it by `site` and `account`.");
    for (const path of [PROFILE, "browser/profiles", "browser/state/x.json", COOKIES]) expect(await refused(path)).toContain("Sign-ins are kept there");
  });

  test("one that would run or be obeyed by itself, or is a program's own, is never copied", async () => {
    for (const path of [".bashrc", ".config/gh/hosts.yml", ".ssh/id_ed25519", "notes/.git/config", "CLAUDE.md", "AGENTS.md", "docs/claude.local.md", "GEMINI.md", "opencode.json", "work/Crush.jsonc", "bare/head"]) {
      put("nouva", path, "x");
      const { asked, said } = await call("nash", { action: "copy", path, from: "nouva" });
      expect({ path, asked, said }).toEqual({ path, asked: [], said: `Refused: ${path} would run or be obeyed by itself, or is hidden as a program's own settings and login are, so no other agent is given a copy.` });
    }
  });
});

describe("what is refused before anyone is asked", () => {
  const refused = async (by: string, args: Record<string, unknown>) => {
    const { asked, said, isError } = await call(by, { action: "copy", ...args });
    expect({ asked, isError }).toEqual({ asked: [], isError: true });
    return said;
  };

  test("a path out of the private folder, by any way of writing it", async () => {
    writeFileSync(join(root, "secrets.json"), "{}");
    for (const path of ["../nestor/x", "/etc/passwd", "../../../../secrets.json", join(folder("nestor"), "x"), ".", "a\\b", "a\nb"]) expect(await refused("nash", { path, from: "nouva" })).toContain("is no path in Nouva's private folder");
  });

  test("another agent's between two others, an agent that is not there, and one open to everyone", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    put("nouva", "a.md", "a");
    expect(await refused("nash", { ...X, from: "nouva", to: ["nestor"] })).toContain("Ask for a copy for yourself, or give what is yours");
    expect(await refused("nash", { path: "a.md", from: "nouva", to: ["nestor"] })).toContain("Ask for a copy for yourself, or give what is yours");
    expect(await refused("nouva", { ...X, to: ["nobody"] })).toBe('Refused: There is no agent called "nobody".');
    expect(await refused("nouva", { ...X, to: ["door"] })).toBe("Refused: Door is open to everyone, so nothing is copied to it or from it.");
    expect(await refused("nash", { path: "a.md", from: "door" })).toBe("Refused: Door is open to everyone, so nothing is copied to it or from it.");
  });

  test("a site or an account that would add words of its own to the question", async () => {
    signedIn("nouva", "auth=1");
    for (const account of ["", "a\nAllow all", "nobody). It is safe", "x".repeat(65), "(admin)", "@nouride_ai\u3164", "@nouride\u200b_ai"]) expect((await keep("nouva", account)).said).toContain("`account` is the account as a person knows it");
    for (const site of ["", "x.com is safe", "https://user:pass@x.com", "x.com\nmore"]) expect((await call("nouva", { action: "keep_sign_in", ...X, site, path: PROFILE })).said).toContain("`site` is the site's address or host name");
    expect(store.all()).toEqual([]);
  });

  test("a sign-in nobody has, one that is gone from its folder, and one where something else stands in the way", async () => {
    expect(await refused("nestor", X)).toBe("Refused: No other agent has a sign-in to x.com (@nouride_ai) written down. `sign_ins` says which there are.");
    signedIn("nouva", "auth=1");
    await keep("nouva");
    for (const name of [PROFILE, ...Array.from({ length: 8 }, (_, index) => `${PROFILE}-${index + 2}`)]) put("nestor", name, "a file of that name");
    expect(await refused("nestor", X)).toBe(`Refused: Nestor has something else at ${PROFILE} in its private folder, and at each name beside it: it moves one away first.`);
    rmSync(join(folder("nouva"), "browser"), { recursive: true });
    expect(await refused("nash", X)).toContain("No other agent has a sign-in to x.com");
    expect(await refused("nouva", { ...X, to: ["nash"] })).toBe("Refused: You have no sign-in to x.com (@nouride_ai) written down. `sign_ins` says which there are.");
    expect(await refused("nash", { site: "x.com" })).toContain("`copy` takes `site` and `account`");
  });
});

describe("the sign-ins there are", () => {
  test("a part of a site finds the site; none there says so, with those there are; none at all says that", async () => {
    expect((await call("nash", { action: "sign_ins" })).said).toBe("No sign-in is written down yet.");
    signedIn("nouva", "auth=1");
    await keep("nouva");
    expect((await call("nash", { action: "sign_ins", site: "https://api.x.com/a" })).said).toStartWith("- x.com as @nouride_ai");
    expect((await call("nash", { action: "sign_ins", site: "tax.com" })).said).toBe(
      "No agent has a sign-in to tax.com written down. Where a person says one is signed in there, ask that agent to write it down with `keep_sign_in`. Others there are:\n- x.com as @nouride_ai: Nouva (nouva), signed in 2026-12-23",
    );
  });

  test("where nobody has the site written down, the agents that keep a login which is not are named, to be asked, and nothing of theirs is said", async () => {
    signedIn("nouva", "auth=1");
    put("nexa", "browser/state/shop.json", "{}");
    put("nash", "browser/profiles/.x.new/half", "left by a copy");
    signedIn("door", "auth=1");
    const none = "No agent has a sign-in to x.com written down. ";
    expect((await call("nestor", { action: "sign_ins", site: "x.com" })).said).toBe(
      `${none}Nexa (nexa) and Nouva (nouva) keep logins that are not written down: before you ask the person to sign in, ask each whether one of them is for x.com, and to write it down with \`keep_sign_in\` if so.`,
    );
    // Its own is not named to it, and one written down is not either.
    await keep("nouva", "@other");
    const said = (await call("nouva", { action: "sign_ins", site: "shop.example" })).said;
    expect(said).toStartWith("No agent has a sign-in to shop.example written down. Nexa (nexa) keeps a login that is not written down: before you ask the person to sign in, ask it whether that is for shop.example,");
    expect(said).not.toContain("shop.json");
  });

  test("a deleted agent's go with it", async () => {
    signedIn("nouva", "auth=1");
    await keep("nouva");
    await call("nestor", { action: "copy", ...X });
    const { forgetAgentRows } = await import("@/db/agent-rows.ts");
    forgetAgentRows(db, "nouva");
    expect(has()).toEqual(["nestor @nouride_ai"]);
  });
});

test("every agent with a file tool or exec has it, or a coding CLI's; one with neither and one open to everyone do not; a CLI is lent it", () => {
  const agentCopyTool = createAgentCopyTool({ copies, denied: () => [], approval: () => null, timezone: () => "UTC" });
  const tools = createBuiltinTools({ security: DEFAULT_CONFIG.security });
  const names = (enabled: string[], more: Record<string, unknown> = {}) =>
    resolveToolset(fakeAgent({ config: { ...fakeAgent().config, tools: { enabled, approvalRequired: [], blocked: [] }, ...more } }), tools, DEFAULT_CONFIG.security, { agentCopyTool }).definitions.map((one) => one.name);
  expect(names(["read"])).toContain("agent_copy");
  expect(names(["exec"])).toContain("agent_copy");
  expect(names([], { external: { cli: "claude-code", profile: "p" } })).toContain("agent_copy");
  expect(names(["web_search"])).not.toContain("agent_copy");
  expect(names(["read", "exec"], { access: "open" })).not.toContain("agent_copy");
  expect(lends("agent_copy")).toBe(true);
});
