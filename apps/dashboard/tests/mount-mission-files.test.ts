/**
 * Files given with a mission's brief, from its page (`GivenFiles`): the new mission form holds them until the mission
 * is made, gives them to it as a draft and starts it after where Start now was pressed (a started mission's files are
 * fixed); a draft's form gives and takes away at once.
 */

import { afterEach, expect, test } from "bun:test";
import { answer, buttons, dom, enabled, press, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => {
  dom.happyDOM.setViewport({ width: 1024, height: 768 });
});

const ok = (body: unknown) => ({ status: 200, body });
const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };

/** Files picked in a form's hidden file field, as the browser hands them over. */
function pick(host: HTMLElement, names: string[]) {
  const input = host.querySelector('[data-given] input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, "files", { configurable: true, value: names.map((name) => new File(["bytes"], name)) });
  input.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("change", { bubbles: true }));
}
const listed = (host: HTMLElement) => [...host.querySelectorAll("[data-given-file]")].map((row) => row.getAttribute("data-given-file"));

test("a new mission's files: held by the form, given to it as a draft, and Start now starts it after", async () => {
  const made = { status: 201, body: { mission: { ...shown.mission, id: "msn_1", status: "waiting", waitKind: "accept", startedAt: null } } };
  const sent: { path: string; body: unknown }[] = [];
  const seen = { listed: [] as (string | null)[], afterRemove: [] as (string | null)[] };
  await renderPage("/missions", async (host, app) => {
    press(host, "New mission");
    await eventually(() => buttons(host).includes("Save to backlog"), 2_000, "the form");
    type(host.querySelector('textarea[placeholder^="Upgrade the API"]') as HTMLTextAreaElement, "Fix the login bug on phones");
    pick(host, ["login.png", "notes.txt"]);
    await eventually(() => listed(host).length === 2, 2_000, "the files listed");
    seen.listed = listed(host);
    (host.querySelector('[aria-label="Take notes.txt away"]') as HTMLButtonElement).click();
    await eventually(() => listed(host).length === 1, 2_000, "one taken away");
    seen.afterRemove = listed(host);
    const record = recordPosts({ "/missions": made, "/missions/msn_1/inputs": ok({ inputs: [{ name: "login.png", size: 5 }] }), "/missions/msn_1/accept": ok({ mission: { ...shown.mission, id: "msn_1", status: "running" } }) });
    await enabled(host, "Start now");
    press(host, "Start now");
    await eventually(() => app.location() === "/missions/msn_1", 2_000, "the mission's page");
    record.restore();
    sent.push(...record.posts);
  });
  expect(seen.listed).toEqual(["login.png", "notes.txt"]);
  expect(seen.afterRemove).toEqual(["login.png"]);
  expect(sent).toEqual([
    { path: "/missions", body: { agent: "nouva", goal: "Fix the login bug on phones", draft: true } },
    { path: "/missions/msn_1/inputs", body: { files: ["login.png"] } },
    { path: "/missions/msn_1/accept", body: {} },
  ]);
});

test("a draft's form lists what it was given, gives more at once and takes one away, at a phone's width too", async () => {
  dom.happyDOM.setViewport({ width: 390, height: 844 });
  answer({ "/missions/msn_1": ok({ ...shown, mission: { ...shown.mission, status: "waiting", seen: "needs_you", waitKind: "accept", startedAt: null }, inputs: [{ name: "login.png", size: 2048 }] }) });
  const seen = { listed: [] as (string | null)[], posted: [] as unknown[], deleted: [] as string[], tall: false };
  const spy = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    const url = String(typeof input === "string" ? input : (input as Request).url);
    if (init?.method === "DELETE") {
      seen.deleted.push(new URL(url, "http://localhost").pathname.replace(/^\/api\/control/, ""));
      return Promise.resolve(new Response(JSON.stringify({ inputs: [] }), { status: 200, headers: { "content-type": "application/json" } }));
    }
    return (spy as typeof fetch)(input as RequestInfo, init);
  }) as typeof fetch;
  try {
    await renderPage("/missions/msn_1", async (host) => {
      await eventually(() => buttons(host).includes("Change the draft"), 2_000, "the draft's card");
      press(host, "Change the draft");
      await eventually(() => listed(host).length === 1, 2_000, "its files");
      seen.listed = listed(host);
      seen.tall = (host.querySelector("[data-given] button") as HTMLButtonElement).className.includes("min-h-11");
      const record = recordPosts({ "/missions/msn_1/inputs": ok({ inputs: [{ name: "login.png", size: 2048 }, { name: "spec.pdf", size: 9 }] }) });
      pick(host, ["spec.pdf"]);
      await eventually(() => record.posts.length > 0, 2_000, "the upload");
      record.restore();
      seen.posted = record.posts;
      (host.querySelector('[aria-label="Take login.png away"]') as HTMLButtonElement).click();
      await eventually(() => seen.deleted.length > 0, 2_000, "taken away");
    });
  } finally {
    globalThis.fetch = spy;
  }
  expect(seen.listed).toEqual(["login.png"]);
  expect(seen.tall).toBe(true);
  expect(seen.posted).toEqual([{ path: "/missions/msn_1/inputs", body: { files: ["spec.pdf"] } }]);
  expect(seen.deleted).toEqual(["/missions/msn_1/inputs/login.png"]);
});

