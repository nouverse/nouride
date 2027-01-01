/**
 * `send`: which chat `to` means, and that nothing is asked or sent when it means none (0.7.23).
 *
 * The resolver is pure, so each rule is a row here — a person's key or name, a group's name, an address, several
 * matches narrowed to one, too many, none, the chat it is in, and another agent's connection. Then the tool's gate and
 * its run, with a fake `post`: an unresolved `to` is refused before a person is asked, a resolved one is asked about by
 * where it goes, no `to` at all is the list read with nobody asked, and the audit keeps where and how long, never the
 * words.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { Tool, ToolContext } from "@nouride/shared";
import { filesToSend } from "@/modules/tools/builtins/attach.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { resolveToolset } from "@/modules/tools/registry.ts";
import { fakeAgent, sendTo } from "../helpers.ts";
import { resolveSendTarget, type ReachableChat, type SendTargets } from "@/modules/tools/builtins/send-message.ts";

const gadingDm: ReachableChat = { gatewayId: "telegram:main", chatId: "814", platform: "telegram", kind: "dm", people: [{ key: "gading", name: "Gading" }], lastActive: 300 };
const miraTelegram: ReachableChat = { gatewayId: "telegram:main", chatId: "555", platform: "telegram", kind: "dm", people: [{ key: "mira", name: "Mira Wati" }], lastActive: 200 };
const miraWhatsapp: ReachableChat = { gatewayId: "whatsapp:main", chatId: "62811@s.whatsapp.net", platform: "whatsapp", kind: "dm", people: [{ key: "mira", name: "Mira Wati" }], lastActive: 100 };
const family: ReachableChat = { gatewayId: "whatsapp:main", chatId: "1203@g.us", platform: "whatsapp", kind: "group", title: "Keluarga Besar", people: [{ key: "mira", name: "Mira Wati" }, { name: "Budi" }], lastActive: 250 };

const targets: SendTargets = { chats: [gadingDm, family, miraTelegram, miraWhatsapp], othersGateways: ["telegram:nox"] };
/** A call with no file reads none. */
const NO_FILES = async () => ({ files: [] });
/** Asked from `gadingDm`, a Telegram one-to-one. */
const here = { gatewayId: "telegram:main", chatId: "814", gateway: "telegram" };

const chatOf = (to: string, from = here, within = targets) => {
  const found = resolveSendTarget(to, within, from);
  return found.ok ? `${found.chat.gatewayId}:${found.chat.chatId}` : `refused: ${found.reason}`;
};

