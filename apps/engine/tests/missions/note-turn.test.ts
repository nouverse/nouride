/**
 * What a person's note brings, all the way into a mission's turn: a picture is shown to the agent as a picture, and
 * everything is named by a path it can open, whether the note comes while the agent works, before its turn starts, with
 * an answer or with a go-on; on a model, on a coding CLI that takes a message while it works, and on one that does not.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GivenToNote } from "@/modules/missions/note-keeping.ts";
import { tempDir } from "../helpers.ts";
import { eventually } from "../wait.ts";
import { stderrSaid } from "../external-agents/fixtures/stderr.ts";
import { missionBench, type MissionBenchOptions } from "./turn-bench.ts";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const picture = (name = "screen.png") => ({ name, bytes: new Uint8Array(Buffer.from(PNG, "base64")) });
const GADING = { name: "Gading" };

const PLAN = { toolCalls: [{ id: "p1", name: "notes", args: { steps: [{ text: "the gallery", state: "done" }, { text: "the rest", state: "active" }] } }] };
const DONE = { toolCalls: [{ id: "d1", name: "mission", args: { action: "done", summary: "Both are in.", report: "Both built." } }] };

const benches: Awaited<ReturnType<typeof missionBench>>[] = [];
afterEach(async () => {
  for (const bench of benches.splice(0)) await bench.dispose();
});

async function daemon(options: MissionBenchOptions) {
  const d = await missionBench(options);
  benches.push(d);
  const tell = (id: string, words: string, given: readonly GivenToNote[]) => d.missions().bringing(id, given, (came) => d.missions().tell(id, words, GADING, came));
  return { ...d, tell };
}

/** Held until let go: what a scripted model waits on while the person writes. */
function hold() {
  let go!: () => void;
  const held = new Promise<void>((resolve) => void (go = resolve));
  return { held, go };
}

type Part = { type: string; text?: string; image_url?: { url: string } };
/** What a request handed the model besides its own answers: the words, and the pictures. A mission's turn starts afresh, so it is that turn's alone. */
function handed(request: { messages: { role: string; content: string | Part[] }[] }) {
  const parts = request.messages.filter((message) => message.role === "user").flatMap(({ content }): Part[] => (typeof content === "string" ? [{ type: "text", text: content }] : content));
  return { words: parts.map((part) => part.text ?? "").join("\n"), pictures: parts.flatMap((part) => (part.image_url ? [part.image_url.url] : [])) };
}

