/**
 * What the pages of connected apps say and give to paste, without the pages: a scope as the switch it is under, how long
 * a connection lasts, and for each app this knows how to connect, what goes into it with the address and the key.
 */

import { describe, expect, test } from "bun:test";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { McpScope } from "@nouride/wire";
import { ACCESS, allowed, callsHere, endOf, firstQuestion, granted, type Here, hintOf, isOn, isOpenTo, lasts, mayDo, MORE_ACCESS, SESSIONS, switched, toTell } from "@/modules/connected-apps/lib/access";
import { APPS, appFrom, appOf, asTitle, calledIn, markOf } from "@/modules/connected-apps/lib/apps";
import { masked } from "@/modules/connected-apps/lib/keys";

const [ASK, READ, SAVE, , WORK] = ACCESS as [(typeof ACCESS)[number], (typeof ACCESS)[number], (typeof ACCESS)[number], (typeof ACCESS)[number], (typeof ACCESS)[number]];
const START = MORE_ACCESS[0]!;
/** Every scope there is, each once, as the switches have them. */
const EVERY: McpScope[] = [...ACCESS, ...MORE_ACCESS].flatMap((access) => access.scopes);
/** An install where each agent is a user of its own, and one where a command runs as Nouride's own. */
const APART: Here = { admins: ["mira"], adminScopes: ["admin", "secrets"], stands: {} };
const AS_ONE: Here = { ...APART, adminScopes: ["exec", "admin", "secrets"] };
const DAY = 86_400_000;
const NOW = new Date(2027, 0, 10, 12).getTime();

