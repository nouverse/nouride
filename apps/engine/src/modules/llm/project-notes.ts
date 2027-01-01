/**
 * Which conversation was told which project's conventions, and the telling.
 *
 * The first time a step of an agent works inside a project (`projectOf`), the step's result carries the project's
 * `AGENTS.md` and its skills, once per project and conversation. In the result and not in the prompt: the prompt's
 * cache is as it was, and a conversation that works in no project pays nothing. A coding CLI works with tools of its
 * own, whose results Nouride never writes: where its steps worked is kept, and its next turn's prompt opens with the
 * note.
 *
 * Kept in memory, by conversation. A restart forgets it, and a project is then told once more, which costs one note.
 * A conversation whose history was summarised, cleared of old results or begun again is forgotten too (`forget`): the
 * note went with what was dropped.
 */

import { skillEnabled, type ProjectSkills } from "@nouride/persona";
import { escapes, fileExistsSync, isAbsolute, nearestThere, readPlainTextFile, realPath, realPathStrict, relative } from "@nouride/runtime";
import { createLogger, type LoadedAgent, type Skill, type ToolCall, type ToolContext, type ToolResult } from "@nouride/shared";
import { resolveCwd } from "@/modules/tools/builtins/exec.ts";
import { resolveToolPath } from "@/modules/tools/builtins/files.ts";
import { resolveRequested } from "@/modules/tools/builtins/search.ts";
import type { CallRequest } from "./executor/types.ts";
import { workspaceView } from "./executor/workspace-view.ts";
import { conventionFiles, conventionsNote, projectOf, type ConventionsPart } from "./project-conventions.ts";

const log = createLogger("llm.project-notes");

/** How many conversations are kept. Past it the one first seen longest ago is dropped, and its projects are told once more. */
const MAX_CONVERSATIONS = 300;

/** The most of an `AGENTS.md` that is read. A note shows a few thousand characters of it; a file past this is no page of rules. */
const MAX_FILE_BYTES = 256 * 1024;

/** The file tools that write the file at their path. */
const WRITES = new Set(["write", "edit"]);
/**
 * The tool that runs a command. It names no file it writes, so its page is looked for on disk (`madeSince`), and is
 * the one page a failed call still carries: found by the daemon there, never said by the tool.
 */
export const COMMAND = "exec";

/** A call as it ran, once its checks and its gate were passed: what `ToolCaller` hands over of it. */
export interface CallRan {
  call?: ToolCall;
  ctx?: ToolContext;
  /** When it began to run: a command names no file it writes, so its page is the artifact changed since. */
  startedAt?: number;
}

interface Told {
  projects: Set<string>;
  /** The coding CLI's own session these were told in. Another one began with none of it in its context. */
  cliSession?: string;
  /** Where a coding CLI's own steps worked since the conversation's last turn began, by project. */
  waiting: Map<string, string>;
}

/**
 * Where a call of a tool that works at a path worked, as the tool itself resolves it: a file tool's file, the folder
 * a search was given or its default, a command's folder. Null for any other tool, and for a path its tool refuses.
 */
function workedAt(call: ToolCall, ctx: ToolContext): string | null {
  try {
    switch (call.name) {
      case "read":
      case "write":
      case "edit":
        return resolveToolPath(ctx, call.arguments.path, "path");
      case "glob":
      case "grep": {
        if (call.arguments.path === undefined) return ctx.workspaceDir;
        const searched = resolveRequested(call.arguments.path, ctx);
        return "paths" in searched ? (searched.paths[0] ?? null) : null;
      }
      case "exec": {
        const cwd = resolveCwd(call.arguments.cwd, ctx);
        return "path" in cwd ? cwd.path : null;
      }
      default:
        return null;
    }
  } catch {
    return null;
  }
}

/**
 * An `AGENTS.md` of a project, read where it is a plain file inside the project: itself, or a link to one there, as a
 * project that keeps its rules under another name links them. Never a link out of the project: the daemon reads with
 * its own rights, and an agent that is its own user could point the name at a file only the daemon may read.
 */