describe("what `to` means", () => {
  test("an address is that chat", () => {
    expect(chatOf("whatsapp:main:1203@g.us")).toBe("whatsapp:main:1203@g.us");
  });

  test("an address from before its platform gave the chat another id is that chat, and the chat it is in says so by either", () => {
    const garden: ReachableChat = { gatewayId: "telegram:main", chatId: "-1006035", otherId: "-5100", platform: "telegram", kind: "group", title: "Garden", people: [], lastActive: 1 };
    const within = { chats: [gadingDm, garden], othersGateways: [] };
    for (const address of ["telegram:main:-1006035", "telegram:main:-5100"]) {
      expect(chatOf(address, here, within)).toBe("telegram:main:-1006035");
      expect(chatOf(address, { ...here, chatId: garden.chatId }, within)).toStartWith("refused: that is the chat you are in");
    }
    expect(chatOf("telegram:main:-51001", here, within)).toStartWith("refused: No chat");
  });

  test("a group's name, however it is cased or spaced, is that group", () => {
    expect(chatOf("keluarga besar")).toBe("whatsapp:main:1203@g.us");
    expect(chatOf("Keluarga-Besar")).toBe("whatsapp:main:1203@g.us");
  });

  test("a group named by an emoji alone is that group and no other, and a sign that names none matches none", () => {
    const heart: ReachableChat = { ...family, chatId: "1@g.us", title: "❤️" };
    const ball: ReachableChat = { gatewayId: "telegram:main", chatId: "-200", platform: "telegram", kind: "group", title: "⚽", people: [], lastActive: 1 };
    const within = { chats: [heart, ball], othersGateways: [] };
    const fromWhatsapp = { gatewayId: "whatsapp:main", chatId: "62811@s.whatsapp.net", gateway: "whatsapp" };
    expect(chatOf("⚽", fromWhatsapp, within)).toBe("telegram:main:-200");
    expect(chatOf("❤️", here, within)).toBe("whatsapp:main:1@g.us");
    expect(chatOf("🎉", fromWhatsapp, within)).toStartWith('refused: No chat you can reach is "🎉".');
    expect(chatOf("🎉", fromWhatsapp, { chats: [heart], othersGateways: [] })).toStartWith("refused: No chat");
  });

  test("a name written as the group writes it is that group, before another that differs from it in signs alone", () => {
    const plain: ReachableChat = { ...family, chatId: "3@g.us", title: "C" };
    const plus: ReachableChat = { gatewayId: "telegram:main", chatId: "-300", platform: "telegram", kind: "group", title: "C++", people: [], lastActive: 1 };
    const within = { chats: [plain, plus], othersGateways: [] };
    expect(chatOf(" C++ ", { gatewayId: "whatsapp:main", chatId: "x", gateway: "whatsapp" }, within)).toBe("telegram:main:-300");
    expect(chatOf("C", here, within)).toBe("whatsapp:main:3@g.us");
  });

  test("a name that means a person on the list is never taken for a stranger or a group that writes it so: they are listed", () => {
    const rina: ReachableChat = { ...miraTelegram, people: [{ key: "rina", name: "Rina Wijaya" }] };
    const stranger: ReachableChat = { ...miraWhatsapp, chatId: "628999@s.whatsapp.net", people: [{ name: "Rina" }] };
    const group: ReachableChat = { ...family, title: "Rina" };
    for (const other of [stranger, group]) {
      const answer = chatOf("Rina", here, { chats: [other, rina], othersGateways: [] });
      expect(answer).toStartWith('refused: "Rina" has 2 chats you can reach');
      expect(answer).toContain("`telegram:main:555`");
      expect(answer).toContain(`\`${other.gatewayId}:${other.chatId}\``);
    }
    // Alone, each is still found by it.
    expect(chatOf("Rina", here, { chats: [rina], othersGateways: [] })).toBe("telegram:main:555");
    expect(chatOf("Rina", here, { chats: [stranger], othersGateways: [] })).toBe("whatsapp:main:628999@s.whatsapp.net");
  });

  test("a person's key is taken as the list says it, with its underscore", () => {
    const mary: ReachableChat = { ...miraTelegram, chatId: "900", people: [{ key: "mary_jane", name: "Mary" }] };
    const within = { chats: [mary], othersGateways: [] };
    expect(chatOf("mary_jane", here, within)).toBe("telegram:main:900");
    expect(chatOf("Mary_Jane", here, within)).toBe("telegram:main:900");
  });

  test("a vowel written as a mark is a part of the name: a person whose name differs in it alone is somebody else", () => {
    const within = (name: string): SendTargets => ({ chats: [{ ...gadingDm, chatId: "901", people: [{ name }] }], othersGateways: [] });
    const from = { gatewayId: "whatsapp:main", chatId: "62811@s.whatsapp.net", gateway: "whatsapp" };
    expect(chatOf("กัน", from, within("กิน"))).toStartWith('refused: No chat you can reach is "กัน".');
    expect(chatOf("मीरा", from, within("मारी"))).toStartWith("refused: No chat");
    expect(chatOf("กิน", from, within("กิน"))).toBe("telegram:main:901");
    // What an accent or an emoji adds to a sign is none of it.
    expect(chatOf("rene", from, within("René ❤️"))).toBe("telegram:main:901");
    expect(chatOf("tim 1", from, within("Tim 1️⃣"))).toBe("telegram:main:901");
  });

  test("a person's key or name is their one-to-one, when they have one", () => {
    const one = { chats: [gadingDm, miraWhatsapp], othersGateways: [] };
    expect(chatOf("mira", here, one)).toBe("whatsapp:main:62811@s.whatsapp.net");
    expect(chatOf("Mira Wati", here, one)).toBe("whatsapp:main:62811@s.whatsapp.net");
  });

  test("a person with several one-to-ones is not guessed at — not even this connection's: the answer lists them", () => {
    // Live: "to my WhatsApp" went to the operator's second Telegram account, which shared the request's connection.
    const answer = chatOf("mira");
    expect(answer).toStartWith('refused: "mira" has 2 chats you can reach');
    expect(answer).toContain("`telegram:main:555`");
    expect(answer).toContain("`whatsapp:main:62811@s.whatsapp.net`");
  });

  test("groups of one name: this connection, this platform, then the one already talked in; still several, listed", () => {
    const other: ReachableChat = { ...family, gatewayId: "telegram:main", chatId: "-100", platform: "telegram" };
    expect(chatOf("keluarga besar", here, { chats: [family, other], othersGateways: [] })).toBe("telegram:main:-100");
    const quiet: ReachableChat = { ...family, chatId: "777@g.us", lastActive: 0 };
    expect(chatOf("keluarga besar", here, { chats: [family, quiet], othersGateways: [] })).toBe("whatsapp:main:1203@g.us");
    const twice = { chats: [family, { ...family, chatId: "778@g.us" }], othersGateways: [] };
    const answer = chatOf("keluarga besar", here, twice);
    expect(answer).toStartWith('refused: "keluarga besar" could be 2 chats.');
    expect(answer).toContain("`whatsapp:main:778@g.us`");
  });

  test("nothing it can reach: refused with the chats it can, addresses and keys", () => {
    const answer = chatOf("grup wa");
    expect(answer).toContain('No chat you can reach is "grup wa".');
    expect(answer).toContain('`whatsapp:main:1203@g.us`: the whatsapp group "Keluarga Besar" (Mira Wati, Budi)');
    expect(answer).toContain('`telegram:main:555`: the telegram one-to-one with Mira Wati · to: "mira"');
  });

  test("an address of a chat it never talked in is not reachable, even on its own connection", () => {
    expect(chatOf("telegram:main:999")).toContain('No chat you can reach is "telegram:main:999"');
  });

  test("another agent's connection is refused as such", () => {
    expect(chatOf("telegram:nox:555")).toBe("refused: telegram:nox is another agent's connection, and you only send through your own");
  });

  test("the chat it is in is a reply, not a message — by address or by name", () => {
    expect(chatOf("telegram:main:814")).toContain("that is the chat you are in");
    expect(chatOf("gading")).toContain("that is the chat you are in");
  });

  test("an empty `to` lists the chats", () => {
    expect(chatOf("  ")).toContain("`to` is empty.");
  });

  test("with no chat to reach, it says where a message can go by the People list's name, not a config table's", () => {
    const answer = chatOf("mira", here, { chats: [], othersGateways: [] });
    expect(answer).toContain("you can only send into a chat you have already talked in, or to a person on the People list through a connection of your own.");
    expect(answer).not.toContain("[[people]]");
  });
});

