/**
 * What a mission hands back (`done` and `fail`'s `files`, each `{ path, send }`): every file is on its page, and only
 * those its agent marked reach its chat, as the person asked. A mission told to screenshot its work named paths nobody
 * could open, since only what was sent was shown anywhere; and evidence once went to a group nobody meant it for.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ToolContext } from "@nouride/shared";
import { albumAndRest, captionOf, isPicture, SENT_MAX } from "@/modules/missions/results.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { missionsHarness } from "./harness.ts";

const dir = mkdtempSync(join(tmpdir(), "nouride-files-out-"));
const outside = mkdtempSync(join(tmpdir(), "nouride-files-outside-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});
const PAGE = "https://box.example/dashboard/missions/m";
const inside = (missionId: string): ToolContext => ({ agentId: "nova", sessionId: "s", chatId: missionId, gateway: "web", gatewayId: "web:mission", senderId: "8142", chatType: "dm", workspaceDir: dir, agentDir: dir, workspaceRoots: [dir], signal: new AbortController().signal }) as ToolContext;

/** A mission working in `folder`, with these files in it, and its tool's `done` and `fail`; `opens`, its page opens from its chat. */
async function mission(folder: string, names: string[], opens = true) {
  mkdirSync(folder, { recursive: true });
  for (const name of names) writeFileSync(join(folder, name), name);
  const h = await missionsHarness({ pageOf: () => (opens ? { link: PAGE } : null) });
  const started = await h.start("fix the login page", { workdir: folder, checks: ["true"] });
  const { inside: tool } = createMissionTools(h.missions);
  const done = async (files: unknown, report = "Fixed it.") => {
    let said!: Awaited<ReturnType<typeof tool.execute>>;
    // Said while its turn runs, as an agent says it; acted on as that turn ends.
    let claimed: Promise<unknown> = Promise.resolve();
    h.turn(h.store.get(started.id)!, {}, () => void (claimed = tool.execute({ action: "done", summary: "Fixed.", report, files }, inside(started.id)).then((answer) => (said = answer))));
    await claimed;
    await h.settle();
    return said;
  };
  const fail = async (files: unknown) => {
    let said!: Awaited<ReturnType<typeof tool.execute>>;
    let claimed: Promise<unknown> = Promise.resolve();
    h.turn(h.store.get(started.id)!, {}, () => void (claimed = tool.execute({ action: "fail", reason: "the server is down", report: "Tried twice.", files }, inside(started.id)).then((answer) => (said = answer))));
    await claimed;
    await h.settle();
    return said;
  };
  return { h, id: started.id, done, fail, at: (name: string) => join(folder, name) };
}

