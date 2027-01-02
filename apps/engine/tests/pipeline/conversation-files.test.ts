/**
 * A conversation that is deleted takes the files sent in it along: what its agent was handed, the copy in the folder of
 * one on a coding CLI, what the dashboard uploaded, and their place in the chat's list. They stayed on the disk until
 * their age took them, a month by default, while the question before the delete said that everything goes.
 *
 * The other half is what stays: a file something else still names, and whatever an agent made in its own folder.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { privateWorkspace } from "@nouride/persona";
import { refuseAgentCommands, runAgentCommandsThrough } from "@nouride/runtime";
import type { Gateway, SessionKey } from "@nouride/shared";
import { RECEIVED_FOLDER, placedIn } from "@/modules/attachments/agent-folder.ts";
import { ChatAttachmentIndex } from "@/modules/attachments/chat-attachments.store.ts";
import { AttachmentStore, isStored, sentName } from "@/modules/attachments/store.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { NotesStore } from "@/modules/notes/store.ts";
import { NamedFilesStore } from "@/modules/pipeline/named-files.store.ts";
import { UploadStore } from "@/modules/web/control/uploads.ts";
import { envelope, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench, type Made } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";
import { dashboardChats, LOCAL, PIXEL } from "../web/dashboard-chat.ts";

const dashboard = dashboardChats();

/** What lies under a folder, each file by the name it was sent as. */
function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const found = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => !entry.isDirectory());
  return found.map((entry) => sentName(entry.name).replace(/^up_[0-9a-f]+-/, "")).sort();
}

/** The dashboard, with what its conversations leave on the disk. */
async function chats(options: Parameters<typeof dashboard>[0] = {}) {
  let notes!: NotesStore;
  const h = await dashboard({
    answers: Array.from({ length: 6 }, () => ({ text: "Noted." })),
    ...options,
    deps: (made) => {
      notes = new NotesStore(join(made.dataDir, "notes"));
      return { notes, ...options.deps?.(made) };
    },
  });
  const own = (agentId: string) => privateWorkspace(h.bench.config.daemon.workspaceDir, agentId);
  return {
    ...h,
    notes,
    own,
    /** Files sent to an agent: in a conversation of their own, or in `chatId`. */
    begin: async (names: string[], over: Record<string, unknown> = {}) =>
      await h.say({ agent: "nouva", text: "look at these", attachments: await Promise.all(names.map((name) => h.upload(name))), ...over }),
    /** What is left: of the agent's copies, of the uploads, and on the chat's list. */
    left: (chatId: string, agentId = "nouva") => ({
      stored: files(join(h.bench.dataDir, "attachments", agentId)),
      uploaded: files(h.uploads.dir),
      listed: h.attachmentIndex.recent({ gateway: "web", gatewayId: LOCAL, chatId, chatType: "dm" }, 50).map((file) => file.name).sort(),
    }),
    /** Where an agent's copy of a file lies. */
    pathOf: (chatId: string, name: string) => h.attachmentIndex.recent({ gateway: "web", gatewayId: LOCAL, chatId, chatType: "dm" }, 50).find((file) => file.name === name)!.localPath!,
    forget: async (sessionId: string) => {
      expect((await h.remove(`/sessions/${encodeURIComponent(sessionId)}`)).status).toBe(200);
    },
  };
}
type Chats = Awaited<ReturnType<typeof chats>>;

/** A page, or any other text, of an agent's. */
function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