describe("the tool", () => {
  const ctx = { agentId: "nouva", gatewayId: "telegram:main", chatId: "814", gateway: "telegram", senderId: "814", chatType: "dm" } as ToolContext;

  function tool(post: (chat: ReachableChat, text: string) => { ok: true } | { ok: false; reason: string } = () => ({ ok: true })) {
    const posted: { chat: string; text: string }[] = [];
    const made = sendTo({
      targets: () => targets,
      post: async (_ctx, chat, text) => {
        posted.push({ chat: `${chat.gatewayId}:${chat.chatId}`, text });
        return post(chat, text);
      },
      readFiles: NO_FILES,
    });
    return { made, posted };
  }

  test("asks, naming where it goes; never grantable for good", () => {
    const decision = tool().made.gate!({ to: "keluarga besar", text: "Rapat jam 7." }, ctx);
    expect(decision).toEqual({ action: "ask", grantable: false, reason: 'it sends a message to the whatsapp group "Keluarga Besar" (Mira Wati, Budi), outside this conversation' });
  });

  test("an unknown `to` or no text is refused before anybody is asked", () => {
    const { made } = tool();
    expect(made.gate!({ to: "grup wa", text: "x" }, ctx).action).toBe("refuse");
    expect(made.gate!({ to: "mira", text: "  " }, ctx)).toEqual({ action: "refuse", reason: "`text` is empty" });
  });

  test("no `to` is the call for the list: read with nobody asked, nothing sent, and not a failed step", async () => {
    // Live: while an unknown `to` was the only way to see the chats, agents on two models sent `to: "list"`, `text: "test"`.
    const { made, posted } = tool();
    expect(made.gate!({}, ctx)).toEqual({ action: "run", via: "ceiling" });
    // A scheduled job's run reads it the same way: its guard is on what is sent, and this sends nothing.
    expect(made.gate!({}, { ...ctx, sendsTo: { gatewayId: "web:dashboard", chatId: "web-1" } })).toEqual({ action: "run", via: "ceiling" });
    expect(made.sendsOut!({}, ctx)).toBeNull();
    const result = await made.execute({}, ctx);
    expect(result.isError).toBe(false);
    expect(result.content).toStartWith("Nothing was sent: there was no `to`. Give `to` one of these addresses, a person's key, or a group's name:");
    expect(result.content).toContain('- `whatsapp:main:1203@g.us`: the whatsapp group "Keluarga Besar" (Mira Wati, Budi)');
    expect(posted).toEqual([]);
  });

  test("a `text` with no `to` beside it goes nowhere: the list, and the words that nothing was sent", async () => {
    const { made, posted } = tool();
    expect(made.gate!({ to: " ", text: "Rapat jam 7." }, ctx).action).toBe("run");
    const result = await made.execute({ to: " ", text: "Rapat jam 7." }, ctx);
    expect(result).toMatchObject({ isError: false });
    expect(result.content).toStartWith("Nothing was sent: there was no `to`.");
    expect(posted).toEqual([]);
  });

  test("the schema requires neither field and says how the list is had, never that an unknown `to` gives it", () => {
    const { definition } = tool().made;
    const parameters = definition.parameters as { required: string[]; properties: { to: { description: string } } };
    // A required `text` would have to be made up for the list, and a required `to` is the made-up recipient again.
    expect(parameters.required).toEqual([]);
    expect(definition.description).toEndWith("Words for this chat are your reply, never this tool. With no arguments it lists the chats you can reach.");
    expect(parameters.properties.to.description).toEndWith("Left out: this chat.");
    expect(definition.description).not.toContain("unknown `to`");
  });

  test("sends to the chat `to` resolved to, and says so", async () => {
    const { made, posted } = tool();
    const result = await made.execute({ to: "telegram:main:555", text: "Jangan lupa obatnya." }, ctx);
    expect(result.isError).toBe(false);
    expect(posted).toEqual([{ chat: "telegram:main:555", text: "Jangan lupa obatnya." }]);
    // Said to be done, so the agent does not go and check: live, it read the daemon's database to confirm a send.
    expect(result.content).toStartWith("Delivered to the telegram one-to-one with Mira Wati: the platform took it, so there is nothing to check.");
  });

  test("a send the platform refused is an error the model reads", async () => {
    const { made } = tool(() => ({ ok: false, reason: "whatsapp did not take it" }));
    const result = await made.execute({ to: "keluarga besar", text: "x" }, ctx);
    expect(result).toMatchObject({ isError: true, content: 'Not sent to the whatsapp group "Keluarga Besar" (Mira Wati, Budi): whatsapp did not take it' });
  });

  test("the audit keeps where and how long, not the words", () => {
    expect(tool().made.auditArgs!({ to: "keluarga besar", text: "Rapat jam 7." }, ctx)).toEqual({ to: "keluarga besar", chat: "whatsapp:main:1203@g.us", chars: 12 });
  });
});