describe("done", () => {
  test("four files, one marked: all four are kept for its page, and that one alone reaches the chat", async () => {
    const m = await mission(join(dir, "four"), ["before.png", "after.png", "check.log", "result.pdf"]);
    const said = await m.done([{ path: "before.png" }, { path: "after.png" }, { path: "check.log", send: false }, { path: "result.pdf", send: true }]);
    expect(said.isError).toBeFalsy();
    expect(m.h.store.get(m.id)!.files).toEqual([
      { path: m.at("before.png"), send: false },
      { path: m.at("after.png"), send: false },
      { path: m.at("check.log"), send: false },
      { path: m.at("result.pdf"), send: true },
    ]);
    expect(m.h.delivered).toEqual([m.at("result.pdf")]);
  });

  test("nothing marked: none is sent, and one line says how many are on its page, where the notice does not open it", async () => {
    const typed = await mission(join(dir, "none"), ["a.png", "b.png", "c.png"], false);
    await typed.done([{ path: "a.png" }, { path: "b.png" }, { path: "c.png" }]);
    expect(typed.h.delivered).toEqual([]);
    expect(typed.h.told.at(-1)!.text).toBe("3 files on the mission's page");
    // Under a notice that opens the page, that line sends nobody anywhere they are not one press from.
    const opens = await mission(join(dir, "none-opens"), ["a.png"]);
    await opens.done([{ path: "a.png" }]);
    expect(opens.h.told.map((one) => one.text).join("\n")).not.toContain("on the mission's page");
    expect(opens.h.told.at(-1)).toMatchObject({ link: PAGE, card: { mark: "done" } });
  });

  test("each sent with the words its report draws it with, else its name", async () => {
    const m = await mission(join(dir, "captions"), ["before.png", "after.png", "table.csv"]);
    await m.done([{ path: "before.png", send: true }, { path: "after.png", send: true }, { path: "table.csv", send: true }], "## Evidence\n![Before: the button cut off](before.png)\n![After: phone, dark](./after.png)");
    expect(m.h.delivered).toEqual([m.at("before.png"), m.at("after.png"), m.at("table.csv")]);
    expect(m.h.captions).toEqual(["Before: the button cut off", "After: phone, dark", "table.csv"]);
  });

  test(`past ${SENT_MAX} marked, the rest are named, and said to be on its page`, async () => {
    const names = Array.from({ length: SENT_MAX + 2 }, (_, at) => `shot-${String(at + 1).padStart(2, "0")}.png`);
    const m = await mission(join(dir, "many"), names);
    await m.done(names.map((path) => ({ path, send: true })));
    expect(m.h.delivered).toHaveLength(SENT_MAX);
    expect(m.h.told.at(-1)!.text).toBe("Not sent as files: shot-11.png, shot-12.png. They are on the mission's page.");
  });

  test("a name that may hold credentials is never sent, marked or not, and is kept for the page by name", async () => {
    const m = await mission(join(dir, "held"), [".env", "notes.md"]);
    await m.done([{ path: ".env", send: true }, { path: "notes.md", send: true }]);
    expect(m.h.delivered).toEqual([m.at("notes.md")]);
    expect(m.h.store.get(m.id)!.files.map((file) => file.path)).toEqual([m.at(".env"), m.at("notes.md")]);
  });

  test("refused, while its agent can name it right: outside its folder, through a link out of it, a list of names, past fifty", async () => {
    const m = await mission(join(dir, "refused"), ["ok.png"]);
    writeFileSync(join(outside, "secret.txt"), "x");
    symlinkSync(join(outside, "secret.txt"), join(dir, "refused", "link.txt"));
    expect((await m.done([{ path: join(outside, "secret.txt"), send: true }])).content).toContain("is not inside the mission's folder");
    expect((await m.done([{ path: "link.txt", send: true }])).content).toContain("is not inside the mission's folder");
    expect((await m.done(["ok.png"])).content).toBe("Each of `files` is `{ path, send }`: `path` inside the mission's folder, `send: true` to send it to the person's chat too.");
    expect((await m.done(Array.from({ length: 51 }, () => ({ path: "ok.png" })))).content).toContain("a mission hands back 50 at most");
    expect(m.h.store.get(m.id)!.status).toBe("running");
  });
});

describe("fail", () => {
  test("hands files back too: kept for its page, and the marked one sent after its notice", async () => {
    const m = await mission(join(dir, "failed"), ["error.png", "trace.log"]);
    await m.fail([{ path: "error.png", send: true }, { path: "trace.log" }]);
    const ended = m.h.store.get(m.id)!;
    expect(ended.status).toBe("failed");
    expect(ended.files).toEqual([{ path: m.at("error.png"), send: true }, { path: m.at("trace.log"), send: false }]);
    expect(m.h.delivered).toEqual([m.at("error.png")]);
  });
});

test("a picture is told by its ending; a caption matches the report's path or its name alone", () => {
  expect(["a.PNG", "b.jpeg", "c.webp", "d.gif", "e.jpg"].every(isPicture)).toBe(true);
  expect(["a.svg", "b.pdf", "c.png.txt"].some(isPicture)).toBe(false);
  expect(captionOf("![The chart](out/chart.png)", "/m/out/chart.png")).toBe("The chart");
  expect(captionOf("![](chart.png)", "/m/chart.png")).toBe("chart.png");
  expect(captionOf(null, "/m/chart.png")).toBe("chart.png");
});

test("its pictures go as one album where there are two or more; every other file alone, in its order", () => {
  const files = [{ path: "/m/a.png" }, { path: "/m/report.pdf" }, { path: "/m/b.jpg" }, { path: "/m/c.csv" }];
  expect(albumAndRest(files)).toEqual({ album: [{ path: "/m/a.png" }, { path: "/m/b.jpg" }], alone: [{ path: "/m/report.pdf" }, { path: "/m/c.csv" }] });
  // One picture is no album: it goes alone, with its own caption.
  expect(albumAndRest([{ path: "/m/a.png" }, { path: "/m/c.csv" }])).toEqual({ album: [], alone: [{ path: "/m/a.png" }, { path: "/m/c.csv" }] });
});