describe("a deleted conversation's files", () => {
  test("go with it: the agent's copies, the uploads, their place on the chat's list, and the folders they were in", async () => {
    const h = await chats();
    const one = await h.begin(["boat.png", "map.png"]);
    const other = await h.begin(["cat.png"]);
    expect(h.left(one.chatId)).toEqual({ stored: ["boat.png", "cat.png", "map.png"], uploaded: ["boat.png", "cat.png", "map.png"], listed: ["boat.png", "map.png"] });

    await h.forget(one.sessionId);
    expect(h.left(one.chatId)).toEqual({ stored: ["cat.png"], uploaded: ["cat.png"], listed: [] });
    expect(h.left(other.chatId).listed).toEqual(["cat.png"]);
    expect(readdirSync(join(h.bench.dataDir, "attachments", "nouva"))).toHaveLength(1);
  });

  test("stay where it ends any other way: /new, /reset and a rollover", async () => {
    const h = await chats();
    const { chatId } = await h.begin(["boat.png"]);
    for (const mode of ["new", "reset", "rollover"] as const) {
      await h.bench.pipeline.endConversation({ agentId: "nouva", gatewayId: LOCAL, chatId }, mode);
      expect([mode, h.left(chatId)]).toEqual([mode, { stored: ["boat.png"], uploaded: ["boat.png"], listed: ["boat.png"] }]);
    }
  });

  test("go where only the conversation itself named them: in its answer, its notes and a turn before /new", async () => {
    const h = await chats();
    const { chatId, sessionId } = await h.begin(["boat.png"]);
    const path = h.pathOf(chatId, "boat.png");
    await h.say({ chatId, agent: "nouva", text: `crop ${path}` });
    await h.bench.pipeline.endConversation({ agentId: "nouva", gatewayId: LOCAL, chatId }, "new");
    await h.notes.write({ agentId: "nouva", gatewayId: LOCAL, chatId }, "The crop", `Of ${path}`);
    await h.forget(sessionId);
    expect(h.left(chatId)).toEqual({ stored: [], uploaded: [], listed: [] });
  });

  test("one that was kept before files had a name of their own goes too, and stays where it is named by its place", async () => {
    const h = await chats();
    const { chatId, sessionId } = await h.begin(["boat.png"]);
    const folder = dirname(dirname(h.pathOf(chatId, "boat.png")));
    for (const name of ["01-image.jpg", "02-image.jpg"]) write(join(folder, "2026-09-01", name), "old");
    await h.say({ agent: "nero", text: `compare ${join(folder, "2026-09-01", "02-image.jpg")} with yours, not your own 2026-09-01/01-image.jpg` });
    await h.forget(sessionId);
    expect(h.left(chatId).stored).toEqual(["02-image.jpg"]);
  });
});