/**
 * A file goes where a message goes: `path` and `paths`, read by `send`'s own reader (`filesToSend`) against real
 * files, so its checks are the ones that hold here: the agent's folders, the size cap, a credential's file or value.
 * One that cannot go is refused before a person is asked.
 */
describe("a file goes where a message goes", () => {
  const dir = mkdtempSync(join(tmpdir(), "nouride-sendmessage-"));
  const outside = mkdtempSync(join(tmpdir(), "nouride-sendmessage-outside-"));
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });
  writeFileSync(join(dir, "laporan.pdf"), "%PDF-1.4 laporan");
  writeFileSync(join(dir, "satu.png"), Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"));
  writeFileSync(join(dir, "dua.png"), Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"));
  writeFileSync(join(dir, "besar.txt"), "x".repeat(4096));
  writeFileSync(join(dir, "kunci.txt"), "deploy with tok-4f9a2c71e0");
  mkdirSync(join(dir, ".aws"));
  writeFileSync(join(dir, ".aws", "credentials"), "[default]\naws_access_key_id = AKIAEXAMPLE\n");
  writeFileSync(join(outside, "lain.pdf"), "%PDF-1.4 lain");

  const ctx = { agentId: "nouva", gatewayId: "telegram:main", chatId: "814", gateway: "telegram", senderId: "814", chatType: "dm", workspaceRoots: [dir], callId: "c1" } as ToolContext;

  function tool(post: () => { ok: true } | { ok: false; reason: string; textArrived?: true } = () => ({ ok: true })) {
    const posted: { chat: string; text: string; files: string[] }[] = [];
    let reads = 0;
    const made = sendTo({
      targets: () => targets,
      post: async (_ctx, chat, text, files) => {
        posted.push({ chat: `${chat.gatewayId}:${chat.chatId}`, text, files: files.map((file) => `${file.filename}:${file.type}:${file.size}`) });
        return post();
      },
      readFiles: (paths, toolCtx) => ((reads += 1), filesToSend(paths, toolCtx, { maxBytes: 1024, childEnv: () => ({ DEPLOY_TOKEN: "tok-4f9a2c71e0" }) })),
    });
    /** As the caller runs a call: what its gate needs first, its gate, and its run where the gate does not refuse. */
    const call = async (args: Record<string, unknown>) => {
      await made.beforeGate?.(args, ctx);
      const decision = made.gate!(args, ctx);
      return { decision, result: decision.action === "refuse" ? null : await made.execute(args, ctx) };
    };
    return { made, posted, call, reads: () => reads };
  }

  test("a file to another chat: asked about by its name and where it goes, then posted with the words as they were given", async () => {
    const { posted, call } = tool();
    const { decision, result } = await call({ to: "keluarga besar", text: "Ini laporannya.", path: join(dir, "laporan.pdf") });
    expect(decision).toEqual({ action: "ask", grantable: false, reason: 'it sends a message with `laporan.pdf` to the whatsapp group "Keluarga Besar" (Mira Wati, Budi), outside this conversation' });
    expect(posted).toEqual([{ chat: "whatsapp:main:1203@g.us", text: "Ini laporannya.", files: ["laporan.pdf:file:16"] }]);
    expect(result).toMatchObject({ isError: false });
    expect(result!.content).toStartWith('Delivered to the whatsapp group "Keluarga Besar" (Mira Wati, Budi), with `laporan.pdf`: the platform took it');
    expect(result!.content).toContain("The file is kept with that chat's files, to open there.");
  });

  test("a relative path is found in the agent's folder, as `send` finds it", async () => {
    const { posted, call } = tool();
    expect((await call({ to: "telegram:main:555", text: "x", path: "laporan.pdf" })).result).toMatchObject({ isError: false });
    expect(posted.map((one) => one.files)).toEqual([["laporan.pdf:file:16"]]);
  });

  test("several go as one set, in the order given: `path` first, then `paths`", async () => {
    const { made, posted, call } = tool();
    const args = { to: "keluarga besar", text: "Fotonya.", paths: [join(dir, "satu.png"), join(dir, "dua.png")] };
    const { decision, result } = await call(args);
    expect(decision).toMatchObject({ action: "ask", reason: 'it sends a message with 2 files (`satu.png`, `dua.png`) to the whatsapp group "Keluarga Besar" (Mira Wati, Budi), outside this conversation' });
    expect(posted).toEqual([{ chat: "whatsapp:main:1203@g.us", text: "Fotonya.", files: ["satu.png:image:16", "dua.png:image:16"] }]);
    expect(result!.content).toContain("with `satu.png`, `dua.png`:");
    expect(result!.content).toContain("The files are kept with that chat's files, to open there.");
    expect(made.auditArgs!(args, ctx)).toEqual({ to: "keluarga besar", chat: "whatsapp:main:1203@g.us", chars: 8, files: ["satu.png", "dua.png"] });
    expect(made.sendsOut!(args, ctx)).toEqual({ what: 'sends a message with 2 files (`satu.png`, `dua.png`) to the whatsapp group "Keluarga Besar" (Mira Wati, Budi)', to: ["chat:whatsapp:main:1203@g.us"] });
    await call({ to: "keluarga besar", text: "Semua.", path: join(dir, "laporan.pdf"), paths: [join(dir, "dua.png")] });
    expect(posted[1]!.files).toEqual(["laporan.pdf:file:16", "dua.png:image:16"]);
  });

  test("a file that cannot go is refused before anybody is asked, and nothing is posted: a credential's file, a credential's value, over the size cap, outside the agent's folders, not there", async () => {
    const { posted, call } = tool();
    const refusal = async (path: string) => {
      const { decision, result } = await call({ to: "keluarga besar", text: "x", path });
      expect(result).toBeNull();
      return decision.action === "refuse" ? decision.reason : `not refused: ${decision.action}`;
    };
    expect(await refusal(join(dir, ".aws", "credentials"))).toContain("Nothing was sent: `");
    expect(await refusal(join(dir, ".aws", "credentials"))).toContain("credential");
    expect(await refusal(join(dir, "kunci.txt"))).toContain("contains the value of a credential");
    expect(await refusal(join(dir, "besar.txt"))).toContain("is 4KB, over the 1KB limit for this install");
    expect(await refusal(join(outside, "lain.pdf"))).toContain("is outside the directories you may use");
    expect(await refusal(join(dir, "tidak-ada.pdf"))).toContain("does not exist");
    // One bad file of a set, and none of the set goes.
    const set = await call({ to: "keluarga besar", text: "x", paths: [join(dir, "satu.png"), join(dir, "kunci.txt")] });
    expect(set.decision).toMatchObject({ action: "refuse" });
    expect(posted).toEqual([]);
  });

  test("read again at the send: a file that changed after the yes is checked as it is then", async () => {
    const { made, posted } = tool();
    const moving = join(dir, "catatan.txt");
    writeFileSync(moving, "aman");
    const args = { to: "keluarga besar", text: "x", path: moving };
    await made.beforeGate?.(args, ctx);
    expect(made.gate!(args, ctx).action).toBe("ask");
    writeFileSync(moving, "sekarang berisi tok-4f9a2c71e0");
    const result = await made.execute(args, ctx);
    expect(result).toMatchObject({ isError: true });
    expect(result.content).toContain("contains the value of a credential");
    expect(posted).toEqual([]);
  });

  test("a file with no words is refused: it goes with the text it arrives under", async () => {
    const { posted, call, reads } = tool();
    const { decision } = await call({ to: "keluarga besar", text: " ", path: join(dir, "laporan.pdf") });
    expect(decision).toEqual({ action: "refuse", reason: "`text` is empty: a file goes with the words it arrives under" });
    expect(reads()).toBe(0);
    expect(posted).toEqual([]);
  });

  test("an unknown `to` is refused with the list, and its file is never read", async () => {
    const { call, reads } = tool();
    expect((await call({ to: "grup wa", text: "x", path: join(dir, "laporan.pdf") })).decision.action).toBe("refuse");
    expect(reads()).toBe(0);
  });

  test("the words arrived and the file did not: said as that, and as an error", async () => {
    const { call } = tool(() => ({ ok: false, reason: "whatsapp refused the file: too large", textArrived: true }));
    const { result } = await call({ to: "keluarga besar", text: "x", path: join(dir, "laporan.pdf") });
    expect(result).toEqual({ isError: true, content: 'The message arrived in the whatsapp group "Keluarga Besar" (Mira Wati, Budi) and is in your conversation there, and its file did not: whatsapp refused the file: too large' });
  });

  test("the schema offers `path` and `paths` beside `text`, and requires none", () => {
    const parameters = tool().made.definition.parameters as { required: string[]; properties: Record<string, { type: string; description: string }> };
    expect(Object.keys(parameters.properties)).toEqual(["to", "text", "path", "paths", "url"]);
    expect(parameters.properties.text!.description).toBe("With `to`, the message, exactly as it should arrive. With a file, its caption: a short line saying what it is, not its contents.");
    expect(parameters.properties.paths!.type).toBe("array");
    expect(parameters.required).toEqual([]);
  });
});

