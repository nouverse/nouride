/**
 * Files given with a draft (`missions/inputs.ts`): a screenshot sent with "make a mission to fix this" stayed in the
 * chat, and the mission never saw it. Given by ref from the conversation the draft is made in, or uploaded on its page,
 * each is kept in `inputs/` of its own folder, named in `BRIEF.md`, and its pictures go with its first turn as pictures.
 */

import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import type { ToolContext } from "@nouride/shared";
import { MissionGateway } from "@/modules/missions/gateway.ts";
import { briefWithInputs, INPUTS_MAX, keptName } from "@/modules/missions/inputs.ts";
import type { ChatAttachment } from "@/modules/attachments/chat-attachments.store.ts";
import type { GivenFiles } from "@/modules/tools/builtins/mission-given.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { registerMissionRoutes } from "@/modules/web/control/routes/missions.ts";
import { missionsHarness, NO_APPROVALS, STARTERS_CTX } from "./harness.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PDF = new TextEncoder().encode("%PDF-1.7 a spec");
const CHAT = { agentId: "nova", gatewayId: "telegram:nova", chatId: "8142", senderId: "8142", turnId: "turn_9" } as ToolContext;
const ELSEWHERE = { ...CHAT, chatId: "9999" } as ToolContext;

/** This chat's files, as `attachment_read` finds them: scoped to the conversation, so another chat's ref finds none. */
const CHAT_FILES: Record<string, { name: string; mimeType: string; bytes: Uint8Array }> = {
  att_shot: { name: "login bug.png", mimeType: "image/png", bytes: PNG },
  att_spec: { name: "spec.pdf", mimeType: "application/pdf", bytes: PDF },
  att_env: { name: ".env", mimeType: "text/plain", bytes: new TextEncoder().encode("TOKEN=x") },
};
const files: GivenFiles = {
  find: (ctx, ref) => (ctx.chatId === "8142" && CHAT_FILES[ref] ? ({ ref, name: CHAT_FILES[ref]!.name, mimeType: CHAT_FILES[ref]!.mimeType, chatId: ctx.chatId } as ChatAttachment) : null),
  open: async (_ctx, file) => ({ bytes: CHAT_FILES[file.ref]!.bytes }),
  at: async (_ctx, path) => (path === "/work/site" ? { folder: path } : { error: `\`${path}\` does not exist.` }),
};

async function setup() {
  const h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 } });
  const tools = createMissionTools(h.missions, { files });
  const draft = async (attachments: string[], ctx = CHAT) => {
    const said = await tools.chat.execute({ action: "start", title: "The login bug", goal: "Fix the login bug on phones", brief: "The button is cut off on phones.", attachments }, ctx);
    await h.settle();
    return { said, mission: h.missions.recent(10).find((one) => one.title === "The login bug") ?? null };
  };
  return { h, tools, draft };
}

