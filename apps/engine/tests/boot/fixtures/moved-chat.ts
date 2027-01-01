/**
 * An install on disk with a Telegram group in it that Telegram gave another id: what the daemon keeps of a conversation,
 * each part written by what keeps it, and where each part is once the group has moved. For `chat-moves.test.ts`, and
 * for the process that stops the move at each of its steps (`chat-move-stops.ts`).
 */

import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseToml } from "@nouride/runtime";
import { sessionIdFor, type GlobalConfig } from "@nouride/shared";
import { openStores, type Stores } from "@/boot/stores.ts";
import { parseConfig } from "@/modules/config/global/index.ts";
import { STALE_AFTER_MS } from "@/modules/notes/store.ts";

export const GROUP = "-5100";
export const SUPERGROUP = "-1006035";
/** Another group of the same bots, and a chat of another platform whose id happens to be the group's. */
export const OTHER_GROUP = "-51001";
export const MOVE = { platform: "telegram", from: GROUP, to: SUPERGROUP };
/** The group's two bots, each its own agent's. */
export const TALKERS = [
  { agentId: "nova", gatewayId: "telegram:nova" },
  { agentId: "iris", gatewayId: "telegram:iris" },
];

const CONFIG = (root: string): string => `[daemon]
data_dir = "${root}/data"
agents_dir = "${root}/agents"
workspace_dir = "${root}/workspace"

[memory]
dir = "${root}/memory"

[gateways.telegram.nova]
token_secret = "one"

[gateways.telegram.iris]
token_secret = "two"

[alerts]
# The group everyone reads.
gateway = "telegram:iris"
chat_id = "${GROUP}"
`;

/** Nova answers in the group and in another one; Iris in the group by both its ids, as a person wrote who saw the new one. */
const PACKS = {
  nova: `# Nova's own.\n[channels]\n"telegram:nova" = ["${GROUP}", "${OTHER_GROUP}"]\n"discord:main" = ["${GROUP}"]\n`,
  iris: `[channels]\n"telegram:iris" = ["${GROUP}", "${SUPERGROUP}"]\n`,
};