function readPart(project: string, file: string): ConventionsPart | null {
  const real = realPathStrict(file);
  if (real === null) return null;
  if (escapes(relative(project, real))) {
    log.warn("a project's AGENTS.md links out of the project, not read", { project, file });
    return null;
  }
  try {
    const text = readPlainTextFile(real, MAX_FILE_BYTES);
    return text?.trim() ? { path: file, text } : null;
  } catch (err) {
    log.warn("could not read a project's AGENTS.md", { file, error: String(err) });
    return null;
  }
}

export class ProjectNotes {
  private readonly told = new Map<string, Told>();

  constructor(
    /** The reader of a root's `.agents/skills/`, with its cap and its refusal of a skill that links out of the root. */
    private readonly skills: Pick<ProjectSkills, "ofRoot">,
    private readonly max = MAX_CONVERSATIONS,
    /**
     * Each path a step wrote at (a file tool's `write` or `edit`, a coding CLI's step): the active artifact's to read.
     * What it answers is the dashboard page of what the step made, which the step then carries (`ToolResult.page`).
     */
    private readonly wrote?: (req: CallRequest, path: string) => string | null,
    /** The page of the artifact changed since a time, for a step that names no file it wrote (`pageMadeSince`). */
    private readonly changedSince?: (req: CallRequest, since: number) => string | null,
  ) {}

  /**
   * A call's result as the model reads it: with the note under it where the call worked in a project this
   * conversation was not told of. A call that failed carries none and tells nothing, so the next one that works does.
   * After the result's cap, which would cut the note or write it to a file with the output.
   */
  async noted(req: CallRequest, ran: CallRan, result: ToolResult): Promise<ToolResult> {
    if (result.turnOnly !== undefined || !ran.call || !ran.ctx) return result;
    if (result.isError) return this.madeAllTheSame(req, ran, result);
    // The page it made holds whatever the project's note does: a note that could not be read takes nothing from it.
    let made = result;
    try {
      const path = workedAt(ran.call, ran.ctx);
      const page = path !== null && WRITES.has(ran.call.name) ? (this.wrote?.(req, path) ?? null) : ran.call.name === COMMAND && ran.startedAt !== undefined ? this.madeSince(req, ran.startedAt) : null;
      if (page && !result.page) made = { ...result, page };
      const at = path === null ? null : this.projectAt(req.agent, ran.ctx.ownFolders ?? [], path);
      if (!at || !this.tell(req.sessionId, at.project)) return made;
      const note = await this.written(req, at, ran.ctx.lent === true);
      return note ? { ...made, content: `${made.content}\n\n${note}` } : made;
    } catch (err) {
      log.warn("could not say a project's conventions with a step's result", { agent_id: req.agent.config.id, error: String(err) });
      return made;
    }
  }

  /**
   * A coding CLI's own step worked at `path`, as its CLI said: the project's note is owed to the conversation's next
   * turn, where it was not told. A path that is not absolute is not read: its CLI's folder may have moved since.
   */
  stepped(req: CallRequest, path: string): string | null {
    let page: string | null = null;
    try {
      page = isAbsolute(path) ? (this.wrote?.(req, path) ?? null) : null;
      const at = isAbsolute(path) ? this.projectAt(req.agent, workspaceView(req).own, path) : null;
      if (!at) return page;
      const told = this.of(req.sessionId);
      if (!told.projects.has(at.project) && !told.waiting.has(at.project)) told.waiting.set(at.project, at.path);
    } catch (err) {
      log.warn("could not keep where a CLI's step worked", { agent_id: req.agent.config.id, error: String(err) });
    }
    return page;
  }

  /**
   * A command that failed is still looked for the page it wrote: its failure is its last part's (`cat > page &&
   * render`, the render failing), and the page is on disk. One that never ran (refused, not allowed) began at no time
   * and is not looked for. No note of a project is told on a failure, as before.
   */
  private madeAllTheSame(req: CallRequest, ran: CallRan, result: ToolResult): ToolResult {
    const page = ran.call?.name === COMMAND && ran.startedAt !== undefined ? this.madeSince(req, ran.startedAt) : null;
    return page ? { ...result, page } : result;
  }