/** Everything that names a file besides the conversation it was sent in, each with how it comes to. */
const NAMED_BY: Record<string, (h: Chats, path: string) => unknown> = {
  "another conversation's message": (h, path) => h.say({ agent: "nero", text: `compare ${path} with yours` }),
  "another conversation's message, by its name alone": (h, path) => h.say({ agent: "nero", text: `is ${basename(path)} the right one?` }),
  "a turn from before another conversation was started over": async (h, path) => {
    const { chatId, sessionId } = await h.say({ agent: "nero", text: `compare ${path} with yours` });
    expect(h.bench.sessions.kept(sessionId)).toBe(true);
    await h.bench.pipeline.endConversation({ agentId: "nero", gatewayId: LOCAL, chatId }, "reset");
    expect(h.bench.sessions.kept(sessionId)).toBe(false);
  },
  "the last of the hundreds of messages another conversation holds": (h, path) =>
    h.bench.sessions.save({ agentId: "nero", gatewayId: LOCAL, chatId: "elsewhere" }, [...Array.from({ length: 450 }, (_, n) => ({ role: "user" as const, content: `boat ${n}` })), { role: "user", content: `and ${path}` }], 1),
  "another conversation's list of files": (h, path) => void h.attachmentIndex.register({ key: "elsewhere", gateway: "web", gatewayId: LOCAL, chatId: "elsewhere", name: "a boat", mimeType: "image/png", kind: "image", localPath: path, at: 1 }),
  "another conversation's notes": (h, path) => h.notes.write({ agentId: "nero", gatewayId: LOCAL, chatId: "elsewhere" }, "The boats", `The newest is ${path}.`),
  "a line in another room": (h, path) => void h.roomMessages.record({ id: "r1:1", gatewayId: "telegram:main", chatId: "-100200", senderId: "814", text: `see ${path}`, at: Date.now() }),
  "a mission's goal": (h, path) => mission(h, `Trace the outline of ${path}`),
  "a mission's brief": (h, path) => (mission(h, "Trace the outline"), write(join(h.own("nero"), "missions", "msn_0b0a75", "BRIEF.md"), `# The boats\n\nStart from ${path}.\n`)),
  "another agent's artifact": (h, path) => write(join(h.own("nero"), "artifacts", "boats", "pages", "index.html"), `<img src="file://${path}">`),
  "an artifact, by the path of a coding CLI's copy": (h, path) => write(join(h.own("nouva"), "artifacts", "boats", "index.html"), `<img src="../../${RECEIVED_FOLDER}/${basename(dirname(path))}/${basename(path)}">`),
  // Its name begins in the first megabyte and ends in the second.
  "an artifact's data, across its first megabyte": (h, path) => write(join(h.own("nero"), "artifacts", "boats", "data.json"), `${"x".repeat(1024 * 1024 - dirname(path).length - 6)}${path}`),
  "the artifact of an agent whose pack does not load": (h, path) => write(join(h.own("asleep"), "artifacts", "boats", "index.html"), `<img src="file://${path}">`),
  "what a schedule's run has said before the yes it waits for": (h, path) =>
    void h.bench.db.prepare("INSERT INTO cron_runs (id, job_id, started_at, status, state) VALUES ('r1', 'c1', 1, 'waiting', ?)").run(JSON.stringify({ before: [{ said: `The newest is ${path}` }] })),
  "a schedule": (h, path) => void h.bench.db.prepare("INSERT INTO cron_jobs (id, agent_id, name, schedule, payload, created_at) VALUES ('c1', 'nero', 'boats', '{}', ?, 1)").run(JSON.stringify({ kind: "agent", message: `count the boats in ${path}` })),
  "a command that waits for a yes": (h, path) =>
    void h.bench.db.prepare("INSERT INTO approvals (id, agent_id, chat_id, gateway, tool, params, requested_at) VALUES ('a1', 'nero', 'elsewhere', 'web:dashboard', 'exec', ?, 1)").run(JSON.stringify({ command: ["convert", path] })),
  "another conversation's job at work": (h, path) =>
    void h.bench.db.prepare("INSERT INTO jobs (id, agent_id, gateway_id, chat_id, command, cwd, status, log_path, started_at) VALUES ('j1', 'nero', 'web:dashboard', 'elsewhere', ?, '/', 'running', '', 1)").run(`convert ${path} boat.gif`),
  "a message that waits elsewhere": (h, path) => void h.bench.inbox.receive(envelope({ id: "m9", chatId: "814", text: `and ${path}?`, timestamp: Date.now() })),
};

function mission(h: Chats, goal: string): void {
  h.bench.db
    .prepare("INSERT INTO missions (id, agent_id, started_by, gateway_id, chat_id, goal, status, workdir, limit_hours, limit_turns, limit_tokens, created_at, updated_at) VALUES ('msn_0b0a75', 'nero', 'mira', 'web:dashboard', 'elsewhere', ?, 'running', '/', 4, 50, 1000000, 1, 1)")
    .run(goal);
}

