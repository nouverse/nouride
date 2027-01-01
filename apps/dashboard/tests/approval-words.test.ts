/**
 * What an agent asks to do is written by the daemon with a file's name between backticks ("it sends a message with
 * `laporan.pdf` to the group"). The card a person decides from draws that name as code, with no backtick left in the
 * sentence; a backtick with no partner stays as it was written.
 */

import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ApprovalRequest } from "@nouride/wire";
import { ApprovalCard } from "@/commons/components/approvals/ApprovalCard";
import { Words } from "@/commons/components/ui/Words";

const REASON = 'it sends a message with `laporan.pdf` to the telegram group "Keluarga", outside this conversation';
const request: ApprovalRequest = { id: "ap1", agentId: "nouva", gateway: "web:dashboard", chatId: "web-1", tool: "send", params: { to: "Keluarga", path: "laporan.pdf", text: "Laporan" }, reason: REASON, grantable: false, requestedAt: 1, timeoutMs: 600_000 };
const text = (markup: string) => markup.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"');

const drawn = (asked: ApprovalRequest) => renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(ApprovalCard, { request: asked, onAnswer: () => {}, pending: false })));

test("a command that names another agent's private folder is shown as the command it is, though a copy is asked under the same class", () => {
  const command = "cp /w/private/fina/trip.md .";
  const why = "names fina's private folder, which is closed to every other agent";
  const asked: ApprovalRequest = { ...request, agentId: "nash", tool: "exec", params: { command }, preview: { kind: "command", command, clipped: false }, hardlineClass: "agent-copy", reason: why };
  expect(text(drawn(asked))).toContain("asks to use exec");
  expect(text(drawn(asked))).toContain(command);
  expect(text(drawn(asked)).replace(/&#x27;/g, "'")).toContain(why);
  // The copy's own question says all of it, and its arguments under it would say it twice.
  expect(text(drawn({ ...asked, tool: "agent_copy" }))).not.toContain(command);
});

test("a file to write is said by its size: one line as one line, and the lines of one too large to count left out", () => {
  const asked = (preview: ApprovalRequest["preview"]) => text(drawn({ ...request, tool: "write", params: {}, reason: "it writes a file", ...(preview ? { preview } : {}) }));
  expect(asked({ kind: "new_file", path: "a.txt", lines: 1, bytes: 6 })).toContain("a.txt · new file · 1 line, 6");
  expect(asked({ kind: "new_file", path: "a.txt", lines: 2, bytes: 6 })).toContain("a.txt · new file · 2 lines, 6");
  const replaced = asked({ kind: "overwrite", path: "a.txt", lines: 1, bytes: 6, wasLines: 40, wasBytes: 2048 });
  expect(replaced).toMatch(/replaces 40 lines \(2(\.0)? ?KB\)with 1 line \(6 ?B\)/);
  expect(asked({ kind: "overwrite", path: "dump.sql", lines: 3, bytes: 6, wasLines: -1, wasBytes: 2 * 1024 ** 3 })).toMatch(/replaces 2(\.0)? ?GBwith 3 lines/);
});

test("a yes to what stays is Allow, and only a tool's use is allowed once", () => {
  const presses = (asked: Partial<ApprovalRequest>) => [...drawn({ ...request, ...asked }).matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((found) => text(found[1]!).trim());
  const command = "nouride mcp add crm";
  const asCommand = { preview: { kind: "command", command, clipped: false } } as const;
  for (const stays of [
    { tool: "glob", hardlineClass: "folder", reason: "Nova asks to read /srv/notes." },
    { tool: "folder", hardlineClass: "folder", reason: "Nova asks to read and write /srv/notes. A yes opens it for good." },
    { tool: "agent_copy", hardlineClass: "agent-copy", reason: "Nestor asks for a copy of Nova's sign-in to x.com." },
    { tool: "nouride", hardlineClass: "setting", reason: "nova asks to change a setting of its own: look.title, from nothing to \"Builder\"." },
    { tool: "nouride", hardlineClass: "admin-setting", reason: "nova asks to add the connector `crm` for itself", ...asCommand },
  ]) expect(presses(stays)).toEqual(["Allow", "Deny"]);
  // The command is asked about again the next time, whatever it does.
  for (const once of [{}, { tool: "exec", hardlineClass: "agent-copy", reason: "names fina's private folder", ...asCommand }, { tool: "exec", hardlineClass: "delete", reason: "it deletes a folder", ...asCommand }]) expect(presses(once)).toEqual(["Allow once", "Deny"]);
  expect(presses({ tool: "exec", grantable: true, reason: "first time this agent has run this command", ...asCommand })).toEqual(["Allow once", "Always allow", "Deny"]);
});

test("a setting an agent asks to change is its question and what it sets, with no command line and no tool's name", () => {
  const why = 'nouva asks to change a setting of nix\'s: look.title, from "Dev. Ops lead" to "Builder". What it sets: What stands under its name.';
  const params = { args: ["config", "set", "look.title", "Builder", "--agent", "nix"] };
  const asked: ApprovalRequest = { ...request, tool: "nouride", params, preview: { kind: "params", json: JSON.stringify(params), clipped: false }, hardlineClass: "setting", reason: why };
  for (const hardlineClass of ["setting", "admin-setting"]) {
    const card = text(drawn({ ...asked, hardlineClass })).replace(/&#x27;/g, "'");
    expect(card).toContain('nouva asks to change a setting of nix\'s: look.title, from "Dev. Ops lead" to "Builder".');
    expect(card).toContain("What it sets: What stands under its name.");
    expect(card).not.toContain("look.title Builder");
    expect(card).not.toContain('"args"');
    expect(card).not.toContain("asks to use nouride");
  }
  // Past that tool it is a command, and is read as one.
  const command = "/srv/app/nouride config set look.title Builder";
  expect(text(drawn({ ...asked, tool: "exec", params: { command }, preview: { kind: "command", command, clipped: false }, hardlineClass: "admin-setting" }))).toContain(command);
});

describe("asked for a connected app", () => {
  const heading = (asked: ApprovalRequest) => text(/<p class="font-display[^"]*">(.*?)<\/p>/.exec(drawn(asked))?.[1] ?? "");
  const command = "rm -rf build";
  const asked: ApprovalRequest = { ...request, tool: "exec", params: { command }, preview: { kind: "command", command, clipped: false }, reason: "it deletes a folder" };

  test("by its agent at work: the agent asks, and the app is named under it", () => {
    expect(heading({ ...asked, app: { name: "Zed" } })).toBe("nouva asks to use exec");
    expect(text(drawn({ ...asked, app: { name: "Zed" } }))).toContain("Asked for Zed, a connected app.");
    expect(text(drawn(asked))).not.toContain("a connected app");
  });

  test("by itself: the app asks, as that agent, and is named once", () => {
    const card = text(drawn({ ...asked, app: { name: "Zed", itself: true } }));
    expect(heading({ ...asked, app: { name: "Zed", itself: true } })).toBe("Zed, a connected app, asks to use exec as nouva");
    expect(card.split("a connected app")).toHaveLength(2);
    expect(card).toContain("it deletes a folder");
    expect(card).toContain(command);
  });

  test("a question that names the agent as the one asking is followed by whose call it was", () => {
    const why = "nouva asks to change a setting of this install: missions.max_running, from 3 to 2. What it sets: How many missions work at once.";
    const setting: ApprovalRequest = { ...asked, tool: "nouride", params: {}, preview: { kind: "params", json: "{}", clipped: false }, hardlineClass: "admin-setting", reason: why, app: { name: "Zed", itself: true } };
    expect(heading(setting)).toBe("nouva asks to change a setting of this install: missions.max_running, from 3 to 2.");
    expect(text(drawn(setting))).toContain("Asked by Zed, a connected app.");
  });
});

describe("another command of the nouride tool, asked under a setting's class", () => {
  const command = "nouride mcp add --name crm --command python3 --arg /srv/crm/serve.py --env-secret KEY=crm_key --agent nova";
  const asked: ApprovalRequest = { ...request, agentId: "nova", tool: "nouride", params: { args: command.split(" ").slice(1) }, preview: { kind: "command", command, clipped: false }, hardlineClass: "admin-setting", reason: "nova asks to add the connector `crm` for itself. It runs the program `python3` on this machine. The saved secret `crm_key` is handed to it" };

  test("is its sentence, what a yes does, and the command itself: the script it runs is only there", () => {
    const card = drawn(asked);
    expect(/<p class="font-display[^"]*">(.*?)<\/p>/.exec(card)?.[1]).toBe("nova asks to add the connector crm for itself.");
    expect(text(card)).toContain("It runs the program python3 on this machine. The saved secret crm_key is handed to it.");
    expect(/<pre [^>]*>([\s\S]*?)<\/pre>/.exec(card)?.[1]).toBe(command);
    expect(text(card)).not.toContain('"args"');
  });

  test("asked in the list's own words, it says who would use what, and shows the command, which alone says for whom", () => {
    const card = text(drawn({ ...asked, params: { args: ["access", "approve", "ABC123"] }, preview: { kind: "command", command: "nouride access approve ABC123", clipped: false }, reason: "lets somebody write to the agents on this daemon, which an admin alone answers" }));
    expect(card).toContain("asks to use nouride");
    expect(card).toContain("lets somebody write to the agents on this daemon");
    expect(card).toContain("nouride access approve ABC123");
  });
});

test("a command is shown whole, past what a chat has room for, with its own line breaks and nothing beside it", () => {
  const command = `# clean up first\nrm -rf build\n${"bun run build && ".repeat(30)}echo done`;
  const asked: ApprovalRequest = { ...request, tool: "claude-code:Bash", params: { command, description: "Build it again" }, preview: { kind: "command", command: command.slice(0, 300), cwd: "/srv/app", clipped: true }, reason: "Claude Code asks to run this command" };
  const block = (one: ApprovalRequest) => /<pre class="([^"]*)">([\s\S]*?)<\/pre>/.exec(drawn(one));
  const plain = (words = "") => words.replace(/&amp;/g, "&").replace(/&quot;/g, '"');
  expect(plain(block(asked)?.[2])).toBe(command);
  // Its lines stay lines, and a long one is read without moving it sideways.
  expect(block(asked)?.[1]).toContain("whitespace-pre-wrap");
  expect(block(asked)?.[1]).toContain("[overflow-wrap:anywhere]");
  expect(text(drawn(asked))).toContain("in /srv/app");
  // By another CLI's name for it, and as its words.
  expect(plain(block({ ...asked, params: { CommandLine: command } })?.[2])).toBe(command);
  expect(plain(block({ ...asked, params: { command: ["ls", "-la"] } })?.[2])).toBe("ls -la");
});

test("a path wraps wherever the card is narrower than it, in the question and in why it is asked", () => {
  const long = "/srv/nouride/.nouride/workspace/private/nova/README.md";
  const said = (one: ApprovalRequest) => [...drawn(one).matchAll(/<p class="([^"]*)">(.*?)<\/p>/g)].filter((found) => found[2]!.includes(long)).map((found) => found[1]!);
  const why = said({ ...request, tool: "claude-code:Read", params: { file_path: long }, reason: `Claude Code asks to read ${long}: it names nova's private folder` });
  const question = said({ ...request, tool: "folder", params: { path: long }, hardlineClass: "folder", reason: `Nova asks to read ${long}. A yes opens it for good.` });
  expect([why.length, question.length]).toEqual([1, 1]);
  for (const drawnAs of [...why, ...question]) expect(drawnAs).toContain("[overflow-wrap:anywhere]");
});

test("a call of no known shape shows all it says, however long", () => {
  const params = { url: "https://example.com", prompt: "Its title. ".repeat(60).trim() };
  const card = drawn({ ...request, tool: "claude-code:WebFetch", params, preview: { kind: "params", json: JSON.stringify(params).slice(0, 300), clipped: true } });
  expect(text(card)).toContain(params.prompt);
  expect(text(card)).not.toContain("clipped");
});

test("the files an agent asks to read are lines under its question, not the call's JSON, and more than are shown is said", () => {
  const paths = ["/srv/notes/palette.txt", "/srv/notes/kit/address.txt"];
  const asked: ApprovalRequest = { ...request, tool: "read", params: { paths }, preview: { kind: "files", paths, clipped: false }, hardlineClass: "folder", reason: "Nova asks to read /srv/notes and /srv/notes/kit." };
  const card = drawn(asked);
  expect(text(card)).toContain("Nova asks to read /srv/notes and /srv/notes/kit.");
  expect([...card.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map((found) => found[1])).toEqual(paths);
  expect(text(card)).not.toContain('"paths"');
  expect(text(card)).not.toContain("clipped");
  expect(text(drawn({ ...asked, preview: { kind: "files", paths, clipped: true } }))).toContain("… clipped");
});

describe("the words of what an agent asks to do", () => {
  test("a name between backticks is drawn as code, and the sentence keeps no backtick", () => {
    const card = renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(ApprovalCard, { request, onAnswer: () => {}, pending: false })));
    const reason = /<p class="text-sm text-base-content\/70[^"]*">(.*?)<\/p>/.exec(card)?.[1] ?? "";
    expect(text(reason)).toBe('it sends a message with laporan.pdf to the telegram group "Keluarga", outside this conversation');
    expect(reason).toContain('<code class="font-mono text-base-content/70">laporan.pdf</code>');
  });

  test("several names are each code, and a backtick with no partner is left as written", () => {
    const two = renderToStaticMarkup(createElement(Words, { text: "it sends `a.pdf` and `b.csv` off this machine" }));
    expect([...two.matchAll(/<code[^>]*>(.*?)<\/code>/g)].map((found) => found[1])).toEqual(["a.pdf", "b.csv"]);
    expect(text(two)).toBe("it sends a.pdf and b.csv off this machine");

    const lone = renderToStaticMarkup(createElement(Words, { text: "it reads `x.txt`, a 5` turn" }));
    expect(text(lone)).toBe("it reads x.txt, a 5` turn");
    expect([...lone.matchAll(/<code[^>]*>(.*?)<\/code>/g)].map((found) => found[1])).toEqual(["x.txt"]);
  });
});