function put(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** The next start over an install, up to where its agents load. */
export async function startOn(root: string): Promise<Stores & { config: GlobalConfig }> {
  const configPath = join(root, "config.toml");
  const config = parseConfig(parseToml<Record<string, unknown>>(readFileSync(configPath, "utf8")));
  const stores = await openStores({ config, configPath, progress: { phase: "" }, agent: () => undefined });
  return { ...stores, config };
}

/** What a conversation has, written for each of these agents by the store that keeps it, each thing named by `word`. */
async function talkIn(stores: Stores, chatId: string, word: string, talkers = TALKERS): Promise<void> {
  for (const { agentId, gatewayId } of talkers) {
    const key = { agentId, gatewayId, chatId };
    const sent = await stores.attachments.store(key, { type: "file", mimeType: "text/plain", filename: `${word}.txt` }, async () => new TextEncoder().encode(`${word} for ${agentId}`), 0);
    if (!("localPath" in sent)) throw new Error("the file was not kept");
    const long = await stores.spill.keep({ agentId, sessionId: sessionIdFor(key), callId: "call_0", toolName: "exec", content: `${word}'s output for ${agentId}\n`.repeat(200), maxTokens: 20 });
    stores.attachmentIndex.register({ key: `${gatewayId} ${chatId} ${word}`, gateway: "telegram", gatewayId, chatId, name: `${word}.txt`, mimeType: "text/plain", kind: "file", localPath: sent.localPath, at: 1 });
    stores.sessions.save(key, [{ role: "user", content: `Look at ${sent.localPath}` }, { role: "assistant", content: long.content }], 10);
    stores.roomMessages.record({ id: "7", gatewayId, chatId, senderId: "814", text: `${word} said`, at: 5 });
    await stores.notes.write(key, `${word}'s task`, `What ${agentId} does.`);
  }
}

/**
 * The install as its daemon left it, with the word of the move written down. `late`: the word came after Nova had
 * talked in the supergroup already, as a chat nobody knew, so the group is filed under its new id and Nova has a
 * conversation under each.
 */
export async function installWithMovedGroup(root: string, late = false): Promise<void> {
  put(join(root, "config.toml"), CONFIG(root));
  for (const [id, text] of Object.entries(PACKS)) put(join(root, "agents", id, "config.toml"), text);
  const stores = await startOn(root);
  // A task nobody wrote for weeks, in the archive beside the notes of each chat there is.
  for (const chatId of late ? [GROUP, SUPERGROUP] : [GROUP]) await stores.notes.write({ ...TALKERS[0]!, chatId }, `Set aside in ${chatId === GROUP ? "the group" : "the supergroup"}`, "It is done.");
  await stores.notes.sweep(Date.now() + STALE_AFTER_MS);
  await talkIn(stores, GROUP, "first");
  await talkIn(stores, OTHER_GROUP, "elsewhere");
  if (late) await talkIn(stores, SUPERGROUP, "since", [TALKERS[0]!]);
  // Said in the supergroup while the group went by both ids.
  else stores.roomMessages.record({ id: `${SUPERGROUP}~7`, gatewayId: "telegram:nova", chatId: GROUP, senderId: "814", text: "after the word", at: 6 });
  await stores.notes.keepPlan({ ...TALKERS[0]!, chatId: GROUP }, "first's task", [{ text: "one", state: "active" }]);
  stores.cron.create({
    agentId: "nova", name: "Digest", trigger: { kind: "every", everyMs: 86_400_000 }, payload: { kind: "agentTurn", message: "Say what is new." }, createdBy: "sam",
    target: { gatewayId: "telegram:nova", chatId: GROUP }, delivery: { mode: "announce", gatewayId: "telegram:iris", chatId: GROUP },
  });
  stores.state.set("groups-told-people", JSON.stringify([`telegram:${GROUP}`, `telegram:${OTHER_GROUP}`, `discord:${GROUP}`]));
  stores.state.set("external-sessions", JSON.stringify({ [`nova|telegram:nova|${GROUP}`]: "s1", [`nova|telegram:nova|${GROUP}|asked`]: "s2", [`nova|telegram:nova|${OTHER_GROUP}`]: "s3" }));
  stores.state.set("cli-left-running", JSON.stringify({ "nova|s1": { agentId: "nova", gatewayId: "telegram:nova", chatId: GROUP }, "nova|s3": { agentId: "nova", gatewayId: "telegram:nova", chatId: OTHER_GROUP } }));
  stores.chatMoves.told({ ...MOVE, knownAs: late ? SUPERGROUP : GROUP });
  stores.db.close();

  const memory = join(root, "memory");
  put(join(memory, "groups", "garden.md"), `---\ntype: group\nchat: telegram:nova:${GROUP}\n---\n\nWhere the garden is planned.\n`);
  put(join(memory, "shared.md"), `---\ntype: shared\n---\n\n## Garden\n- The tap is behind the shed, says ${GROUP}. ([[x]]) {sam, in telegram:iris:${GROUP}}\n- Roses by the gate. ([[x]]) {in telegram:nova:${OTHER_GROUP}}\n- Slow on Sundays. ([[x]]) {in discord:main:${GROUP}}\n`);
  put(join(memory, ".deleted.json"), `${JSON.stringify({ [`telegram:nova:${GROUP}`]: "2026-12-30T03:00:00.999Z" })}\n`);
}

/** Every file under a folder, by its path in it, as what it holds. */
export function filesUnder(root: string, folder = ""): Record<string, string> {
  return Object.assign(
    {},
    ...readdirSync(join(root, folder)).map((name) => {
      const path = join(folder, name);
      return statSync(join(root, path)).isDirectory() ? filesUnder(root, path) : { [path]: readFileSync(join(root, path), "utf8") };
    }),
  ) as Record<string, string>;
}