describe("a file something else still names stays when its conversation is deleted", () => {
  for (const [what, name] of Object.entries(NAMED_BY)) {
    test(what, async () => {
      const h = await chats();
      const { chatId, sessionId } = await h.begin(["kept.png", "gone.png"]);
      await name(h, h.pathOf(chatId, "kept.png"));
      await h.forget(sessionId);
      expect(h.left(chatId).stored.filter((file) => file === "kept.png" || file === "gone.png")).toEqual(["kept.png"]);
    });
  }

  test("what only looks like one does not keep it: a picture's own bytes, a folder of packages, a mission that is gone", async () => {
    const h = await chats();
    const { chatId, sessionId } = await h.begin(["boat.png"]);
    const path = h.pathOf(chatId, "boat.png");
    write(join(h.own("nero"), "artifacts", "boats", "photo.bin"), `\0\0${path}`);
    write(join(h.own("nero"), "artifacts", "boats", "node_modules", "left", "index.js"), path);
    write(join(h.own("nero"), "missions", "msn_ffff", "BRIEF.md"), path);
    await h.forget(sessionId);
    expect(h.left(chatId).stored).toEqual([]);
  });

  test("nothing goes where what names them could not be read", async () => {
    const h = await chats({ deps: ({ db }) => ({ namedFiles: Object.assign(new NamedFilesStore(db), { rest: () => { throw new Error("database disk image is malformed"); } }) }) });
    const { chatId, sessionId } = await h.begin(["boat.png"]);
    await h.forget(sessionId);
    expect(h.left(chatId)).toMatchObject({ stored: ["boat.png"], uploaded: ["boat.png"] });
  });

  /** Shut to everybody but root, and the way to open it again. */
  const shut = (path: string) => (mkdirSync(path, { recursive: true }), chmodSync(path, 0), () => chmodSync(path, 0o700));
  const none = () => [];
  const through = (prefix: (agent: string, cwd?: string) => string[]) => runAgentCommandsThrough({ prefix, put: none, putUnder: none, getUnder: none });
  /** A page that names `path`, which its agent keeps to itself. */
  const closedPage = (h: Chats, path: string): void => {
    const page = join(h.own("nero"), "artifacts", "boats", "index.html");
    write(page, path);
    chmodSync(page, 0);
  };

  const NOT_LOOKED_THROUGH: Record<string, (h: Chats, path: string) => () => void> = {
    "the agents' folders may not be listed": (h) => shut(dirname(h.own("nero"))),
    "an agent's artifacts cannot be listed for another reason than its rights": (h) => (mkdirSync(h.own("nero"), { recursive: true }), symlinkSync("artifacts", join(h.own("nero"), "artifacts")), () => {}),
    "an agent's notes may not be listed": (h) => shut(join(h.bench.dataDir, "notes", "nero")),
    "the helper runs nothing as the agent that keeps a page to itself": (h, path) => {
      closedPage(h, path);
      through(() => ["/bin/sh", "-c", "exit 125"]);
      return () => runAgentCommandsThrough(null);
    },
    "no helper answered when the daemon started, and an agent keeps a page to itself": (h, path) => {
      closedPage(h, path);
      refuseAgentCommands("it did not answer");
      return () => runAgentCommandsThrough(null);
    },
    "it cannot be seen which agents there are": (h) => {
      const open = [join(h.own("nero"), "artifacts"), h.bench.config.daemon.agentsDir].map(shut);
      return () => open.forEach((again) => again());
    },
  };
  for (const [what, close] of Object.entries(NOT_LOOKED_THROUGH)) {
    test.skipIf(process.getuid?.() === 0)(`nor where ${what}`, async () => {
      const h = await chats();
      const { chatId, sessionId } = await h.begin(["boat.png"]);
      const open = close(h, h.pathOf(chatId, "boat.png"));
      await h.forget(sessionId);
      open();
      expect(h.left(chatId).stored).toEqual(["boat.png"]);
    });
  }

  const OPEN_TO_NOBODY: Record<string, (h: Chats) => string> = {
    "an agent's folder": (h) => h.own("nero"),
    "its artifacts": (h) => join(h.own("nero"), "artifacts"),
    "a folder of one": (h) => join(h.own("nero"), "artifacts", "boats", "pages"),
    // Whose a page is, is asked for one that is closed alone.
    "the agents' packs, with no page closed": (h) => h.bench.config.daemon.agentsDir,
  };
  for (const [what, place] of Object.entries(OPEN_TO_NOBODY)) {
    test.skipIf(process.getuid?.() === 0)(`what neither the daemon nor its agent may open names nothing, and holds back nothing: ${what}`, async () => {
      const h = await chats();
      const { chatId, sessionId } = await h.begin(["boat.png"]);
      const open = shut(place(h));
      await h.forget(sessionId);
      open();
      expect(h.left(chatId).stored).toEqual([]);
    });
  }

  test.skipIf(process.getuid?.() === 0)("only an agent there is gets asked, and once for all it keeps to itself: a command run as another name would make a user of it", async () => {
    const h = await chats();
    const { chatId, sessionId } = await h.begin(["boat.png"]);
    const beside = ["lost+found", ".Trash-1000"];
    for (const page of ["nouva/artifacts/open.html", "nero/artifacts/boats/one.html", "nero/artifacts/boats/two.html"]) write(h.own(page), "");
    for (const page of ["one.html", "two.html"]) chmodSync(h.own(`nero/artifacts/boats/${page}`), 0);
    const open = [...[...beside, "old-things/artifacts/pages", "nero/artifacts/pages"].map(h.own), ...beside.map((name) => join(h.bench.config.daemon.agentsDir, name))].map(shut);
    const asked: string[] = [];
    through((agent, cwd) => (asked.push(agent), ["/bin/sh", "-c", 'cd "$0" && exec "$@"', cwd ?? "/"]));
    await h.forget(sessionId);
    runAgentCommandsThrough(null);
    for (const again of open) again();
    expect({ asked, stored: h.left(chatId).stored }).toEqual({ asked: ["nero"], stored: [] });
  });

  for (const [what, place] of [["a folder", "pages"], ["a page", "pages/one/index.html"]] as const) {
    test.skipIf(process.getuid?.() === 0)(`${what} its agent keeps to itself is looked through as that agent, past its first megabyte too, and holds back no other file`, async () => {
      const h = await chats();
      const { chatId, sessionId } = await h.begin(["boat.png", "map.png", "plan.png"]);
      const boats = join(h.own("nero"), "artifacts", "boats");
      const closed = join(boats, place);
      write(join(boats, "pages", "one", "index.html"), `${h.pathOf(chatId, "map.png")}\n${"x".repeat(2 * 1024 * 1024)}${h.pathOf(chatId, "boat.png")}`);
      // Beside it one that its agent may not open either, which would name the third.
      write(join(boats, "pages", "one", "shut.html"), h.pathOf(chatId, "plan.png"));
      for (const path of [join(boats, "pages", "one", "shut.html"), closed]) chmodSync(path, 0);
      // A stand-in for the helper's client: that agent alone may open what is closed.
      const asNero = `chmod u+rwX '${closed}'; cd "$0" && "$@"; code=$?; chmod 0 '${closed}'; exit $code`;
      through((agent, cwd) => ["/bin/sh", "-c", agent === "nero" ? asNero : "exit 125", cwd ?? "/"]);
      await h.forget(sessionId);
      runAgentCommandsThrough(null);
      chmodSync(closed, 0o700);
      expect(h.left(chatId).stored).toEqual(["boat.png", "map.png"]);
    });
  }

  test.skipIf(process.getuid?.() === 0)("a page neither the daemon nor its agent may open names nothing, and keeps nothing", async () => {
    const h = await chats();
    const { chatId, sessionId } = await h.begin(["boat.png"]);
    closedPage(h, h.pathOf(chatId, "boat.png"));
    await h.forget(sessionId);
    expect(h.left(chatId).stored).toEqual([]);
  });
});