describe("given by ref, with a draft the agent makes", () => {
  test("each is kept in its folder's inputs/, named in its brief, and said to the agent", async () => {
    const { h, draft } = await setup();
    const { said, mission } = await draft(["att_shot", "att_spec"]);
    expect(said.isError).toBe(false);
    expect([...h.given.get(mission!.id)!.keys()]).toEqual(["login bug.png", "spec.pdf"]);
    expect(said.content).toContain("\nGiven: login bug.png, spec.pdf, in its folder's inputs/ and named in its brief.");
    expect(h.briefs.get(mission!.id)).toContain("The button is cut off on phones.\n\n## Files given with the brief\n\nGiven with the brief, in this mission's own folder: open each where the work needs it.\n\n- `inputs/login bug.png`: a picture, 11B\n- `inputs/spec.pdf`: a file, 15B\n");
    // Its brief goes to the chat once, with the draft, though the files were kept just after: seen live sent twice.
    expect(h.briefsSent.filter((one) => one.mission === mission!.id)).toHaveLength(1);
  });

  test("a ref of another conversation, or none there, drafts nothing", async () => {
    const { h, draft } = await setup();
    const { said, mission } = await draft(["att_shot"], ELSEWHERE);
    expect(said.isError).toBe(true);
    expect(said.content).toBe("No mission was drafted or started. `att_shot` does not exist. A file of this conversation is named by its ref, as `attachment_read` lists it.");
    expect(mission).toBeNull();
    expect(h.given.size).toBe(0);
  });

  test("a folder is not a draft's to copy: refused with where it is named instead, and nothing is drafted", async () => {
    const { h, draft } = await setup();
    const { said, mission } = await draft(["att_shot", "/work/site"]);
    expect(said).toMatchObject({ isError: true, content: "No mission was drafted or started. /work/site is a folder, and a draft is given files: name the folder in its `brief`, with what is in it." });
    expect(mission).toBeNull();
    expect(h.given.size).toBe(0);
  });

  test("a name that may hold credentials is not given: the draft is made without it, and why is said", async () => {
    const { h, draft } = await setup();
    const { said, mission } = await draft(["att_env"]);
    expect(said.content).toContain("Its files were not given: .env may hold credentials, so it is not given to a mission: keep it in the secret store");
    expect(h.given.get(mission!.id)?.size ?? 0).toBe(0);
  });

  test("edit gives more, and a brief written anew keeps them named under it", async () => {
    const { h, tools, draft } = await setup();
    const { mission } = await draft(["att_shot"]);
    const more = await tools.chat.execute({ action: "edit", id: mission!.id, attachments: ["att_spec"] }, CHAT);
    expect(more.isError).toBe(false);
    expect([...h.given.get(mission!.id)!.keys()]).toEqual(["login bug.png", "spec.pdf"]);
    // Given later, its brief is sent again with them named: the person reads what changed.
    expect(h.briefsSent.filter((one) => one.mission === mission!.id)).toHaveLength(2);
    await tools.chat.execute({ action: "edit", id: mission!.id, brief: "Read the spec first." }, CHAT);
    await h.settle();
    const brief = h.briefs.get(mission!.id)!;
    expect(brief).toStartWith("Read the spec first.\n\n## Files given with the brief");
    expect(brief.match(/## Files given with the brief/g)).toHaveLength(1);
    expect(brief).toContain("`inputs/spec.pdf`");
  });
});

describe("its only file taken away", () => {
  test("a brief saved with the file still listed no longer names it", async () => {
    const { h, draft } = await setup();
    const { mission } = await draft(["att_shot"]);
    const typed = h.briefs.get(mission!.id)!;
    await h.missions.changeInputs(mission!.id, { drop: "login bug.png" });
    // The box on the page still holds the list as it was.
    await h.missions.edit(mission!.id, { brief: typed }, {});
    await h.settle();
    expect(h.briefs.get(mission!.id)).toBe("The button is cut off on phones.\n");
  });
});

describe("once it starts", () => {
  test("its first turn carries its pictures as pictures, with their bytes; a file that is no picture is by path alone", async () => {
    const { h, draft } = await setup();
    const { mission } = await draft(["att_shot", "att_spec"]);
    h.missions.accept(mission!.id, "Gading");
    await h.settle();
    const first = h.queued.find((one) => one.chatId === mission!.id)!;
    expect(first.attachments?.map((one) => [one.type, one.filename, one.mimeType, one.buffer?.byteLength])).toEqual([["image", "login bug.png", "image/png", PNG.byteLength]]);
    // The mission's gateway hands those bytes to the intake, as a platform hands over a file.
    expect(await new MissionGateway().fetchAttachment(first.attachments![0]!)).toBe(PNG);
  });

  test("its files are fixed: none is added or taken away", async () => {
    const { h, draft } = await setup();
    const { mission } = await draft(["att_shot"]);
    h.missions.accept(mission!.id, "Gading");
    await h.settle();
    expect(await h.missions.changeInputs(mission!.id, { drop: "login bug.png" })).toEqual({ refused: `Mission ${mission!.id.slice(0, 10)} has started: the files it was given are fixed. Tell it about another in its chat.` });
  });
});

describe("what is kept", () => {
  test("a name without a folder or what a file name should not carry; one that leads nowhere is none", () => {
    expect(keptName("../../etc/passwd")).toBe("passwd");
    expect(keptName("C:\\\\shots\\\\a.png")).toBe("a.png");
    expect(keptName("..")).toBeNull();
    expect(keptName("  ")).toBeNull();
  });

  test("the brief's heading written whole where it was, and gone with the last file", () => {
    const once = briefWithInputs("Do it.", [{ name: "a.png", path: "/x/inputs/a.png", size: 2048 }]);
    const twice = briefWithInputs(once, [{ name: "b.csv", path: "/x/inputs/b.csv", size: 10 }]);
    expect(twice).toBe("Do it.\n\n## Files given with the brief\n\nGiven with the brief, in this mission's own folder: open each where the work needs it.\n\n- `inputs/b.csv`: a file, 10B\n");
    expect(briefWithInputs(twice, [])).toBe("Do it.\n");
    // Given none and naming none, it is what was typed.
    expect(briefWithInputs("Do it.", [])).toBe("Do it.");
  });

  test("what a person wrote below the list stays, when a file is added and when the last one is taken away", () => {
    const shot = { name: "a.png", path: "/x/inputs/a.png", size: 2048 };
    const sheet = { name: "b.csv", path: "/x/inputs/b.csv", size: 3 * 1024 * 1024 };
    const typed = `${briefWithInputs("Do it.", [shot])}\nDo not touch the footer.\n\n## Notes\n\n- \`inputs/a.png\`: crop it\n`;
    const both = briefWithInputs(typed, [shot, sheet]);
    expect(both).toContain("- `inputs/b.csv`: a file, 3.0MB\n\nDo not touch the footer.\n\n## Notes\n\n- `inputs/a.png`: crop it\n");
    expect(briefWithInputs(both, [shot, sheet])).toBe(both);
    expect(briefWithInputs(both, [])).toBe("Do it.\n\nDo not touch the footer.\n\n## Notes\n\n- `inputs/a.png`: crop it\n");
  });

  test("a list line a person added words to is kept as they left it, and its file is named once", () => {
    const shot = { name: "a.png", path: "/x/inputs/a.png", size: 2048 };
    const marked = briefWithInputs("Do it.", [shot]).replace("2KB", "2KB, the header one");
    const more = briefWithInputs(marked, [shot, { name: "b.csv", path: "/x/inputs/b.csv", size: 10 }]);
    expect(more).toEndWith("- `inputs/a.png`: a picture, 2KB, the header one\n- `inputs/b.csv`: a file, 10B\n");
    expect(more.match(/inputs\/a\.png/g)).toHaveLength(1);
  });

  test("files of one name are all kept, the later ones under a number, whatever their capitals", async () => {
    const { h, draft } = await setup();
    const { mission } = await draft(["att_shot"]);
    const image = (name: string, size: number) => ({ name, bytes: new Uint8Array(size) });
    await h.missions.changeInputs(mission!.id, { add: [image("image.jpg", 1), image("image.jpg", 2)] });
    await h.missions.changeInputs(mission!.id, { add: [image("Image.jpg", 3)] });
    expect([...h.given.get(mission!.id)!].map(([name, bytes]) => [name, bytes.byteLength])).toEqual([["login bug.png", PNG.byteLength], ["image.jpg", 1], ["image-2.jpg", 2], ["Image-3.jpg", 3]]);
    expect(h.briefs.get(mission!.id)).toContain("`inputs/image-2.jpg`");
  });

  test(`${INPUTS_MAX} at most`, async () => {
    const { h, draft } = await setup();
    const { mission } = await draft(["att_shot"]);
    const many = Array.from({ length: INPUTS_MAX }, (_, at) => ({ name: `f${at}.txt`, bytes: new Uint8Array([1]) }));
    expect(await h.missions.changeInputs(mission!.id, { add: many })).toEqual({ refused: `A mission is given ${INPUTS_MAX} files at most, and this would make ${INPUTS_MAX + 1}. Put the rest in one archive.` });
  });
});

describe("uploaded on its page", () => {
  async function app(role: "operator" | "viewer" = "operator") {
    const h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 } });
    const audits: Record<string, unknown>[] = [];
    const control = new Hono<{ Variables: { principal: unknown } }>();
    control.use("*", async (c, next) => {
      c.set("principal", { kind: "user", actor: role, role, user: { id: `usr_${role}`, username: role, displayName: role } });
      await next();
    });
    registerMissionRoutes(control as never, { ctx: { ...STARTERS_CTX, config: { ...STARTERS_CTX.config, attachments: { maxSizeMb: 1 } } }, missions: h.missions, notes: h.notes, approvals: NO_APPROVALS, audit: { record: (row: Record<string, unknown>) => void audits.push(row) } } as never);
    const upload = async (id: string, names: [string, Uint8Array][]) => {
      const form = new FormData();
      for (const [name, bytes] of names) form.append("files", new File([bytes], name));
      const res = await control.request(`/missions/${id}/inputs`, { method: "POST", body: form });
      await h.settle();
      return { status: res.status, body: (await res.json()) as { inputs?: { name: string; size: number }[]; error?: string } };
    };
    const remove = async (id: string, name: string) => (await control.request(`/missions/${id}/inputs/${encodeURIComponent(name)}`, { method: "DELETE" })).status;
    const detail = async (id: string) => ((await (await control.request(`/missions/${id}`)).json()) as { inputs?: { name: string; size: number }[] }).inputs;
    const started = h.missions.start({ agentId: "nova", goal: "Fix the login bug", startedBy: `usr_${role}`, owner: `web:usr_${role}`, gatewayId: "web:dashboard", chatId: "missions", proposed: true });
    if ("refused" in started) throw new Error(started.refused);
    await h.settle();
    return { h, control, audits, upload, remove, detail, id: started.mission.id };
  }

  test("added, listed on its detail by name and size, and taken away again", async () => {
    const a = await app();
    expect(await a.upload(a.id, [["shot.png", PNG]])).toEqual({ status: 200, body: { inputs: [{ name: "shot.png", size: PNG.byteLength }], note: "1 kept in its folder and named in its brief", plain: "Added. Its brief names them." } as never });
    expect(await a.detail(a.id)).toEqual([{ name: "shot.png", size: PNG.byteLength }]);
    expect(await a.remove(a.id, "shot.png")).toBe(200);
    expect(await a.detail(a.id)).toEqual([]);
    expect(a.audits.map((row) => row.details)).toEqual([{ mission: a.id, added: ["shot.png"] }, { mission: a.id, removed: "shot.png" }]);
  });

  test("saved from the draft's form with a paragraph typed at the end of the brief, which is where one adds to it", async () => {
    const a = await app();
    await a.upload(a.id, [["shot.png", PNG]]);
    const res = await a.control.request(`/missions/${a.id}/edit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ brief: `${a.h.briefs.get(a.id)}\nDo not touch the footer.\n` }) });
    await a.h.settle();
    expect(res.status).toBe(200);
    expect(a.h.briefs.get(a.id)).toEndWith("- `inputs/shot.png`: a picture, 11B\n\nDo not touch the footer.\n");
  });

  test("refused: over the size a chat takes (413), a viewer (403), one it has none of, and once it has started (409)", async () => {
    const a = await app();
    expect((await a.upload(a.id, [["big.bin", new Uint8Array(1024 * 1024 + 1)]])).status).toBe(413);
    expect(await a.remove(a.id, "none.png")).toBe(409);
    a.h.missions.accept(a.id, "op");
    await a.h.settle();
    expect((await a.upload(a.id, [["shot.png", PNG]])).status).toBe(409);
    const v = await app("viewer");
    expect((await v.upload(v.id, [["shot.png", PNG]])).status).toBe(403);
  });
});