const draft = { ...shown.mission, status: "waiting", seen: "needs_you", waitKind: "accept", startedAt: null, goal: "The goal", updatedAt: 10 };
const draftPage = (mission: Record<string, unknown>, brief: string, inputs: { name: string; size: number }[] = []) => ({ "/missions/msn_1": ok({ ...shown, mission, brief, inputs }) });
const form = (host: HTMLElement) => host.querySelector<HTMLElement>('[aria-label="Change the draft"] form')!;
/** The draft form's name field, goal and brief, in the order they stand. */
const written = (host: HTMLElement) => [form(host).querySelector("input")!, ...[...form(host).querySelectorAll("textarea")].slice(0, 2)] as [HTMLInputElement, HTMLTextAreaElement, HTMLTextAreaElement];

async function change(host: HTMLElement) {
  await eventually(() => buttons(host).includes("Change the draft"), 2_000, "the draft's card");
  press(host, "Change the draft");
  await eventually(() => form(host) !== null, 2_000, "its form");
}

async function save(host: HTMLElement) {
  const record = recordPosts({ "/missions/msn_1/edit": ok({ mission: draft, changed: ["goal"] }) });
  await enabled(host, "Save the draft");
  press(host, "Save the draft");
  await eventually(() => record.posts.length > 0, 2_000, "saved");
  record.restore();
  return record.posts[0]!.body;
}

test("a brief rewritten under the draft's form, by a file taken away, is shown and not sent back with another field", async () => {
  const named = "Do it.\n\n## Files given with the brief\n\n- `inputs/a.csv`: a file, 1 kB\n";
  answer(draftPage(draft, named, [{ name: "a.csv", size: 1000 }]));
  let brief = "";
  let said = "";
  let sent: unknown;
  await renderPage("/missions/msn_1", async (host, app) => {
    await change(host);
    // The daemon rewrites the brief without the file; the mission's own record is not touched.
    answer(draftPage(draft, "Do it.\n"));
    await app.queryClient.invalidateQueries({ queryKey: ["missions"] });
    await eventually(() => listed(host).length === 0, 2_000, "gone");
    brief = written(host)[2].value;
    said = form(host).textContent ?? "";
    type(written(host)[1], "A new goal");
    sent = await save(host);
  });
  expect(brief).toBe("Do it.\n");
  expect(said).toContain("Nothing changed yet.");
  expect(sent).toEqual({ goal: "A new goal" });
});

test("a draft changed elsewhere while its form is open keeps what was typed and takes the rest", async () => {
  answer(draftPage(draft, "Do it.\n"));
  const seen: string[] = [];
  let sent: unknown;
  await renderPage("/missions/msn_1", async (host, app) => {
    await change(host);
    type(written(host)[2], "Do it, and a long paragraph just written.");
    answer(draftPage({ ...draft, updatedAt: 11, title: "Renamed by the agent", goal: "The agent's goal" }, "Do it.\n"));
    await app.queryClient.invalidateQueries({ queryKey: ["missions"] });
    await eventually(() => written(host)[0].value === "Renamed by the agent", 2_000, "the newer name");
    seen.push(written(host)[1].value, written(host)[2].value);
    sent = await save(host);
  });
  expect(seen).toEqual(["The agent's goal", "Do it, and a long paragraph just written."]);
  expect(sent).toEqual({ brief: "Do it, and a long paragraph just written." });
});

/** A new mission with one file, sent by the button named, over a server that answers as `routes` say. */
async function refused(label: "Save to backlog" | "Start now", routes: Record<string, { status: number; body: unknown }>) {
  const made = { status: 201, body: { mission: { ...draft, id: "msn_1" } } };
  const record = recordPosts({ "/missions": made, ...routes });
  let at = "";
  let said = "";
  await renderPage("/missions", async (host, app) => {
    press(host, "New mission");
    await eventually(() => buttons(host).includes("Save to backlog"), 2_000, "the form");
    type(host.querySelector('textarea[placeholder^="Upgrade the API"]') as HTMLTextAreaElement, "Sum the file up");
    pick(host, ["big.bin"]);
    await enabled(host, label);
    press(host, label);
    await eventually(() => host.ownerDocument.body.textContent!.includes("Saved as a draft, not started"), 2_000, "said");
    await eventually(() => app.location() === "/missions/msn_1", 2_000, "the draft's page");
    said = host.ownerDocument.body.textContent ?? "";
    at = app.location();
  });
  record.restore();
  return { at, said, posted: record.posts.map((post) => post.path) };
}

test("a new mission whose file is refused closes onto its draft and says which file and why", async () => {
  const seen = await refused("Save to backlog", { "/missions/msn_1/inputs": { status: 413, body: { error: "too large", plain: "big.bin is too large: 20 MB at most." } } });
  expect(seen.said).toContain("Not added: big.bin. big.bin is too large: 20 MB at most.");
  expect(seen.posted).toEqual(["/missions", "/missions/msn_1/inputs"]);
});

test("and so does one that could not be started once its files were in, with nothing said of the files", async () => {
  const seen = await refused("Start now", { "/missions/msn_1/inputs": ok({ inputs: [] }), "/missions/msn_1/accept": { status: 409, body: { error: "no room", plain: "There is no room for it to start." } } });
  expect(seen.said).toContain("There is no room for it to start.");
  expect(seen.said).not.toContain("Not added");
  expect(seen.posted).toEqual(["/missions", "/missions/msn_1/inputs", "/missions/msn_1/accept"]);
});
