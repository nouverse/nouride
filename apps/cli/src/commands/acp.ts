/**
 * `nouride acp [--agent <id>] [--url <address>]` — Nouride's agents in Zed and the other editors and apps that speak the Agent Client
 * Protocol. The editor starts this as a subprocess and speaks ACP on its stdin and stdout.
 *
 * An adapter, not a second runtime: the agent runs where it always runs — in the daemon, with its workspace, sandbox,
 * approvals and audit — and the editor is one more place its turns are watched from. Whose daemon is the door's
 * (`acp/door.ts`): this machine's, or with the key of a connected app in `$NOURIDE_TOKEN` one anywhere, which lets it do
 * what that connection may. Its address is an argument or `$NOURIDE_URL`: an app may blot out the value of a variable
 * wherever an agent says it, and with the address every link to a file.
 *
 * stdout is the protocol's: everything said for a person goes to stderr.
 */

import { AcpServer, type StopReason } from "@nouride/acp";
import { type Client, flagValue, type Locate } from "@nouride/cli-kit";
import { randomUuid } from "@nouride/runtime";
import { APP_KEY } from "@nouride/shared";
import { appDoor } from "../acp/app.ts";
import { AppLine } from "../acp/app-line.ts";
import { controlDoor } from "../acp/control.ts";
import { type Door, trouble } from "../acp/door.ts";

export interface AcpHost {
  connect: (options: { soft?: boolean; url?: string }) => Promise<Client>;
  daemonPlace: Locate;
  version: string;
}

export async function acp(args: string[], host: AcpHost): Promise<void> {
  const agent = flagValue(args, "--agent");
  let door: Door;
  try {
    door = await doorOf(host, agent, flagValue(args, "--url"));
  } catch (err) {
    trouble(err);
    process.exit(1);
  }
  const server = serveAcp({ door, version: host.version, ...(agent ? { agent } : {}), send: (line) => void process.stdout.write(`${line}\n`) });
  const read = inLines((line) => server.receive(line));
  process.stdin.on("data", (piece: Uint8Array) => {
    try {
      read(piece);
    } catch (err) {
      // What the adapter could not take is said, and the session goes on.
      trouble(err);
    }
  });
  // The editor closed its end: the session is over, and so is this, whatever it still waits for.
  await new Promise<void>((done) => process.stdin.on("end", () => done()));
  process.exit(0);
}

/** With a connected app's key, that app's door, at the address its page gives or this machine's; without one, the daemon's own. */
async function doorOf({ connect, daemonPlace, version }: AcpHost, agent: string | undefined, url: string | undefined): Promise<Door> {
  const named = agent ? { agent } : {};
  const key = process.env.NOURIDE_TOKEN ?? "";
  if (!key.startsWith(APP_KEY)) return controlDoor({ daemon: await connect({ soft: true, ...(url ? { url } : {}) }), ...named });
  const address = url || process.env.NOURIDE_URL || `http://localhost:${(await daemonPlace({ soft: true })).port}`;
  return appDoor({ line: new AppLine({ url: `${address.replace(/(?<!\/)\/+$/, "").replace(/\/mcp$/, "")}/mcp`, key, version }), ...named });
}

/** The adapter itself, on any door and any line transport — what `acp` runs on stdio. */
export function serveAcp({ door, version, agent, send }: { door: Door; version: string; agent?: string; send: (line: string) => void }): AcpServer {
  /** The prompts at work in each session: an editor may send one more before the last is answered, and a cancel is for all of them. */
  const running = new Map<string, Set<AbortController>>();
  return new AcpServer({
    transport: { send },
    agentInfo: { name: "nouride", title: agent ? `Nouride · ${agent}` : "Nouride", version },
    promptCapabilities: { image: true, audio: true },
    stray: (line) => trouble(`a line that is not ACP was ignored: ${line.slice(0, 200)}`),
    handlers: {
      introduced: (editor) => door.from?.(editor),
      newSession: async ({ cwd }) => {
        const sessionId = `acp-${randomUuid()}`;
        await door.open(sessionId, cwd);
        return { sessionId };
      },
      loadSession: ({ sessionId, cwd }, channel) => door.again(sessionId, cwd, channel),
      prompt: async ({ sessionId, prompt: blocks }, channel): Promise<StopReason> => {
        const off = new AbortController();
        const here = running.get(sessionId) ?? new Set();
        running.set(sessionId, here.add(off));
        try {
          const ended = await door.prompt({ session: sessionId, blocks, channel, signal: off.signal });
          return off.signal.aborted ? "cancelled" : ended;
        } catch (err) {
          // What went wrong in a prompt nobody waits for any more is no answer to it.
          if (off.signal.aborted) return "cancelled";
          throw err;
        } finally {
          here.delete(off);
        }
      },
      cancel: (sessionId) => {
        for (const off of running.get(sessionId) ?? []) off.abort();
      },
    },
  });
}

/** Whole lines of a stream that comes in pieces, any of which may end within a line, or within a letter. */
function inLines(take: (line: string) => void): (piece: Uint8Array) => void {
  const decoder = new TextDecoder();
  let begun = "";
  return (piece) => {
    const [rest = "", ...more] = decoder.decode(piece, { stream: true }).split("\n");
    begun += rest;
    for (const next of more) {
      const line = begun;
      begun = next;
      if (line.trim()) take(line);
    }
  };
}