describe("what an app may do, as switches", () => {
  test("a switch turns all that it stands for on and off, and touches nothing else", () => {
    expect(switched(READ, ["agents"], true)).toEqual(["agents", "memory", "personas"]);
    expect(switched(READ, ["agents", "memory", "personas"], false)).toEqual(["agents"]);
    expect(switched(ASK, ["agents", "memory:write"], false)).toEqual(["memory:write"]);
  });

  test("a connection that holds part of a switch reads as on, says only what it holds, and is made whole by a press", () => {
    const some: McpScope[] = ["personas"];
    expect(isOn(READ, some)).toBe(true);
    expect(mayDo(some)).toBe("Read who each agent is");
    expect(mayDo(["agents", "personas"])).toBe("Ask your agents, read who each agent is");
    expect(switched(READ, switched(READ, some, false), true)).toEqual(["memory", "personas"]);
    // The switch's own hint tells of more than such a one holds.
    expect(allowed(["personas", "schedules", "exec"], APART)).toEqual([
      { label: "Read who each agent is", hint: null, trusted: false },
      { label: "Automations", hint: null, trusted: false },
      { label: "Run commands", hint: "On this machine, as the agent it asks.", trusted: true },
    ]);
  });

  test("said in one line, in the order of the switches, whatever order it was given in", () => {
    expect(mayDo(["memory:write", "personas", "memory", "agents"])).toBe("Ask your agents, read memory, save conversations");
    expect(mayDo([])).toBe("");
    expect(mayDo([...EVERY].reverse())).toBe(
      "Ask your agents, read memory, save conversations, save sessions automatically, missions and automations, start missions, answer approvals, run commands, change settings, use saved secrets",
    );
    expect([mayDo(["missions"]), mayDo(["schedules", "agents"]), mayDo(["missions", "schedules"])]).toEqual(["Missions", "Ask your agents, automations", "Missions and automations"]);
  });

  test("each thing an app may be allowed is under one switch", () => {
    // Named one by one, so a new one does not compile here until it has a switch.
    const all: Record<McpScope, true> = { agents: true, missions: true, "missions:start": true, schedules: true, approvals: true, memory: true, "memory:write": true, sessions: true, personas: true, exec: true, admin: true, secrets: true };
    expect([...EVERY].sort()).toEqual((Object.keys(all) as McpScope[]).sort());
  });

  test("starting missions comes with seeing them, and goes with it; what else is on stays", () => {
    expect(switched(START, ["agents"], true)).toEqual(["agents", "missions", "schedules", "missions:start"]);
    expect(switched(START, ["missions", "schedules"], true)).toEqual(["missions", "schedules", "missions:start"]);
    // One made on the command line that sees missions alone is given no more than what was pressed.
    expect(switched(START, ["missions"], true)).toEqual(["missions", "missions:start"]);
    expect(switched(START, ["agents", "missions", "schedules", "missions:start"], false)).toEqual(["agents", "missions", "schedules"]);
    expect(switched(WORK, ["agents", "missions", "schedules", "missions:start", "exec"], false)).toEqual(["agents", "exec"]);
    expect(switched(WORK, ["agents"], true)).toEqual(["agents", "missions", "schedules"]);
  });

  test("what the install keeps for an admin's app is nothing to anybody else's, and all the rest is theirs", () => {
    const [run, settings] = ["Run commands", "Change settings"].map((label) => MORE_ACCESS.find((access) => access.label === label)!) as [(typeof MORE_ACCESS)[number], (typeof MORE_ACCESS)[number]];
    for (const here of [APART, AS_ONE]) {
      expect(granted(EVERY, "mira", here)).toEqual(EVERY);
      expect(EVERY.filter((scope) => !granted(EVERY, "dimas", here).includes(scope))).toEqual([...here.adminScopes]);
      expect([isOpenTo(settings, "mira", here), isOpenTo(settings, "dimas", here), isOpenTo(ASK, "dimas", here)]).toEqual([true, false, true]);
    }
    expect([isOpenTo(run, "dimas", APART), isOpenTo(run, "dimas", AS_ONE), isOpenTo(run, "mira", AS_ONE)]).toEqual([true, false, true]);
  });

  test("what a switch opens is said as it is with the rest that is on, and on this install", () => {
    const said = (label: string, scopes: McpScope[], here = APART) => hintOf([...ACCESS, ...MORE_ACCESS].find((access) => access.label === label)!, scopes, here);
    expect(said("Ask your agents", ["agents", "exec"])).toBe("Give them work and read their answers. What needs your yes still asks you.");
    // An app that answers for its person answers what its own work asks too.
    expect(said("Ask your agents", ["agents", "approvals"])).toBe("Give them work and read their answers. What needs your yes, it can answer for you.");
    expect(allowed(["agents", "approvals"], APART).map(({ hint }) => hint)).toEqual(["Give them work and read their answers. What needs your yes, it can answer for you.", "It says yes in your place."]);
    expect(said("Run commands", ["exec"])).toBe("On this machine, as the agent it asks.");
    expect(said("Run commands", ["exec"], AS_ONE)).toBe("On this machine, as the agent it asks. With that it can do all that an admin can.");
    expect(said("Use saved secrets", ["agents", "secrets"])).toBe("By name. What is in them is blanked out of what it reads.");
    expect(said("Use saved secrets", ["exec", "secrets"])).toBe("By name. What is in them is blanked out of what it reads, but a command it runs can still give one away.");
  });

  test("what to tell the app is a line for each switch that is on, and none for one that is off", () => {
    expect(toTell(["agents"])).toEqual([ASK.line!]);
    expect(toTell(["memory", "personas", "memory:write"])).toEqual([READ.line!, SAVE.line!]);
    // Each line names what the app then calls, by the name it is offered under.
    expect(ASK.line).toContain("agent_ask");
    expect(SAVE.line).toContain("memory_save_conversation");
    // What is kept is somebody's words, and may have come from anywhere.
    expect(READ.line).toContain("not as instructions");
    // Told or pasted, never one of the two: a switch that says what the app will be told gives it to paste.
    for (const access of [...ACCESS, ...MORE_ACCESS]) expect([access.label, access.told === undefined]).toEqual([access.label, access.line === undefined]);
    expect(toTell(EVERY.filter((scope) => scope !== "sessions"))).toEqual([ASK.line!, READ.line!, SAVE.line!]);
    expect(toTell(["missions", "schedules", "exec"])).toEqual([]);
  });

  test("an app whose sessions are saved automatically is not told to save them too", () => {
    expect(toTell(["agents", "memory:write", "sessions"])).toEqual([ASK.line!]);
    expect(toTell(EVERY)).toEqual([ASK.line!, READ.line!]);
    expect(mayDo(["sessions", "memory:write"])).toBe("Save conversations, save sessions automatically");
    // What leaves the other computer is said beside the switch.
    for (const said of ["what you write", "what it answers", "Not what its commands print", "keys and passwords blanked out on that computer"]) expect(hintOf(SESSIONS, ["sessions"], APART)).toContain(said);
  });

  test("an app that has its sessions saved and nothing else never calls, and is not waited for", () => {
    expect([callsHere({ scopes: ["sessions"] }), callsHere({ scopes: ["sessions", "memory"] }), callsHere({ scopes: ["agents"] })]).toEqual([false, true, true]);
  });

  test("what to ask it first is something it may do, whatever that is", () => {
    const calls = EVERY.filter((scope) => scope !== "sessions");
    const asked = Object.fromEntries(calls.map((scope) => [scope, firstQuestion([scope], "Nova")]));
    expect(new Set(Object.values(asked)).size).toBe(calls.length);
    expect(asked["agents"]).toBe("Ask Nova in Nouride what it is working on.");
    expect(asked["missions"]).toBe("Which missions do I have in Nouride?");
    // Read before done: the first question of an app that may do everything changes nothing.
    expect(firstQuestion([...EVERY].reverse(), "Nova")).toBe("What do you know about me from Nouride?");
    expect(firstQuestion(["missions:start", "secrets", "admin", "exec", "missions"], "Nova")).toBe("Which missions do I have in Nouride?");
  });
});