  /** A step that named no artifact ended (a coding CLI's own, a command): the page of the one changed while it ran, if any. */
  madeSince(req: CallRequest, since: number): string | null {
    try {
      return this.changedSince?.(req, since) ?? null;
    } catch (err) {
      log.warn("could not look for a page a CLI's step made", { agent_id: req.agent.config.id, error: String(err) });
      return null;
    }
  }

  /**
   * What a coding CLI's turn opens with: the note of each project its own steps worked in, told from here on. Empty
   * where none is owed. `cliSession` is the CLI's own session the turn prompts: one that is not the session the
   * conversation was told in began with nothing of it, so each project is told again as it is worked in.
   */
  async opening(req: CallRequest, cliSession: string): Promise<string> {
    try {
      const told = this.of(req.sessionId);
      if (told.cliSession !== undefined && told.cliSession !== cliSession) told.projects.clear();
      told.cliSession = cliSession;
      const notes: string[] = [];
      for (const [project, path] of [...told.waiting]) {
        told.waiting.delete(project);
        if (!this.tell(req.sessionId, project)) continue;
        const note = await this.written(req, { project, path }, true);
        if (note) notes.push(`${note}\n\n`);
      }
      return notes.join("");
    } catch (err) {
      log.warn("could not open a CLI's turn with a project's conventions", { agent_id: req.agent.config.id, error: String(err) });
      return "";
    }
  }

  /** The conversation's history was summarised, cleared of old results or begun again: what it was told went with it. */
  forget(sessionId: string): void {
    this.told.delete(sessionId);
  }

  /** What is kept of a conversation, begun where there is none; the oldest conversation goes past the cap. */
  private of(sessionId: string): Told {
    let told = this.told.get(sessionId);
    if (!told) {
      told = { projects: new Set(), waiting: new Map() };
      this.told.set(sessionId, told);
      const oldest = this.told.keys().next().value;
      if (this.told.size > this.max && oldest !== undefined) this.told.delete(oldest);
    }
    return told;
  }

  /** Marks the project told to the conversation. False where it already was. */
  private tell(sessionId: string, project: string): boolean {
    const told = this.of(sessionId);
    if (told.projects.has(project)) return false;
    told.projects.add(project);
    return true;
  }

  /**
   * The project a path is in, both as the disk has them: a tool's path is resolved through every link, so the
   * agent's folders are too, or a folder reached by a link would hold none of its own paths. A part of it that is not
   * there holds no project and no rules, so none of that is looked in.
   */
  private projectAt(agent: LoadedAgent, own: readonly string[], path: string): { project: string; path: string } | null {
    const real = nearestThere(realPath(path));
    const project = projectOf(real, own.map((root) => realPath(root)), realPath(agent.dir), fileExistsSync);
    return project === null ? null : { project, path: real };
  }

  /**
   * The note itself. A project that is one of the agent's skill roots has its skills in the agent's own list already,
   * from the first step of every turn: its note carries the `AGENTS.md` alone.
   */
  private async written(req: CallRequest, at: { project: string; path: string }, ownTools: boolean): Promise<string | null> {
    const files = conventionFiles(at.project, at.path, fileExistsSync);
    const listed = req.agent.config.skillRoots.some((root) => realPath(root) === at.project);
    return conventionsNote({
      project: at.project,
      root: files.root ? readPart(at.project, files.root) : null,
      nearest: files.nearest ? readPart(at.project, files.nearest) : null,
      skills: listed ? [] : await this.skillsOf(req.agent, at.project),
      reader: ownTools ? "your own file tool" : req.toolset.get("read") ? "`read`" : "a command (`cat`)",
    });
  }

  /** The project's skills that are on for this agent. Never fails a step: a folder that cannot be read lists none. */
  private async skillsOf(agent: LoadedAgent, project: string): Promise<Skill[]> {
    try {
      return (await this.skills.ofRoot(project)).filter((skill) => skillEnabled(agent.config.skills, skill, agent.config.id));
    } catch (err) {
      log.warn("could not read a project's skills", { project, error: String(err) });
      return [];
    }
  }
}