describe("the copies in the folder of an agent on a coding CLI", () => {
  test("go with the files they were made of; one the agent changed, a link it put there and its own files stay", async () => {
    const h = await chats();
    const { chatId, sessionId } = await h.begin(["same.png", "changed.png", "linked.png"]);
    const own = h.own("nouva");
    const paths = ["same.png", "changed.png", "linked.png"].map((name) => h.pathOf(chatId, name));
    // As the intake puts them there for an agent a CLI answers.
    const placed = await placedIn(own, "nouva", paths.map((localPath) => ({ type: "image" as const, mimeType: "image/png", localPath, ref: localPath })));
    const [same, changed, linked] = placed.map((one) => (isStored(one) ? one.openAt! : ""));
    // Of the same length still, and the link leads to the same bytes.
    writeFileSync(changed!, readFileSync(paths[1]!).reverse());
    unlinkSync(linked!);
    write(join(own, "pictures", "notes.md"), "my own");
    copyFileSync(paths[2]!, join(own, "pictures", "linked.png"));
    symlinkSync(join(own, "pictures", "linked.png"), linked!);
    write(join(dirname(same!), "notes.md"), "my own");
    write(join(own, "boat.md"), "my own");

    await h.forget(sessionId);
    expect(h.left(chatId).stored).toEqual([]);
    expect(files(own)).toEqual(["boat.md", "changed.png", "linked.png", "linked.png", "notes.md", "notes.md"]);
    expect(existsSync(same!)).toBe(false);
  });
});