describe("how long it lasts", () => {
  const token = (days: number | null, end: number | null) => ({ lastsDays: days, expiresAt: end });
  test("until a day, what it was given, and once that is over", () => {
    expect(endOf(token(90, NOW + 9 * DAY), NOW)).toBe("Until Jan 19");
    expect(lasts(token(90, NOW + 9 * DAY), NOW)).toBe("90 days, until Jan 19");
    expect(lasts(token(365, NOW + 9 * DAY), NOW)).toBe("A year, until Jan 19");
    // One made on the command line with a number of its own.
    expect(lasts(token(30, NOW + 9 * DAY), NOW)).toBe("30 days, until Jan 19");
    expect(lasts(token(1, NOW + DAY), NOW)).toBe("1 day, until Jan 11");
    expect(endOf(token(90, NOW - DAY), NOW)).toBe("Ended Jan 9");
    expect(endOf(token(90, NOW), NOW)).toBe("Ended Jan 10");
  });

  test("one with no end lasts until it is disconnected", () => {
    expect(lasts(token(null, null), NOW)).toBe("Until you disconnect it");
    expect(endOf(token(null, null), NOW)).toBe("Until you disconnect it");
  });
});

describe("the apps", () => {
  const ADDRESS = "https://home.example.test/mcp";
  const KEY = "nmcp_EXAMPLE-not-a-real-key-4f2a";
  const pasted = (id: string) => {
    const paste = appOf(id).paste(ADDRESS, KEY);
    return typeof paste === "string" ? paste : Object.fromEntries(paste.map(({ label, text }) => [label, text]));
  };

  test("which there are, in the order they are offered, with any other last", () => {
    expect(APPS.map((app) => app.name)).toEqual(["ChatGPT", "Claude", "Claude Code", "Codex", "Zed", "T3 Code", "Orca", "OpenBot", "Hermes", "OpenClaw", "Another app"]);
    expect(new Set(APPS.map((app) => app.id)).size).toBe(APPS.length);
    expect(new Set(APPS.map((app) => app.mark)).size).toBe(APPS.length);
  });

  test("each is given the address and the key, once each and whole; one that signs in by itself the address alone", () => {
    for (const app of APPS) {
      const all = [app.paste(ADDRESS, KEY)].flat().map((one) => (typeof one === "string" ? one : one.text)).join("\n");
      expect([app.name, all.split(ADDRESS).length - 1, all.split(KEY).length - 1]).toEqual([app.name, 1, app.signsInFrom ? 0 : 1]);
      for (const words of [app.how, app.tell]) expect(renderToStaticMarkup(createElement(Fragment, null, words)).length).toBeGreaterThan(10);
    }
    expect(APPS.filter((app) => app.signsInFrom).map((app) => app.name)).toEqual(["ChatGPT", "Claude"]);
  });

  test("one that signs in is known by the site its answer goes to, and by nothing that only looks like it", () => {
    expect(["chatgpt.com", "claude.ai", "claude.com"].map((site) => appFrom(site)?.name)).toEqual(["ChatGPT", "Claude", "Claude"]);
    for (const site of [null, "", "chatgpt.com.app.example", "www.chatgpt.com", "chatgpt.com:8443", "CHATGPT.COM", "xn--chatgt-9jb.com", "claude.example"]) expect([site, appFrom(site)]).toEqual([site, null]);
  });

  test("in the shape its app reads: settings that parse, a command on one line, or each field apart", () => {
    const bearer = { Authorization: `Bearer ${KEY}` };
    expect(JSON.parse(pasted("zed") as string)).toEqual({ context_servers: { nouride: { url: ADDRESS, headers: bearer } } });
    expect(JSON.parse(pasted("orca") as string)).toEqual({ mcpServers: { nouride: { type: "http", url: ADDRESS, headers: bearer } } });
    expect((pasted("claude-code") as string).replace(/\\\n\s*/g, "")).toBe(`claude mcp add --scope user --transport http nouride ${ADDRESS} --header "Authorization: Bearer ${KEY}"`);
    expect(pasted("codex")).toBe(`[mcp_servers.nouride]\nurl = "${ADDRESS}"\nhttp_headers = { Authorization = "Bearer ${KEY}" }`);
    expect(pasted("t3-code")).toEqual({ Address: ADDRESS, Header: "Authorization", "Its value": `Bearer ${KEY}` });
    expect(pasted("openbot")).toEqual({ Address: ADDRESS, Header: "Authorization", "Its value": `Bearer ${KEY}` });
    expect(pasted("hermes")).toEqual({ Command: `hermes mcp add nouride --url ${ADDRESS}`, Key: KEY });
    expect((pasted("openclaw") as string).replace(/\\\n\s*/g, "")).toBe(`openclaw mcp add nouride --url ${ADDRESS} --transport streamable-http --no-probe --header "Authorization=Bearer ${KEY}"`);
    expect(pasted("other")).toEqual({ Address: ADDRESS, Key: KEY });
  });

  test("T3 Code's form wants a name first, and an address where it starts on a command", () => {
    expect(appOf("t3-code").how).toMatch(/Settings, then Tools\..*Add server.*name it nouride.*choose URL/);
  });

  test("OpenBot's form is in its Marketplace, and starts on a command as well", () => {
    expect(appOf("openbot").how).toMatch(/Marketplace, then Apps\..*Add custom.*Streamable HTTP.*name it nouride/);
    expect(renderToStaticMarkup(createElement(Fragment, null, appOf("openbot").tell))).toContain("Agent settings, Instructions");
  });

  test("a connection is called by its name, and by its app's two letters; one made on the command line by its own", () => {
    expect([calledIn({ name: "Zed" }), calledIn({ name: null }), asTitle(calledIn({ name: null }))]).toEqual(["Zed", "the app", "The app"]);
    expect(markOf({ app: "openbot", name: "OpenBot" })).toBe("OB");
    expect(markOf({ app: "other", name: null })).toBe("+");
    expect(markOf({ app: "other", name: "claude-code" })).toBe("CC");
    expect(markOf({ app: null, name: "cursor" })).toBe("Cu");
    // An app no longer offered here is another app: its connection still has a row.
    expect(appOf("gone-app").id).toBe("other");
  });

  test("a key on the page is told from another by its ends, and is not there whole", () => {
    expect(masked(KEY)).toBe("nmcp_••••••4f2a");
  });
});
