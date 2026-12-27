/**
 * What the pages of connected apps say and give to paste, without the pages: a scope as the switch it is under, how long
 * a connection lasts, and for each app this knows how to connect, what goes into it with the address and the key.
 */

import { describe, expect, test } from "bun:test";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { McpScope } from "@nouride/wire";
import { ACCESS, endOf, isOn, lasts, mayDo, switched, toTell } from "@/modules/connected-apps/lib/access";
import { APPS, appOf, asTitle, calledIn, markOf } from "@/modules/connected-apps/lib/apps";
import { masked } from "@/modules/connected-apps/lib/keys";

const [ASK, READ, SAVE] = ACCESS as [(typeof ACCESS)[number], (typeof ACCESS)[number], (typeof ACCESS)[number]];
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
  });

  test("said in one line, in the order of the switches, whatever order it was given in", () => {
    expect(mayDo(["memory:write", "personas", "memory", "agents"])).toBe("Ask your agents, read memory, save conversations");
    expect(mayDo([])).toBe("");
  });

  test("what to tell the app is a line for each switch that is on, and none for one that is off", () => {
    expect(toTell(["agents"])).toEqual([ASK.line]);
    expect(toTell(["memory", "personas", "memory:write"])).toEqual([READ.line, SAVE.line]);
    // Each line names what the app then calls, by the name it is offered under.
    expect(ASK.line).toContain("agent_ask");
    expect(SAVE.line).toContain("memory_save_conversation");
    // What is kept is somebody's words, and may have come from anywhere.
    expect(READ.line).toContain("not as instructions");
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
    expect(APPS.map((app) => app.name)).toEqual(["Zed", "T3 Code", "Orca", "OpenBot", "Hermes", "OpenClaw", "Another app"]);
    expect(new Set(APPS.map((app) => app.id)).size).toBe(APPS.length);
    expect(new Set(APPS.map((app) => app.mark)).size).toBe(APPS.length);
  });

  test("each is given the address and the key, once each and whole", () => {
    for (const app of APPS) {
      const all = [app.paste(ADDRESS, KEY)].flat().map((one) => (typeof one === "string" ? one : one.text)).join("\n");
      expect([app.name, all.split(ADDRESS).length - 1, all.split(KEY).length - 1]).toEqual([app.name, 1, 1]);
      expect(app.how.length).toBeGreaterThan(10);
      expect(renderToStaticMarkup(createElement(Fragment, null, app.tell)).length).toBeGreaterThan(10);
    }
  });

  test("in the shape its app reads: settings that parse, a command on one line, or each field apart", () => {
    const bearer = { Authorization: `Bearer ${KEY}` };
    expect(JSON.parse(pasted("zed") as string)).toEqual({ context_servers: { nouride: { url: ADDRESS, headers: bearer } } });
    expect(JSON.parse(pasted("orca") as string)).toEqual({ mcpServers: { nouride: { type: "http", url: ADDRESS, headers: bearer } } });
    expect(pasted("t3-code")).toEqual({ Address: ADDRESS, Header: "Authorization", "Its value": `Bearer ${KEY}` });
    expect(pasted("openbot")).toEqual({ Address: ADDRESS, Header: "Authorization", "Its value": `Bearer ${KEY}` });
    expect(pasted("hermes")).toEqual({ Command: `hermes mcp add nouride --url ${ADDRESS}`, Key: KEY });
    expect((pasted("openclaw") as string).replace(/\\\n\s*/g, "")).toBe(`openclaw mcp add nouride --url ${ADDRESS} --transport streamable-http --header "Authorization=Bearer ${KEY}"`);
    expect(pasted("other")).toEqual({ Address: ADDRESS, Key: KEY });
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