describe("a note with files, for a mission on a model", () => {
  test("told while its turn works: in the model's next request, the picture as a picture and each thing by a path that opens", async () => {
    const shop = join(tempDir("note-shop"), "shop");
    mkdirSync(shop);
    const first = hold();
    const d = await daemon({ turns: [PLAN, DONE], opens: [shop], before: async (request) => (request === 1 ? await first.held : undefined) });
    const id = d.start();
    await eventually(() => d.missions().get(id)?.status === "running", 6_000, "the turn at work");
    const said = await d.tell(id, "Do it as in this picture, with these totals.", [picture(), { name: "totals.csv", bytes: new TextEncoder().encode("a,1\n") }, { folder: shop }]);
    expect(said).toMatchObject({ where: "next_step", said: `Told. It reads this before its next step. With it: screen.png, totals.csv, ${shop}.` });
    first.go();
    await eventually(() => d.missions().get(id)?.status === "done", 6_000, "the mission done");

    const { words, pictures } = handed(d.bench.requests[1]);
    expect(words).toContain("Gading told this mission while you were working");
    expect(words).toContain("Do it as in this picture, with these totals.");
    expect(pictures).toEqual([`data:image/png;base64,${PNG}`]);
    // Said to be this message's own: an "earlier" one is a picture the agent is told not to answer.
    expect(words).toMatch(/\[New picture, sent at \d\d:\d\d with the message you are answering:\]/);
    expect(words).not.toContain("[Earlier picture");
    const [image, file, folder] = d.missions().get(id)!.told[0]!.files!;
    expect(words).toContain(`With it: ${image!.path} (a picture)\nWith it: ${file!.path}\nWith it: ${shop} (a folder)`);
    // Copies of the mission's own, to be opened again in any turn; the folder is where it was.
    expect(readFileSync(image!.path).toString("base64")).toBe(PNG);
    expect(readFileSync(file!.path, "utf8")).toBe("a,1\n");
    expect(folder).toEqual({ name: "shop", path: shop, kind: "folder" });
    expect(d.missions().get(id)!.told[0]).toMatchObject({ read: 1 });
  });

  test("told while the agent opens a picture of its own: both are pictures in the next request, the person's after their words", async () => {
    const mine = Buffer.concat([Buffer.from(PNG, "base64").subarray(0, 8), Buffer.from("the agent's own")]);
    const first = hold();
    const read = { path: "" };
    const d = await daemon({ turns: [{ toolCalls: [{ id: "r1", name: "read", args: read }] }, DONE], before: async (request) => (request === 1 ? await first.held : undefined) });
    read.path = join(d.own, "before.png");
    writeFileSync(read.path, mine);
    const id = d.start();
    await eventually(() => d.missions().get(id)?.status === "running", 6_000, "the turn at work");
    await d.tell(id, "Do it as in this picture.", [picture()]);
    first.go();
    await eventually(() => d.missions().get(id)?.status === "done", 6_000, "the mission done");
    expect(handed(d.bench.requests[1]).pictures).toEqual([`data:image/png;base64,${mine.toString("base64")}`, `data:image/png;base64,${PNG}`]);
    const joined = JSON.stringify(d.bench.requests[1]);
    expect(joined.indexOf("Do it as in this picture.")).toBeLessThan(joined.indexOf(PNG));
  });

  test("where the daemon shows its models no pictures, the note is its words and the paths", async () => {
    const first = hold();
    const d = await daemon({ turns: [PLAN, DONE], config: { media: { read_images: false } }, before: async (request) => (request === 1 ? await first.held : undefined) });
    const id = d.start();
    await eventually(() => d.missions().get(id)?.status === "running", 6_000, "the turn at work");
    await d.tell(id, "Do it as in this picture.", [picture()]);
    first.go();
    await eventually(() => d.missions().get(id)?.status === "done", 6_000, "the mission done");
    const { words, pictures } = handed(d.bench.requests[1]);
    expect(pictures).toEqual([]);
    expect(words).toContain(`With it: ${d.missions().get(id)!.told[0]!.files![0]!.path} (a picture)`);
  });

  test("kept for a turn that starts: the answer's picture and the note's are with its page, and the turn after has neither", async () => {
    const ask = { toolCalls: [{ id: "a1", name: "mission", args: { action: "ask", question: "Which colour?" } }] };
    const d = await daemon({ turns: [ask, PLAN, { text: "Coloured." }, PLAN, DONE] });
    const id = d.start();
    await eventually(() => d.missions().get(id)?.status === "waiting", 6_000, "the mission waiting for the answer");
    expect(await d.tell(id, "The border as here.", [picture("border.png")])).toMatchObject({ where: "answer" });
    const answered = await d.missions().bringing(id, [picture("colour.png")], (came) => d.missions().answer(id, "This one.", GADING, came));
    expect(answered).not.toHaveProperty("refused");
    await eventually(() => d.missions().get(id)?.status === "done", 8_000, "the mission done");

    const [note] = d.missions().get(id)!.told;
    const [answer] = d.missions().get(id)!.answers;
    const started = handed(d.bench.requests[1]);
    expect(started.pictures).toEqual([`data:image/png;base64,${PNG}`, `data:image/png;base64,${PNG}`]);
    expect(started.words).toContain(`With it: ${note!.files![0]!.path} (a picture)`);
    expect(started.words).toContain(`With it: ${answer!.files![0]!.path} (a picture)`);
    expect(started.words.match(/\[New picture, sent at/g)).toHaveLength(2);
    expect(started.words).not.toContain("[Earlier picture");
    expect([note!.read, answer!.read]).toEqual([2, 2]);
    // Read once: the turn after starts from its page alone, which still says where the picture is.
    const after = handed(d.bench.requests[3]);
    expect(after.pictures).toEqual([]);
  });

  test("with a go-on: the turn it starts is shown the picture", async () => {
    const first = hold();
    const d = await daemon({ turns: [PLAN, { text: "Stopped here." }, PLAN, DONE], before: async (request) => (request === 1 ? await first.held : undefined) });
    const id = d.start();
    await eventually(() => d.missions().get(id)?.status === "running", 6_000, "the turn at work");
    expect(d.missions().pause(id, "Gading")).not.toHaveProperty("refused");
    first.go();
    await eventually(() => d.missions().get(id)?.waitKind === "paused", 6_000, "the mission paused");
    await d.bench.pipeline.idle();
    const before = d.bench.requests.length;
    const on = await d.missions().bringing(id, [picture()], (came) => d.missions().continueMission(id, GADING, { note: "Finish it like this.", ...came }));
    expect(on).toMatchObject({ said: expect.stringContaining("goes on. With it: screen.png.") });
    await eventually(() => d.bench.requests.length > before, 6_000, "its next turn");
    const { words, pictures } = handed(d.bench.requests[before]);
    expect(pictures).toEqual([`data:image/png;base64,${PNG}`]);
    expect(words).toContain("Finish it like this.");
  });
});

describe("a note with files, for a mission on a coding CLI", () => {
  const AT_WORK = { FAKE_MODE: "steer", FAKE_STEER: "injected", FAKE_STEER_WAIT_MS: "1500" };
  const PICTURE = `image/png:${PNG}`;

  /** A mission at work on the fake CLI, told to do it as in a picture: where that went, and what the CLI was handed. */
  async function toldACli(env: Record<string, string>) {
    const d = await daemon({ cli: { ...AT_WORK, ...env } });
    const id = d.start();
    const cli = await d.cli();
    await eventually(() => d.bench.turns.forChat("web:mission", id).some((turn) => turn.status === "running"), 10_000, "the CLI's turn");
    const said = await d.tell(id, "Do it as in this picture.", [picture()]);
    return { d, id, said, path: d.missions().get(id)!.told[0]!.files![0]!.path, lines: (starts: string, want: number) => stderrSaid(cli, (line) => line.startsWith(starts), want) };
  }

  test("one that takes a message while it works is handed the picture in the prompt it is on", async () => {
    const t = await toldACli({ FAKE_TAKES: JSON.stringify({ image: true }) });
    expect(t.said).toMatchObject({ where: "into_cli" });
    expect(await t.lines("picture:", 1)).toEqual([`picture:steer:${PICTURE}`]);
    expect(await t.lines("With it:", 1)).toEqual([`With it: ${t.path} (a picture)`]);
  }, 20_000);

  test("one that takes no pictures is told where it is, and handed none", async () => {
    const t = await toldACli({});
    expect(await t.lines("With it:", 1)).toEqual([`With it: ${t.path} (a picture)`]);
    expect(await t.lines("picture:", 0)).toEqual([]);
    expect(readFileSync(t.path).toString("base64")).toBe(PNG);
  }, 20_000);

  test("one that takes nothing while it works is handed it in the prompt that follows", async () => {
    const t = await toldACli({ FAKE_STEER_OFFER: "no", FAKE_TAKES: JSON.stringify({ image: true }) });
    expect(t.said).toMatchObject({ where: "after_prompt", said: "Told. Its coding CLI reads this once the prompt it is working on ends. With it: screen.png." });
    expect(await t.lines("picture:", 1)).toEqual([`picture:prompt:${PICTURE}`]);
    await eventually(() => t.d.missions().get(t.id)!.told[0]!.read === 1, 6_000, "the note read in that turn");
    expect(await t.lines("steer:", 0)).toEqual([]);
  }, 20_000);

  test("one whose turn starts with it is handed it in that turn's first prompt", async () => {
    const d = await daemon({ cli: { ...AT_WORK, FAKE_STEER_WAIT_MS: "200", FAKE_TAKES: JSON.stringify({ image: true }) } });
    const id = d.start();
    const cli = await d.cli();
    expect(d.missions().pause(id, "Gading")).not.toHaveProperty("refused");
    await eventually(() => d.missions().get(id)?.waitKind === "paused", 10_000, "the mission paused");
    await d.bench.pipeline.idle();
    const on = await d.missions().bringing(id, [picture()], (came) => d.missions().continueMission(id, GADING, { note: "Finish it like this.", ...came }));
    expect(on).not.toHaveProperty("refused");
    expect(await stderrSaid(cli, (line) => line.startsWith("picture:"), 1)).toEqual([`picture:prompt:${PICTURE}`]);
  }, 20_000);
});
