/**
 * What the stand-in CLI does on a test's word, with `FAKE_GATES=<folder>`: a prompt at work until the test lets it go, a
 * command left running until the test ends it, and one log of what each process of it did, in order (`log`). An agent
 * whose CLI runs on two accounts has two processes of it, and the log is where a test reads which of them was asked what.
 *
 * - `HOLD:<name>` in a prompt: it says "On it." and works until `<folder>/<name>` is there. Where that file names the
 *   process's token, the account reached its limit meanwhile and the prompt is refused; else it answers "Held: <name>",
 *   and where the file says "helper", a helper the CLI started itself was refused before that, as below.
 * - `LEAVES:<name>`: it starts a command that runs until `<folder>/<name>` is there and then writes `<name>.ran`, and
 *   answers "Left: <name>". The command is a real process, in a session of its own as Claude Code's are, and it is
 *   stopped with its session and with the CLI, as theirs are: `<name>.ran` then never comes. Once it has ended by itself
 *   the CLI goes on with no prompt: "Finished: <name>", or the limit's sentence on an account at its limit, unless the
 *   file says "room": that limit has ended. Where it says "quiet", only once `<folder>/<name>.says` is there: what a CLI says of a command comes seconds after its end.
 *   Where that one says "reads", in two parts, with a step between them open until `<folder>/<name>.read` is there; a
 *   session closed meanwhile says no more. Where it says "helper first" or "helper last", a helper the CLI started itself
 *   is refused for a limit of its own model, before it says that or after. `<session>.told` is there once it has said all.
 * - `HISTORY`: it answers what its session holds, each prompt's words and what it said by itself.
 *
 * Its sessions are kept in the folder, one file each, as a CLI keeps a transcript there: whoever writes last leaves its
 * own copy, so a session two processes go on in loses what the other wrote (seen with Claude Code). A copy of a session
 * (`session/fork`) is a file of its own. A session is prompted only in the process that opened it, reopened it or
 * copied it, and its id says which process that was: `p2s1`, the second process's first.
 */

import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { eventually } from "../../wait.ts";

/** All a CLI has to say on an account at its limit. */
export const LIMIT = "You have hit your limit.";

/** How long a gate may stay shut: longer than any test, so a test that forgot one fails by its own limit. */
const SHUT_MS = 60_000;

/** What the CLI says in a session, as its connector says it. */
export interface Speaks {
  /** A message of its own, or the limit's sentence for a request refused. */
  says(words: string): void;
  /** More of that message. */
  adds(words: string): void;
  reads(status: "in_progress" | "completed"): void;
  /** A helper of its own is refused for a limit. */
  helperRefused(): void;
  /** The turn it began by itself has ended. */
  ends(): void;
}

export class Gates {
  private readonly at: string;
  /** What this process holds of each session open in it. */
  private readonly held = new Map<string, string[]>();
  private readonly commands = new Map<string, ChildProcess[]>();
  /** What each session's ids begin with here: this process's own, by how many had started before it. */
  readonly ids: string;

  constructor(
    private readonly folder: string,
    private readonly token: string,
    private readonly limited: boolean,
  ) {
    this.at = join(folder, "log");
    const before = existsSync(this.at) ? readFileSync(this.at, "utf8") : "";
    this.ids = `p${(before.match(/ started$/gm)?.length ?? 0) + 1}`;
    this.log("started");
    // Its commands end with it, whatever ended it.
    process.on("exit", () => {
      for (const id of this.commands.keys()) this.cut(id);
      this.log("exited");
    });
    process.on("SIGTERM", () => process.exit(0));
  }

  log(line: string): void {
    appendFileSync(this.at, `${this.token} ${line}\n`);
  }

  opened(id: string): void {
    this.held.set(id, []);
    this.write(id, "opened");
  }

  reopened(id: string): void {
    this.held.set(id, this.kept(id));
    this.log(`reopened ${id}`);
  }

  copied(from: string, to: string): void {
    this.held.set(to, this.kept(from));
    this.write(to, `copied ${from} as`);
  }

  closed(id: string): void {
    this.cut(id);
    this.held.delete(id);
    this.log(`closed ${id}`);
  }

  /** A prompt answered on a test's word, or refused as an account at its limit is; null for one that holds none, once it is written down. */
  async prompted(id: string, text: string, cli: Speaks): Promise<"answered" | "refused" | null> {
    const held = this.held.get(id);
    if (!held) throw new Error(`Session not found: ${id}`);
    this.log(`prompt ${id} ${JSON.stringify(text)}`);
    if (text.includes("HISTORY")) {
      cli.says(`History: ${held.join(" | ")}`);
      return "answered";
    }
    const [, does, name] = /\b(HOLD|LEAVES):(\w+)/.exec(text) ?? [];
    held.push(name ? `${does}:${name}` : text);
    this.write(id);
    if (!does || !name) return null;
    const gate = join(this.folder, name);
    if (does === "LEAVES") {
      this.leave(id, name, gate, cli);
      cli.says(`Left: ${name}`);
      return "answered";
    }
    cli.says("On it.");
    await eventually(() => existsSync(gate), SHUT_MS, `the gate ${name}`);
    const how = readFileSync(gate, "utf8");
    if (how.includes(this.token)) return "refused";
    if (how === "helper") cli.helperRefused();
    cli.adds(`Held: ${name}`);
    return "answered";
  }

  refused(id: string): void {
    this.log(`refused ${id}`);
  }

  private leave(id: string, name: string, gate: string, cli: Speaks): void {
    // In a session of its own, as Claude Code starts one (`commandsListedUnder` counts those).
    const command = spawn("/bin/sh", ["-c", `while [ ! -e '${gate}' ]; do sleep 0.02; done; : > '${gate}.ran'`], { detached: true, stdio: "ignore" });
    this.commands.set(id, [...(this.commands.get(id) ?? []), command]);
    command.on("exit", async (code) => {
      if (code !== 0) return;
      if (readFileSync(gate, "utf8") === "quiet") await eventually(() => existsSync(`${gate}.says`), SHUT_MS, `the word of ${name}`);
      const how = existsSync(`${gate}.says`) ? readFileSync(`${gate}.says`, "utf8") : "";
      if (how === "reads") {
        cli.says("It has ended: reading its log.");
        cli.reads("in_progress");
        await eventually(() => existsSync(`${gate}.read`), SHUT_MS, `the log of ${name} read`);
        if (!this.held.has(id)) return;
        cli.reads("completed");
      }
      if (how === "helper first") cli.helperRefused();
      const said = this.limited && readFileSync(gate, "utf8") !== "room" ? LIMIT : `Finished: ${name}`;
      this.held.get(id)?.push(said);
      this.write(id, "went on in");
      cli.says(said);
      cli.ends();
      if (how === "helper last") cli.helperRefused();
      writeFileSync(join(this.folder, `${id}.told`), "");
    });
  }

  private cut(id: string): void {
    for (const command of this.commands.get(id) ?? []) if (command.exitCode === null && command.signalCode === null) process.kill(-command.pid!, "SIGKILL");
    this.commands.delete(id);
  }

  private file(id: string): string {
    return join(this.folder, `${id}.session`);
  }

  private kept(id: string): string[] {
    if (!existsSync(this.file(id))) throw new Error(`Session not found: ${id}`);
    return JSON.parse(readFileSync(this.file(id), "utf8")) as string[];
  }

  private write(id: string, event?: string): void {
    writeFileSync(this.file(id), JSON.stringify(this.held.get(id) ?? []));
    if (event) this.log(`${event} ${id}`);
  }
}