describe("while the chat goes on", () => {
  test("a message that waited behind the deleted conversation is answered with its file, which stays", async () => {
    let arrived = () => false;
    const h = await chats({
      answers: [{ text: "A boat." }, { hang: true }, { text: "A map." }],
      queue: { steer: false },
      // The next turn has its file before the delete comes to the files: the order a loaded machine may have them in.
      deps: ({ dataDir }) => ({ notes: Object.assign(new NotesStore(join(dataDir, "notes")), { clear: async () => (await eventually(() => arrived(), 4_000, "the next file"), 0) }) }),
    });
    const { chatId, sessionId } = await h.begin(["boat.png"]);
    await h.send({ chatId, agent: "nouva", text: "and this?", attachments: [await h.upload("sea.png")] });
    await eventually(() => h.left(chatId).stored.length === 2, 4_000, "the turn at work has its file");
    await h.send({ chatId, agent: "nouva", text: "read the map", attachments: [await h.upload("map.png")] });
    arrived = () => h.left(chatId).stored.includes("map.png");

    await h.forget(sessionId);
    await h.bench.pipeline.idle();
    expect(h.left(chatId)).toEqual({ stored: ["map.png"], uploaded: ["map.png"], listed: ["map.png"] });
    expect(h.bench.turns.forChat(LOCAL, chatId).map((turn) => [turn.status, turn.reply])).toEqual([["done", "A map."]]);
  });

  test("a download still on its way for the turn that is stopped leaves nothing behind", async () => {
    const bot = new FakeGateway("telegram:main", "telegram");
    let more!: ReadableStreamDefaultController<Uint8Array>;
    const late = Promise.withResolvers<Uint8Array>();
    (bot as Gateway).fetchAttachment = async (attachment) =>
      attachment.filename === "late.png" ? await late.promise : { declaredBytes: null, body: new ReadableStream<Uint8Array>({ start: (controller) => void (more = controller).enqueue(PIXEL) }) };
    const h = await telegram([bot]);
    bot.receive(envelope({ text: "look", timestamp: Date.now(), attachments: [{ type: "image", mimeType: "image/png", filename: "slow.png", id: "1" }, { type: "image", mimeType: "image/png", filename: "late.png", id: "2" }] as never }));
    await eventually(() => h.stored("nouva").includes("slow.png.part"), 4_000, "the download to begin");

    await h.forget({ agentId: "nouva", gatewayId: bot.id, chatId: "chat-1" });
    late.resolve(PIXEL);
    try {
      more.close();
    } catch {
      // Let go of already, which is what is wanted of it.
    }
    await h.bench.pipeline.idle();
    expect(h.stored("nouva")).toEqual([]);
  });
});

// ── Chats several of our agents are in ─────────────

let bench: Bench | undefined;
afterEach(() => {
  bench?.dispose();
  bench = undefined;
});

