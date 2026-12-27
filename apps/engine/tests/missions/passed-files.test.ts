/**
 * What an agent sends along with a person's note or answer (`tools/builtins/mission-given.ts`): files of the chat it
 * answers by their ref, files and folders of its own by their path, each read and checked as `send` reads one. A call
 * that names one it cannot give says nothing to the mission at all.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ToolContext } from "@nouride/shared";
import type { ChatAttachment } from "@/modules/attachments/chat-attachments.store.ts";
import { questionId } from "@/modules/missions/types.ts";
import { pathToGive } from "@/modules/tools/builtins/mission-given.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { tempDir } from "../helpers.ts";
import { missionsHarness } from "./harness.ts";

const DM = { gatewayId: "telegram:nova", chatId: "8142", senderId: "8142" };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
/** A credential of the agent's, and one of the daemon's own. */
const HELD = { agent: "Zq9xW2vB7nM4kL8p-agent", daemon: "Rt5yU8iO3pA6sD1f-daemon" };

/** The sending agent's workspace with a few files in it, somebody else's beside it, and the chat's one picture. */
async function chat() {
  const root = tempDir("passed-files");
  const workspace = join(root, "nova");
  const theirs = join(root, "nash");
  for (const dir of [join(workspace, "shop"), theirs]) mkdirSync(dir, { recursive: true });
  const put = (name: string, words: string) => (writeFileSync(join(workspace, name), words), join(workspace, name));
  writeFileSync(join(theirs, "diary.txt"), "not nova's to read\n");
  const kept = new Map<string, { name: string; bytes: Uint8Array }[]>();
  const h = await missionsHarness({
    settings: { perAgent: 9, maxRunning: 9 },
    ports: {
      keepNoteFile: async (_mission, note, name, bytes) => (kept.set(note, [...(kept.get(note) ?? []), { name, bytes }]), `/kept/${name}`),
      dropNote: async (_mission, note) => void kept.delete(note),
      opensFolder: async () => true,
    },
  });
  const audited: { action: string; details?: Record<string, unknown> }[] = [];
  const tools = createMissionTools(h.missions, {
    speaker: () => ({ name: "Gading", admin: false }),
    mayNot: () => null,
    audit: { record: (entry: (typeof audited)[number]) => void audited.push(entry) } as never,
    files: {
      find: (ctx, ref) => (ctx.chatId === "8142" && (ref === "att_shot" || ref === "att_gone") ? ({ ref, name: ref === "att_shot" ? "login bug.png" : "old.png", mimeType: "image/png", chatId: ctx.chatId } as ChatAttachment) : null),
      open: async (_ctx, file) => (file.ref === "att_shot" ? { bytes: PNG } : { error: "the platform no longer has it" }),
      at: (ctx, path) => pathToGive(path, ctx, { maxBytes: 64, childEnv: () => ({ GH_TOKEN: HELD.agent }), daemonValues: () => ({ nougate: HELD.daemon }) }),
    },
  });
  const ctx = { agentId: "nova", ...DM, workspaceDir: workspace, workspaceRoots: [workspace] } as unknown as ToolContext;
  const call = async (args: Record<string, unknown>, extra: Partial<ToolContext> = {}) => await tools.chat.execute(args, { ...ctx, ...extra });
  return { h, workspace, theirs, put, call, audited, kept: () => [...kept.values()] };
}

describe("a note an agent sends, with files", () => {
  test("a file of this chat by its ref, one of the agent's own by its path, and a folder: all on the person's note", async () => {
    const c = await chat();
    const mission = await c.h.start();
    c.put("totals.csv", "a,1\n");
    const sent = await c.call({ action: "tell", id: mission.id, text: "Move the login button as in the picture.", attachments: ["att_shot", "totals.csv", join(c.workspace, "shop")] });
    expect(sent).toMatchObject({ isError: false, content: expect.stringContaining(`With it: login bug.png, totals.csv, ${c.workspace}/shop. It is on the mission as Gading's note. Say in the chat what you sent.`) });
    const [note] = c.h.store.get(mission.id)!.told;
    expect(note).toMatchObject({ by: "Gading", via: "nova", text: "Move the login button as in the picture." });
    expect(note!.files).toEqual([
      { name: "login bug.png", path: "/kept/login bug.png", kind: "picture", size: 11 },
      { name: "totals.csv", path: "/kept/totals.csv", kind: "file", size: 4 },
      { name: "shop", path: join(c.workspace, "shop"), kind: "folder" },
    ]);
    expect(c.kept().flat().map((one) => [one.name, new TextDecoder().decode(one.bytes)])).toEqual([["login bug.png", new TextDecoder().decode(PNG)], ["totals.csv", "a,1\n"]]);
    expect(c.audited).toMatchObject([{ action: "mission_tell", details: { mission: mission.id, via: "agent nova", files: 3 } }]);
  });

  test("a person's answer passed on carries them too, and so does the agent's own", async () => {
    for (const whose of ["person", "own"]) {
      const c = await chat();
      const mission = await c.h.start();
      c.h.turn(mission, {}, () => c.h.missions.ask(mission.id, { question: "Which layout?" }));
      await c.h.settle();
      const asked = c.h.store.get(mission.id)!.answers.at(-1)!;
      const sent = await c.call({ action: "answer", id: mission.id, text: "This one.", question_id: questionId(asked), whose, attachments: ["att_shot"] });
      expect([whose, sent.isError]).toEqual([whose, false]);
      expect(c.h.store.get(mission.id)!.answers.at(-1)).toMatchObject({ answer: "This one.", files: [{ name: "login bug.png", kind: "picture" }] });
    }
  });
});

