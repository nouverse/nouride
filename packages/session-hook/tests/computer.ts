/**
 * Another computer and a Nouride it can reach, for the script and the program as they really run: a home of its own, a
 * `PATH` with only what they may count on, and an app that calls its hooks as its settings say.
 */

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { HOOK_APPS, type HookApp, type SessionSent } from "../src/apps.ts";
import { installScript } from "../src/script.ts";

export const appOf = (id: string): HookApp => HOOK_APPS.find((app) => app.id === id)!;
export const which = (name: string): string | undefined => (process.env.PATH ?? "").split(delimiter).map((folder) => join(folder, name)).find((file) => existsSync(file));

export interface Ran {
  code: number | null;
  out: string;
  err: string;
  ms: number;
}

export class Computer {
  readonly home = mkdtempSync(join(tmpdir(), "nouride-hook-computer-"));
  readonly bin = join(this.home, "bin");
  readonly env: Record<string, string>;

  /** `js`: the runtimes that are there, by the name they are called by. */
  constructor(js: Record<string, string>) {
    mkdirSync(this.bin);
    mkdirSync(join(this.home, "tmp"));
    for (const name of ["sh", "cat", "mktemp", "rm", "dirname", "uname"]) symlinkSync(which(name)!, join(this.bin, name));
    // What it is called with is what every other program on a computer can read of it.
    this.program("curl", `printf '%s\\n' "$*" >> "$HOME/curl-called-with"; exec ${which("curl")} "$@"`);
    for (const [name, file] of Object.entries(js)) symlinkSync(file, join(this.bin, name));
    this.env = { HOME: this.home, PATH: this.bin, TMPDIR: join(this.home, "tmp") };
  }

  program(name: string, text: string): void {
    writeFileSync(join(this.bin, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  }

  profile(folder: string): string {
    mkdirSync(join(this.home, folder), { recursive: true });
    return join(this.home, folder);
  }

  run(command: string, { given = "", env = {} }: { given?: string; env?: Record<string, string> } = {}): Promise<Ran> {
    const began = performance.now();
    const ran = spawn("sh", ["-c", command], { env: { ...this.env, ...env }, cwd: this.home });
    let [out, err] = ["", ""];
    ran.stdout.on("data", (some) => (out += some));
    ran.stderr.on("data", (some) => (err += some));
    ran.stdin.on("error", () => {});
    ran.stdin.end(given);
    return new Promise((done) => ran.on("close", (code) => done({ code, out, err, ms: performance.now() - began })));
  }

  /** What an app does at an event of its own: each command its settings have for it, with the event told on stdin. */
  async calls(app: HookApp, profile: string, event: string, told: object, env: Record<string, string> = {}): Promise<Ran[]> {
    const { hooks = {} } = JSON.parse(readFileSync(join(profile, app.file), "utf8")) as { hooks?: Record<string, { hooks: { command: string }[] }[]> };
    const ran: Ran[] = [];
    for (const { command } of (hooks[event] ?? []).flatMap((group) => group.hooks)) ran.push(await this.run(command, { given: JSON.stringify({ hook_event_name: event, transcript_path: null, cwd: this.home, ...told }), env }));
    return ran;
  }

  gone(): void {
    rmSync(this.home, { recursive: true, force: true });
  }
}

interface Said {
  status: number;
  body: string;
}

/** A Nouride, as far as the hook knows one: `answer` takes the place of what it would say. */
export class StandIn {
  private server: Server | undefined;
  private port = 0;
  readonly asked: { what: string; key: string | undefined; agent: string | undefined }[] = [];
  readonly saves: SessionSent[] = [];
  answer: ((what: string, key: string | undefined) => Said | null | Promise<Said | null>) | undefined;

  get address(): string {
    return `http://127.0.0.1:${this.port}/mcp`;
  }

  async up(): Promise<this> {
    this.server = createServer((request, response) => {
      let body = "";
      request.on("data", (some) => (body += some));
      request.on("end", async () => {
        const what = new URL(request.url!, "http://nouride").searchParams.get("hook") ?? "";
        const app = HOOK_APPS.find(({ id }) => id === what);
        if (app) return response.end(installScript(app, this.address));
        this.asked.push({ what, key: request.headers.authorization, agent: request.headers["user-agent"] });
        const instead = await this.answer?.(what, request.headers.authorization);
        if (!instead && what === "save") this.saves.push(JSON.parse(body) as SessionSent);
        response.statusCode = instead?.status ?? 200;
        response.setHeader("content-type", "application/json");
        response.end(instead?.body ?? JSON.stringify(what === "opening" ? { context: "What is remembered." } : { saved: 1 }));
      });
    });
    await new Promise<void>((done) => this.server!.listen(this.port, "127.0.0.1", done));
    this.port = (this.server.address() as AddressInfo).port;
    return this;
  }

  async down(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise((done) => (this.server ? this.server.close(done) : done(null)));
    this.server = undefined;
  }

  /** The line a person copies from the app's page. */
  command(app: HookApp, word: string): string {
    return `curl -fsSL '${this.address}?hook=${app.id}' | sh -s -- ${word}`;
  }
}