/** Connections on Telegram over the real stores, and files put into their chats as an intake puts them. */
async function telegram(bots: FakeGateway[]) {
  let made!: Made;
  const stores = {} as { attachmentIndex: ChatAttachmentIndex; attachments: AttachmentStore; roomMessages: RoomMessageStore; uploads: UploadStore };
  const agents = ["nouva", "nero"];
  bench = await pipelineBench({
    agents,
    gateways: bots,
    turns: [{ text: "Noted." }],
    config: { gateways: { telegram: Object.fromEntries(bots.map((bot, at) => [bot.id.split(":")[1], { enabled: true, token: `t-${at}`, agent: agents[at] }])) } },
    deps: (from) => {
      made = from;
      const attachmentIndex = new ChatAttachmentIndex(made.db);
      Object.assign(stores, { attachmentIndex, attachments: new AttachmentStore({ rootDir: join(made.dataDir, "attachments"), maxBytes: 1_000_000 }), roomMessages: new RoomMessageStore(made.db), uploads: new UploadStore(join(made.dataDir, "uploads"), attachmentIndex) });
      return { ...stores, namedFiles: new NamedFilesStore(made.db) };
    },
  });
  bench.pipeline.attach();
  const current = bench;
  return {
    bench: current,
    ...stores,
    stored: (agentId: string) => files(join(made.dataDir, "attachments", agentId)),
    /** A conversation there, and a file its agent was handed in it: on the chat's list, as the newest to have a copy. */
    given: async (key: SessionKey, name: string, listed = name) => {
      current.sessions.save(key, [{ role: "user", content: "look" }], 1);
      const ref = stores.attachmentIndex.register({ key: `${key.chatId}:${listed}`, gateway: "telegram", gatewayId: key.gatewayId, chatId: key.chatId, name: listed, mimeType: "text/plain", kind: "file", at: Date.now() })!;
      const outcome = await stores.attachments.store(key, { type: "file", mimeType: "text/plain", filename: name }, async () => new TextEncoder().encode(name), 0);
      if (!isStored(outcome)) throw new Error(outcome.unavailable);
      if (listed === name) stores.attachmentIndex.markStored(ref, outcome.localPath);
      return outcome.localPath;
    },
    /** A line there, which is what tells a group from a one-to-one. */
    heard: (gatewayId: string, chatId: string, text = "hello all") => stores.roomMessages.record({ id: `${gatewayId}:${chatId}:${text}`, gatewayId, chatId, senderId: "814", text, at: Date.now() }),
    listed: (chatId: string, chatType: "dm" | "group", gatewayId = "telegram:a") => stores.attachmentIndex.recent({ gateway: "telegram", gatewayId, chatId, chatType }, 50).map((file) => file.name).sort(),
    forget: (key: SessionKey) => current.pipeline.endConversation(key, "delete"),
  };
}