describe("in a mission's turn", () => {
  // A mission's own conversation is nobody's chat. Its person is in the chat it reports to: here, a Telegram one-to-one.
  const inMission = { agentId: "nouva", gatewayId: "web:mission", chatId: "msn_abc", gateway: "web", senderId: "814", chatType: "dm" } as ToolContext;
  const gadingWeb: ReachableChat = { gatewayId: "web:dashboard", chatId: "web-1", platform: "web", kind: "dm", people: [{ key: "gading", name: "Gading" }], lastActive: 400 };
  // The dashboard chat was used last, so it is the list's first line by its order alone.
  const known: SendTargets = { chats: [gadingWeb, gadingDm, family], othersGateways: [] };

  function tool(reportsTo: { gatewayId: string; chatId: string } | null = { gatewayId: "telegram:main", chatId: "814" }) {
    const posted: string[] = [];
    const asked: string[] = [];
    const made = sendTo({
      targets: () => known,
      post: async (_ctx, chat) => (posted.push(`${chat.gatewayId}:${chat.chatId}`), { ok: true }),
      reportsTo: (ctx) => (asked.push(`${ctx.gatewayId}:${ctx.chatId}`), reportsTo),
      readFiles: NO_FILES,
    });
    return { made, posted, asked };
  }

  test("the list begins with the chat the mission reports to, and says it is", async () => {
    const { made, asked } = tool();
    const list = (await made.execute({}, inMission)).content.split("\n");
    expect(list[1]).toBe('- `telegram:main:814`: the telegram one-to-one with Gading · to: "gading" · this mission reports here, and its person reads it');
    expect(list[2]).toBe('- `web:dashboard:web-1`: the web one-to-one with Gading · to: "gading"');
    expect(list).toHaveLength(4);
    // Asked of the turn the call is in, which is the mission's.
    expect(asked).toContain("web:mission:msn_abc");
  });

  test("a name with several chats lists them the same way: the mission's first and marked", () => {
    const refused = tool().made.gate!({ to: "gading", text: "Mermaid, yes or no?" }, inMission);
    expect(refused.action).toBe("refuse");
    const lines = (refused as { reason: string }).reason.split("\n");
    expect(lines[0]).toStartWith('"gading" has 2 chats you can reach.');
    expect(lines[1]).toEndWith("· this mission reports here, and its person reads it");
    expect(lines[1]).toStartWith("- `telegram:main:814`");
  });

  test("a message to another chat is sent, and its result says where the mission reports and that an answer there never reaches it", async () => {
    const { made, posted } = tool();
    const result = await made.execute({ to: "web:dashboard:web-1", text: "Mermaid, yes or no?" }, inMission);
    expect(posted).toEqual(["web:dashboard:web-1"]);
    expect(result.isError).toBe(false);
    expect(result.content).toEndWith(
      'so you will have it when somebody answers. This mission reports to the telegram one-to-one with Gading, not there: an answer in that chat does not come back to the mission. A question for its person goes through `mission` action "ask".',
    );
  });

  test("a message to the mission's own chat says nothing more, and a turn that is no mission's is as it was", async () => {
    const { made } = tool();
    const home = await made.execute({ to: "telegram:main:814", text: "Item 3 is pushed." }, inMission);
    expect(home.content).toEndWith("so you will have it when somebody answers.");

    const chat = tool(null);
    const inChat = { ...inMission, gatewayId: "whatsapp:main", chatId: "1203@g.us", gateway: "whatsapp" } as ToolContext;
    const list = (await chat.made.execute({}, inChat)).content;
    expect(list).not.toContain("this mission reports here");
    expect(list.split("\n")[1]).toStartWith("- `web:dashboard:web-1`");
    expect((await chat.made.execute({ to: "web:dashboard:web-1", text: "hi" }, inChat)).content).toEndWith("so you will have it when somebody answers.");
  });
});

describe("in a toolset", () => {
  const agentWith = (approvalRequired: string[]) => fakeAgent({ config: { ...fakeAgent().config, tools: { enabled: ["send"], approvalRequired, blocked: [] } } });
  const registry = new Map<string, Tool>([["send", sendTo({ targets: () => targets, post: async () => ({ ok: true }), readFiles: NO_FILES })]]);
  const resolved = (approvalRequired: string[] = []) => resolveToolset(agentWith(approvalRequired), registry, DEFAULT_CONFIG.security);

  test("asks whatever the pack's approval_required says: its own gate decides", () => {
    const ctx = { agentId: "nouva", gatewayId: "telegram:main", chatId: "814", gateway: "telegram" } as ToolContext;
    expect(resolved().gate("send", { to: "keluarga besar", text: "hai" }, ctx).action).toBe("ask");
    expect(resolved(["send"]).gate("send", { to: "keluarga besar", text: "hai" }, ctx)).toMatchObject({ action: "ask", grantable: false });
  });
});
