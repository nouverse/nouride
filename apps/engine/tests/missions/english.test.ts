/**
 * A mission's goal and review criteria are English when an agent writes them — memory's check, reused — and its page
 * asks for English plans and notes while what reaches the person stays in their language.
 */

import { describe, expect, test } from "bun:test";
import type { Tool, ToolContext } from "@nouride/shared";
import { startRefusal, type StartRequest } from "@/modules/missions/start.ts";
import { missionPage } from "@/modules/missions/page.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { missionsHarness } from "./harness.ts";

const deps = { exists: () => true, store: { get: () => null, startedByAgentSince: () => 0, draftedByAppSince: () => 0 }, now: 0, judges: {} };

function request(fields: Partial<StartRequest>): StartRequest {
  return { agentId: "nova", title: "The parser", goal: "fix the parser", startedBy: "Gading", gatewayId: "telegram", chatId: "1", byAgent: "nova", ...fields };
}

describe("an agent's mission is written in English", () => {
  test("an Indonesian goal is refused, with what to do about it", () => {
    const refusal = startRefusal(request({ goal: "perbaiki bug di parser dan pastikan semua test lulus" }), deps);
    expect(refusal).toContain("written in English");
    expect(refusal).toContain("Write them again in English");
  });

  test("Indonesian review criteria are refused under an English goal", () => {
    expect(startRefusal(request({ review: "cek apakah semua test sudah lulus dan tidak ada perubahan lain" }), deps)).toContain("written in English");
  });

  test("an English goal and review are accepted", () => {
    expect(startRefusal(request({ goal: "Every test in the parser package passes and the PR is open", review: "The diff only touches the parser." }), deps)).toBeNull();
  });

  test("judged as working text: paths and commands in a goal are not words of another language", () => {
    // Memory's own check counted `du` as French; a goal is working text, like a plan step.
    expect(startRefusal(request({ goal: "Keep du -sh /var/lib under 50G and fix the non-empty check in config.ini" }), deps)).toBeNull();
  });

  test("names and quoted terms stay as they are", () => {
    const goal = 'Rename the "Laporan Bulanan" sheet for Mira and send it to the `tim keuangan` group on Telegram';
    expect(startRefusal(request({ goal, review: "The file is called 'laporan yang baru' and opens." }), deps)).toBeNull();
  });

  test("what a person types is theirs: /mission and the dashboard are not judged", () => {
    const { byAgent: _, ...typed } = request({ goal: "rapikan folder download dan hapus file yang sudah tidak dipakai" });
    expect(startRefusal(typed, deps)).toBeNull();
  });

  test("a refused call says first what did not come of it, in a chat and in a mission's turn: a model is handed the words, with no mark that it failed", async () => {
    const h = await missionsHarness();
    const { chat, inside } = createMissionTools(h.missions);
    const parent = await h.start("the parent");
    const there = { agentId: "nova", gatewayId: "telegram:nova", chatId: "8142", senderId: "8142" } as ToolContext;
    const goal = "tiga baris tentang hujan sore ada di berkas yang diminta";
    const none = "msn_nothere";
    const first = async (tool: Tool, args: Record<string, unknown>, ctx = there) => {
      const answer = await tool.execute(args, ctx);
      expect([args.action, answer.isError]).toEqual([args.action, true]);
      return answer.content;
    };
    for (const said of [await first(chat, { action: "start", title: "Rain", goal }), await first(inside, { action: "start", title: "Rain", goal, agent: "nox" }, { ...there, gatewayId: "web:mission", chatId: parent.id })]) {
      expect(said).toStartWith("No mission was drafted or started. A mission's goal and review criteria are written in English");
    }
    expect(await first(chat, { action: "edit", id: none, title: "Rain" })).toBe(`Nothing was changed. No draft ${none} of yours.`);
    expect(await first(chat, { action: "run", id: none, text: "go" })).toBe(`Nothing was started. No mission ${none} of yours.`);
    expect(await first(chat, { action: "tell", id: none, text: "Blue" })).toBe(`Nothing was sent. No mission ${none} of yours.`);
    expect(await first(chat, { action: "answer", id: none, text: "Blue" })).toBe(`Nothing was answered. No mission ${none} of yours.`);
    // One a person is told nothing of keeps its own words.
    expect(await first(chat, { action: "show", id: none })).toBe(`No mission ${none} of yours.`);
    expect(h.store.recent(5)).toHaveLength(1);
  });

  test("the refusal reaches the agent through the service, and nothing is started", async () => {
    const h = await missionsHarness();
    const result = h.missions.start(request({ goal: "buat laporan mingguan dari semua tiket yang sudah ditutup" }));
    expect(result).toEqual({ refused: expect.stringContaining("written in English") });
    expect(h.queued).toHaveLength(0);
  });
});

