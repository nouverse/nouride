/**
 * What a person sends a mission from its page: their words, the question they answer, and what goes with them. Words
 * alone come as JSON, as every write here does; with files from the device the page is on they come as a form. `paths`
 * names files and folders of the machine Nouride runs on, an admin's alone to name (`machine-files.ts`).
 *
 * Every file is read and checked here, or the whole is refused with why, before a word is said to the mission: a note
 * that went without its picture would be followed without it. Kept in the mission's folder by `note-keeping.ts`.
 */

import { basename } from "@nouride/runtime";
import { NOTE_FILES_MAX, type GivenToNote } from "@/modules/missions/note-keeping.ts";
import { checkedFile } from "@/modules/tools/builtins/local-file.ts";
import { machinePlace } from "./machine-files.ts";
import { mayHoldPlain, TOO_MANY } from "./mission-plain.ts";
import { jsonBody } from "./payloads.ts";
import type { ControlDeps } from "./types.ts";

/** What is said to a mission, each as the page sent it. */
export interface Sent {
  text: string | undefined;
  /** When the question it answers was asked. */
  question: number | undefined;
  /** Where the work was done, for one closed outside its checks. */
  outside: string | undefined;
  given: GivenToNote[];
}

/** Nothing of it was said: the status, the words for a program, and the page's. */
export interface NotTaken {
  status: 400 | 403 | 413;
  error: string;
  plain: string;
}

/** A request as this reads it: its type, its JSON, its form. */
interface Asked {
  req: { header(name: string): string | undefined; json(): Promise<unknown>; parseBody(options: { all: true }): Promise<Record<string, unknown>> };
}

const texts = (value: unknown): string[] => [value].flat().filter((one): one is string => typeof one === "string" && one.trim() !== "");

/**
 * What the page sent. `agentId`: the mission's, whom what is attached goes to; `admin`: whether whoever sent it may name
 * a place on this machine.
 */
export async function sentWords(c: Asked, deps: Pick<ControlDeps, "ctx" | "secrets">, to: { agentId: string; admin: boolean }): Promise<Sent | NotTaken> {
  if (!c.req.header("content-type")?.startsWith("multipart/form-data")) {
    const body = (await jsonBody(c)) ?? {};
    return await withFiles({ text: body.text, question: body.question, outside: body.outside }, [], texts(body.paths), deps, to);
  }
  let form: Record<string, unknown>;
  try {
    form = await c.req.parseBody({ all: true });
  } catch {
    return { status: 400, error: "expected a multipart form", plain: "What you attached did not arrive whole, so nothing was sent. Try again." };
  }
  const files = [form.files].flat().filter((one): one is File => one instanceof File);
  return await withFiles({ text: form.text, question: typeof form.question === "string" && form.question ? Number(form.question) : undefined, outside: undefined }, files, texts(form.paths), deps, to);
}

async function withFiles(
  said: { text: unknown; question: unknown; outside: unknown },
  files: readonly File[],
  paths: readonly string[],
  deps: Pick<ControlDeps, "ctx" | "secrets">,
  to: { agentId: string; admin: boolean },
): Promise<Sent | NotTaken> {
  const sent: Sent = {
    text: typeof said.text === "string" ? said.text : undefined,
    question: typeof said.question === "number" && Number.isFinite(said.question) ? said.question : undefined,
    outside: typeof said.outside === "string" ? said.outside : undefined,
    given: [],
  };
  if (files.length + paths.length > NOTE_FILES_MAX) return { status: 413, error: `${files.length + paths.length} files and folders, over the limit of ${NOTE_FILES_MAX}`, plain: TOO_MANY };
  if (paths.length > 0 && !to.admin) return { status: 403, error: "only an admin names a path on this machine", plain: "Only an admin can attach what is on Nouride's machine. Attach a file from this device." };
  if (files.length + paths.length === 0) return sent;
  const maxMb = deps.ctx.config.attachments.maxSizeMb;
  for (const file of files) {
    if (file.size === 0) return { status: 400, error: `${file.name} is empty`, plain: emptyPlain(file.name) };
    if (file.size > maxMb * 1024 * 1024) return { status: 413, error: `${file.name} is larger than ${maxMb} MB`, plain: largePlain(file.name, maxMb) };
    sent.given.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
  }
  for (const path of paths) {
    const found = await fromMachine(path.trim(), deps, to.agentId, maxMb);
    if ("status" in found) return found;
    sent.given.push(found);
  }
  return sent;
}

/** A path an admin named: a folder as the place it is, a file with its bytes, checked as any file is that leaves its folder. */
async function fromMachine(named: string, deps: Pick<ControlDeps, "ctx" | "secrets">, agentId: string, maxMb: number): Promise<GivenToNote | NotTaken> {
  const name = basename(named) || named;
  const place = machinePlace(deps, named);
  if ("why" in place) {
    switch (place.why) {
      case "path":
        return { status: 400, error: `${named} is not a full path`, plain: "Name the file or folder by its full path, starting with /." };
      case "held":
        return { status: 400, error: `${named} may hold credentials`, plain: mayHoldPlain(name) };
      case "missing":
        return { status: 400, error: `${named} is not there`, plain: `There is nothing at ${named}, or Nouride cannot see it. Nothing was sent.` };
    }
  }
  if (place.folder) return { folder: place.at };
  let read: Awaited<ReturnType<typeof checkedFile>>;
  try {
    read = await checkedFile(place.at, named, { agentId }, { maxBytes: maxMb * 1024 * 1024, daemonValues: () => deps.secrets.knownValues() });
  } catch (err) {
    return { status: 400, error: err instanceof Error ? err.message : String(err), plain: `Nouride cannot open ${named}, so nothing was sent.` };
  }
  if ("file" in read) return { name, bytes: read.file.buffer };
  switch (read.why) {
    case "empty":
      return { status: 400, error: read.error, plain: emptyPlain(name) };
    case "large":
      return { status: 413, error: read.error, plain: largePlain(name, maxMb) };
    case "credential":
    case "holds":
      return { status: 400, error: read.error, plain: mayHoldPlain(name) };
    default:
      return { status: 400, error: read.error, plain: `${name} could not be read as it is, so nothing was sent.` };
  }
}

function emptyPlain(name: string): string {
  return `${name} is empty, so nothing was sent.`;
}

function largePlain(name: string, maxMb: number): string {
  return `${name} is too large: ${maxMb} MB at most. Nothing was sent.`;
}
