/**
 * The `mission` tool's fields as a model reads them (`mission.ts`): what starts a mission, a model and an effort for it
 * alone, and a chat's own (a draft's brief, its limits, the files a draft or a note is given, the one it starts after). Apart from
 * the tool so the tables are read as one list: each description is words sent with every request of every agent that
 * holds the tool, and is counted (`tests/contracts/tool-schema-budget.test.ts`).
 */

import { LLM_EFFORTS, MISSION_LIMIT_BOUNDS, MISSION_TITLE_MAX } from "@nouride/shared";
import { LIMIT_FIELDS } from "@/modules/missions/start.ts";

/**
 * A model and an effort for one mission alone, the words that carry the rule (asserted by a test): left out is the
 * rule, since a model that fills every field it is offered would move each draft off its agent's stronger model, and
 * what a person asked for by name ("run it on the big one, thinking hard") has somewhere to go.
 */
const CHOICE_FIELDS = {
  model: { type: "string", description: "Only when the person asks: a model for this mission alone, by the name its agent's provider or coding CLI takes. Left out: the agent's stronger model." },
  effort: { type: "string", description: `Only when the person asks: how long it thinks, ${LLM_EFFORTS.join(", ")}. Left out: its stronger model's effort.` },
} as const;

/**
 * What starts a mission, as the model reads it. A worktree is for code in a git repository (0.8.11): asked to audit a
 * spreadsheet, Nouva (live, 2026-10-31) ran `git init` in the folder holding it a minute before starting — the checks
 * said "prove an artifact here: a commit is on a local branch" — and the mission then worked on a branch of a copy,
 * committed the file there to satisfy its page, and told a person on WhatsApp the branch's name. A folder git does not
 * track gets no branch, and needs none.
 */
export const START_FIELDS = {
  title: { type: "string", description: `Its name for the person, in English, at most ${MISSION_TITLE_MAX} characters: what the work is called ("The viewers for 0.8.39"), not what to do.` },
  goal: { type: "string", description: "What must be true when it is done, in English, and whole: each turn starts from it, not from this conversation. Its detail goes in `brief`, never in a file of your own that the goal points at." },
  checks: {
    type: "array",
    items: { type: "string" },
    description:
      "Read-only commands that exit 0 only when it is really done: read the result back, count, test. They run in the mission's folder, with nobody to ask and none of your credentials. " +
      "Prove what the work leaves (the file holds what it should, or in a repository a commit on its branch), never outside state that can change, such as \"the PR is open\".",
  },
  review: { type: "string", description: "What a fresh reviewer should verify, in English. Default: the goal." },
  no_review: { type: "boolean", description: "No reviewer: the checks alone, for the person following the work in this chat. Never without `checks`." },
  agent: { type: "string", description: "Another agent to do it." },
  workdir: { type: "string", description: "Absolute path of an existing folder. Code in a git repository gets a worktree on its own branch; a person's documents are worked on where they are. Never make a repository for a mission." },
  branch: { type: "string", description: "Its worktree's new branch: code in a git `workdir` only. Default: mission/<id>." },
  ...CHOICE_FIELDS,
} as const;

/**
 * What a brief is, as the model reads it in both tools. That the person has it is said, so an agent neither pastes it
 * into the chat as well nor keeps it in a file of its own, whose path was all the person then saw of it. How they have
 * it, on the mission's page or as a file, is the answer's to say: it differs from one chat to another.
 */
export const BRIEF_IS = "brief (what the work is, why, what to read, what done means), in English, formally: kept as BRIEF.md in its folder, named to each turn, opened by the person from its notice";

/** A chat's own fields (0.8.11): a draft's brief, that brief told to its person, its own limits, and `edit`'s id. */
export const CHAT_FIELDS = {
  brief: { type: "string", description: `start, edit: the mission's ${BRIEF_IS}. Change it with \`edit\`, never your file tools.` },
  summary: { type: "string", description: "start, edit: the brief told to the person, two to four sentences in their language: what they get, what it takes. The notice says it; give it again with a new goal or brief." },
  [LIMIT_FIELDS.hours]: { type: "number", description: `A draft's own limit in hours of work, ${MISSION_LIMIT_BOUNDS.hours.min} to ${MISSION_LIMIT_BOUNDS.hours.max}. Left out: the setting.` },
  [LIMIT_FIELDS.turns]: { type: "number", description: `Its limit in turns, ${MISSION_LIMIT_BOUNDS.turns.min} to ${MISSION_LIMIT_BOUNDS.turns.max}. Left out: the setting.` },
  [LIMIT_FIELDS.tokens]: { type: "number", description: "Its own limit in tokens, written whole: 250000000 is 250 million. Left out: the setting." },
  attachments: { type: "array", items: { type: "string" }, description: "start, edit, tell, answer: files that go with it, each by its ref in this chat (`attachment_read`) or by a path you can read; with tell and answer a folder too. A file is copied into the mission's folder, a folder is only named." },
  after: { type: "string", description: "Id of a mission a draft starts after, queued until that one is done. \"\" in edit: none." },
  id: { type: "string", description: "Every action but start and list: the mission's id (its short id works)." },
} as const;