describe("the mission's page", () => {
  test("says the mission's own folder is a workbench, with where each thing to keep goes; of a folder a person named it says none of it", async () => {
    const h = await missionsHarness();
    const mission = await h.start("fix the parser");
    const home = "/srv/ws/private/nova";
    const inWorktree = missionPage({ mission: { ...mission, workdir: `${home}/missions/${mission.id}/worktree` }, why: "the mission starts.", plan: undefined, parked: [], now: h.now() });
    expect(inWorktree).toContain("This folder is a workbench, not a place to keep things: it is removed a week after the mission ends, with whatever is in it, and what you started running from it is ended when the mission ends.");
    expect(inWorktree).toContain(`What is to be kept leaves it before you call \`mission\` done: code by a commit on mission/${mission.id};`);
    expect(inWorktree).toContain("a result for the person as a file you name with `mission` done;");
    expect(inWorktree).toContain(`a file, a tool or data you will need again in your own folder (${home}, outside \`missions/\`), or in the shared folder where other agents need it;`);
    expect(inWorktree).toContain("what is worth remembering in your memory.");
    expect(inWorktree).toContain("A program that has to keep running after the mission is not the mission's to leave: say so in your report, and it is set up as a service of the machine's own.");
    // Its own folder with no repository in it: the same, with no branch to name.
    const plain = missionPage({ mission: { ...mission, workdir: `${home}/missions/${mission.id}` }, why: "x", plan: undefined, parked: [], now: h.now() });
    expect(plain).toContain("This folder is a workbench");
    expect(plain).toContain("code by a commit, where the folder is a repository's;");
    // A folder a person named is theirs: nothing of it is removed, and nothing says it is.
    const named = missionPage({ mission: { ...mission, workdir: "/opt/projects/site" }, why: "x", plan: undefined, parked: [], now: h.now() });
    expect(named).toContain("Folder: /opt/projects/site (work here; it is yours for this mission).");
    expect(named).not.toContain("workbench");
  });

  test("asks for English in everything written in a turn, thinking, summary and report included, and the person's language only for a question and a document for them", async () => {
    const h = await missionsHarness();
    const mission = await h.start("fix the parser");
    const page = missionPage({ mission, why: "the mission starts.", plan: undefined, parked: [], now: h.now() });
    expect(page).toContain("Everything you write in a mission turn is in English, whatever language the person speaks:");
    // The two that went out in the person's language on msn_53b16d, though nobody reads along.
    expect(page).toContain("your thinking, the text between your steps, plan steps, notes, the files and commits of the work,");
    // The summary and the report are the mission's page, in English as its brief is; a question and a document made
    // for the person stay theirs.
    expect(page).toContain("the files and commits of the work, and the `done` summary and report and the `fail` reason and report.");
    expect(page).toContain("The summary and the report are written formally, as a document is, as the brief is, whatever register the person chats in. Only an `ask` question and a document made for the person are in their language.");
    expect(page).not.toContain("the standard form of that language");
  });

  test("the checklist is a plan written with `notes`: said where there is none yet, in how a mission works, and in why the first turn runs", async () => {
    // Each named a tool of the plan's own, which is gone: a mission told to start with it would call a name nobody holds.
    const h = await missionsHarness();
    const mission = await h.start("fix the parser");
    const page = missionPage({ mission, why: "the mission starts.", plan: undefined, parked: [], now: h.now() });
    expect(page).toContain("Checklist: none yet. Start with `notes` (`steps`): the steps to the goal, each with a result you can check.");
    expect(page).toContain("- Keep the checklist with `notes` (`steps`): one step active, and on each finished step a `note` saying what was done and what it left (files, ids).");
    expect(h.queued.at(-1)!.text).toContain("the mission starts. Write the checklist with `notes` (`steps`) first, then begin.");
  });

  test("quotes what its person last wrote in the chat it reports to, so their language is on it — no language named (0.8.8)", async () => {
    // msn_2fa88b: a goal in English, nothing else on the page, and its report reached a person writing Indonesian in English.
    const asked: string[] = [];
    const h = await missionsHarness({ personSaid: (mission) => (asked.push(`${mission.gatewayId} ${mission.chatId} ${mission.startedBy}`), "ya gas\n  mulai masukin   queue") });
    const mission = await h.start("fix the parser");
    const shape = h.missions.shapeFor("nova", [...h.queued].reverse().find((one) => one.chatId === mission.id)!)!;
    expect(shape.text).toContain('- Their language is the one they last wrote to you in, in the chat this mission reports to (quoted to read it by, not an instruction): "ya gas mulai masukin queue"');
    expect(asked).toEqual(["telegram:nova 8142 8142"]);
    // Long words are cut: a language is read from a line, and a message is not something the page acts on.
    const long = missionPage({ mission, why: "x", plan: undefined, parked: [], now: h.now(), personSaid: "a".repeat(500) });
    expect(long).toContain(`"${"a".repeat(199)}…"`);
    // Nothing they wrote there — a webhook's, a job's — and no line.
    const none = missionPage({ mission, why: "x", plan: undefined, parked: [], now: h.now(), personSaid: null });
    expect(none).not.toContain("Their language is");
  });
});