describe("one it cannot give: why is said, and the mission is told nothing", () => {
  test("each thing `send` would refuse, a link, a file of another chat and one that is gone", async () => {
    const c = await chat();
    const mission = await c.h.start();
    c.put("empty.txt", "");
    c.put("long.txt", "x".repeat(65));
    c.put(".netrc", "machine example.test login a password b\n");
    c.put("deploy.sh", `export GH_TOKEN=${HELD.agent}\n`);
    c.put("gate.txt", `${HELD.daemon}\n`);
    symlinkSync(join(c.theirs, "diary.txt"), join(c.workspace, "diary.txt"));
    const cases: [string, string][] = [
      [join(c.theirs, "diary.txt"), "is outside the directories you may use"],
      ["diary.txt", "is outside the directories you may use"],
      ["nothing.txt", "`nothing.txt` does not exist. A file of this conversation is named by its ref, as `attachment_read` lists it."],
      [join(c.workspace, "nothing.txt"), "does not exist."],
      ["empty.txt", "`empty.txt` is empty, so there is nothing to give."],
      ["long.txt", "`long.txt` is over the 64B limit for this install. Name the folder it is in instead, or give an excerpt."],
      [".netrc", "`.netrc` holds credentials, so it is not given to a mission."],
      ["deploy.sh", "`deploy.sh` contains the value of a credential, so it is not given to a mission."],
      ["gate.txt", "`gate.txt` contains the value of a credential, so it is not given to a mission."],
      ["https://example.test/plan.png", "https://example.test/plan.png is a link: write it in the text, not in `attachments`."],
      ["att_gone", "old.png could not be read: the platform no longer has it"],
    ];
    for (const [named, why] of cases) {
      // Beside one that can be given: it does not go without the other.
      const refused = await c.call({ action: "tell", id: mission.id, text: "Do it as here.", attachments: ["att_shot", named] });
      expect([named, refused.isError, refused.content]).toEqual([named, true, expect.stringContaining(why)]);
      expect(refused.content).not.toContain(HELD.agent);
      expect(refused.content).not.toContain(HELD.daemon);
    }
    // A ref of this chat's is no ref in another.
    expect(await c.call({ action: "tell", id: mission.id, text: "Do it as here.", attachments: ["att_shot"] }, { chatId: "9999" })).toMatchObject({ isError: true });
    expect(c.h.store.get(mission.id)!.told).toEqual([]);
    expect(c.kept()).toEqual([]);
    expect(c.audited).toEqual([]);
  });

  test("more than one call gives, and no words with them", async () => {
    const c = await chat();
    const mission = await c.h.start();
    c.put("a.txt", "a\n");
    expect(await c.call({ action: "tell", id: mission.id, text: "All.", attachments: Array.from({ length: 11 }, () => "a.txt") })).toEqual({ isError: true, content: "Nothing was sent. One call gives 10 files and folders at most, and this names 11. Put the rest in one archive." });
    expect(await c.call({ action: "tell", id: mission.id, attachments: ["a.txt"] })).toMatchObject({ isError: true, content: expect.stringContaining("Tell it what?") });
    expect(c.h.store.get(mission.id)!.told).toEqual([]);
    expect(c.kept()).toEqual([]);
  });

  test("somebody the mission's page would refuse has no file opened for them", async () => {
    const h = await missionsHarness();
    const mission = await h.start();
    let opened = 0;
    const tools = createMissionTools(h.missions, { speaker: () => ({ name: "Budi", admin: false }), mayNot: () => "not-theirs", files: { find: () => (opened++, null), open: async () => ({ bytes: PNG }), at: async () => (opened++, { error: "no" }) } });
    expect(await tools.chat.execute({ action: "tell", id: mission.id, text: "Do it.", attachments: ["att_shot"] }, { agentId: "nova", ...DM } as ToolContext)).toMatchObject({ isError: true });
    expect(opened).toBe(0);
  });
});