describe("in a chat several of our agents are in", () => {
  const [A, B] = ["telegram:a", "telegram:b"];
  const both = () => telegram([new FakeGateway(A, "telegram"), new FakeGateway(B, "telegram")]);

  test("a group's list stays while another agent's conversation is there, and the copies it names; the last one takes them all", async () => {
    const h = await both();
    const [nouva, nero] = [{ agentId: "nouva", gatewayId: A!, chatId: "-100200" }, { agentId: "nero", gatewayId: B!, chatId: "-100200" }];
    const shared = await h.given(nouva, "shared.txt");
    // What was said in the group itself keeps nothing of it, by either connection's log.
    for (const bot of [A!, B!]) h.heard(bot, "-100200", `see ${shared}`);
    // Her own copy of a file the list has another agent's copy of.
    await h.given(nouva, "hers.txt", "shared.txt");
    await h.given(nero, "his.txt");
    await h.forget(nouva);
    expect([h.stored("nouva"), h.stored("nero"), h.listed("-100200", "group")]).toEqual([["shared.txt"], ["his.txt"], ["his.txt", "shared.txt"]]);
    await h.forget(nero);
    expect([h.stored("nouva"), h.stored("nero"), h.listed("-100200", "group")]).toEqual([[], [], []]);
  });

  test("an agent at work there for the first time is in it, before its conversation is kept", async () => {
    const h = await both();
    const nouva = { agentId: "nouva", gatewayId: A!, chatId: "-100200" };
    for (const bot of [A!, B!]) h.heard(bot, "-100200");
    await h.given(nouva, "shared.txt");
    h.bench.turns.begin({ sessionId: "ses_nero:telegram:b:-100200", agentId: "nero", gatewayId: B!, chatId: "-100200", prompt: "look" });
    await h.forget(nouva);
    expect([h.stored("nouva"), h.listed("-100200", "group")]).toEqual([["shared.txt"], ["shared.txt"]]);
  });

  test("two one-to-ones under one chat id are two: one's files go, the other's stay", async () => {
    const h = await both();
    const [nouva, nero] = [{ agentId: "nouva", gatewayId: A!, chatId: "814" }, { agentId: "nero", gatewayId: B!, chatId: "814" }];
    await h.given(nouva, "to-nouva.txt");
    await h.given(nero, "to-nero.txt");
    await h.forget(nouva);
    expect([h.stored("nouva"), h.stored("nero"), h.listed("814", "dm", A), h.listed("814", "dm", B)]).toEqual([[], ["to-nero.txt"], [], ["to-nero.txt"]]);
  });

  test("a topic of a group is a chat of its own", async () => {
    const h = await both();
    const [group, topic] = [{ agentId: "nouva", gatewayId: A!, chatId: "-100200" }, { agentId: "nouva", gatewayId: A!, chatId: "-100200:45" }];
    for (const chatId of ["-100200", "-100200:45"]) h.heard(A!, chatId);
    await h.given(group, "in-the-group.txt");
    await h.given(topic, "in-the-topic.txt");
    await h.forget(group);
    expect([h.stored("nouva"), h.listed("-100200", "group"), h.listed("-100200:45", "group")]).toEqual([["in-the-topic.txt"], [], ["in-the-topic.txt"]]);
  });
});

describe("a dashboard room", () => {
  test("deleted, takes every file sent in it, one nobody was asked to read too; a topic of it keeps its own", async () => {
    const h = await chats();
    h.room("r1", ["nouva", "nero"]);
    h.room("t1", ["nouva", "nero"], { of: "r1" });
    h.bench.pipeline.setRoomMention("web", "r1", { requireMention: true }, "mira");
    await h.say({ chatId: "r1", text: "@nouva which boat?", attachments: [await h.upload("boat.png")] });
    await h.say({ chatId: "r1", text: "@nero and this?", attachments: [await h.upload("ferry.png")] });
    await h.say({ chatId: "r1", text: "for later", attachments: [await h.upload("tides.png")] });
    await h.say({ chatId: "t1", text: "@nouva the map", attachments: [await h.upload("map.png")] });
    expect([h.left("r1").stored, h.left("r1", "nero").stored, h.left("r1").uploaded]).toEqual([["boat.png", "map.png"], ["ferry.png"], ["boat.png", "ferry.png", "map.png", "tides.png"]]);

    const gone = await h.remove("/rooms/r1");
    expect([gone.status, ((await gone.json()) as { files: number }).files]).toEqual([200, 3]);
    expect([h.left("r1"), h.left("r1", "nero").stored, h.left("t1").listed]).toEqual([{ stored: ["map.png"], uploaded: ["map.png"], listed: [] }, [], ["map.png"]]);
  });

  test("that is there still keeps its files when one agent's conversation in it is deleted", async () => {
    const h = await chats();
    h.room("r1", ["nouva"]);
    await h.say({ chatId: "r1", text: "@nouva which boat?", attachments: [await h.upload("boat.png")] });
    await h.bench.pipeline.endConversation({ agentId: "nouva", gatewayId: LOCAL, chatId: "r1" }, "delete");
    expect(h.left("r1")).toEqual({ stored: ["boat.png"], uploaded: ["boat.png"], listed: ["boat.png"] });
  });
});
