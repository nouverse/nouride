/**
 * Somebody in People by the phone number or the username a person knows, whose messages carry an id nobody wrote down.
 *
 * WhatsApp delivers most people under a hidden id with their number beside it, and Telegram and Discord under digits
 * with the username beside them. Somebody added by hand was a stranger to the agent for good: the entry held one id,
 * every message the other, and nothing on any page said which one was missing.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MessageEnvelope, Person } from "@nouride/shared";
import { accountToLearn, learnAccounts } from "@/modules/config/settings/learn-account.ts";
import { readPeopleDir } from "@/modules/people/files.ts";
import { envelope, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

const NUMBER = "6281234567890@s.whatsapp.net";
const HIDDEN = "100000000000001@lid";

const mira = (...ids: string[]): Person => ({ key: "mira", name: "Mira", ids });
const from = (gatewayId: string, senderId: string, ...senderAlso: string[]) => ({ gatewayId, senderId, senderAlso });

describe("what a message adds to somebody in People", () => {
  const learnt = (people: Person[], message: Parameters<typeof accountToLearn>[1]) => accountToLearn(people, message)?.ids ?? null;

  test("the id it came under, where they are there by the other one, whichever of the two that is", () => {
    expect(learnt([mira("telegram:5", `whatsapp:${NUMBER}`)], from("whatsapp:main", HIDDEN, NUMBER))).toEqual(["telegram:5", `whatsapp:${NUMBER}`, `whatsapp:${HIDDEN}`]);
    expect(learnt([mira(`whatsapp:${HIDDEN}`)], from("whatsapp:main", NUMBER, HIDDEN))).toEqual([`whatsapp:${HIDDEN}`, `whatsapp:${NUMBER}`]);
  });

  test("a username makes way for the account that writes under it, so whoever is given the name later is nobody", () => {
    expect(learnt([mira("telegram:@sam_lee", "web:usr_1")], from("telegram:main", "5550001111", "@sam_lee"))).toEqual(["web:usr_1", "telegram:5550001111"]);
    expect(learnt([mira("telegram:@sam_lee", "telegram:5550001111")], from("telegram:main", "5550001111", "@sam_lee"))).toEqual(["telegram:5550001111"]);
    expect(learnt([mira("telegram:5550001111")], from("telegram:main", "5550002222", "@sam_lee"))).toBeNull();
  });

  test("nothing, of one known already, of a stranger, of a bot, of another platform's, or where two people are named", () => {
    const both = mira(`whatsapp:${NUMBER}`, `whatsapp:${HIDDEN}`);
    expect(learnt([both], from("whatsapp:main", HIDDEN, NUMBER))).toBeNull();
    expect(learnt([mira(`whatsapp:${NUMBER}`)], from("whatsapp:main", HIDDEN))).toBeNull();
    expect(learnt([mira(`whatsapp:${NUMBER}`)], from("whatsapp:main", HIDDEN, "6289999999999@s.whatsapp.net"))).toBeNull();
    expect(learnt([mira(`whatsapp:${NUMBER}`)], { ...from("whatsapp:main", HIDDEN, NUMBER), senderIsBot: true })).toBeNull();
    expect(learnt([mira("discord:@sam_lee")], from("telegram:main", "5550001111", "@sam_lee"))).toBeNull();
    expect(learnt([mira(`whatsapp:${NUMBER}`), { key: "rio", name: "Rio", ids: [`whatsapp:${HIDDEN}`] }], from("whatsapp:main", HIDDEN, NUMBER))).toBeNull();
  });
});

describe("a message from somebody added by their phone number", () => {
  let bench: Bench | undefined;
  let dir = "";
  afterEach(() => {
    bench?.dispose();
    bench = undefined;
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  const file = () => readFileSync(join(dir, "people", "mira.toml"), "utf8");

  async function daemon(entry: string): Promise<FakeGateway> {
    dir = mkdtempSync(join(tmpdir(), "learn-account-"));
    mkdirSync(join(dir, "people"));
    writeFileSync(join(dir, "config.toml"), "");
    writeFileSync(join(dir, "people", "mira.toml"), entry);
    const gateway = new FakeGateway("whatsapp:main", "whatsapp");
    bench = await pipelineBench({
      turns: [{ text: "Halo." }, { text: "Halo lagi." }],
      gateways: [gateway],
      config: { security: { access: { mode: "allowlist", allowlist: [`whatsapp:main:${NUMBER}`] } } },
      configure: (config) => void config.people.push(...(readPeopleDir(join(dir, "people"))?.people ?? [])),
      deps: ({ config }) => ({ learnAccount: learnAccounts({ config, configPath: join(dir, "config.toml") }) }),
    });
    bench.pipeline.attach();
    return gateway;
  }

  const said = (over: Partial<MessageEnvelope>) => envelope({ gateway: "whatsapp", gatewayId: "whatsapp:main", timestamp: Date.now(), chatId: HIDDEN, senderId: HIDDEN, senderName: "~", text: "halo", ...over });

  test("is theirs from the first one on, and the id it came under stands in their file beside what was written there", async () => {
    const gateway = await daemon('# by hand\n[person]\nname = "Mira"\nids = ["whatsapp:+62 812-3456-7890"]\nnotes = "Likes tea."\n');
    gateway.receive(said({ id: "m1", senderAlso: [NUMBER] }));
    await eventually(() => gateway.sent.some((message) => message.text === "Halo."), 5_000, "the first answer");
    expect(JSON.stringify(bench!.requests[0])).toContain("You are talking to Mira");
    await eventually(() => file().includes(HIDDEN), 5_000, "their file");
    expect(file()).toBe(`# by hand\n[person]\nname = "Mira"\nids = ["whatsapp:${NUMBER}", "whatsapp:${HIDDEN}"]\nnotes = "Likes tea."\n`);
    expect(bench!.config.people).toEqual([{ key: "mira", name: "Mira", ids: [`whatsapp:${NUMBER}`, `whatsapp:${HIDDEN}`], notes: "Likes tea." }]);
  });

  test("a name changed in the file by hand since the start stays as it was written there", async () => {
    const gateway = await daemon(`[person]\nname = "Mira"\nids = ["whatsapp:${NUMBER}"]\n`);
    writeFileSync(join(dir, "people", "mira.toml"), `[person]\nname = "Mira Ayu"\nids = ["whatsapp:${NUMBER}"]\n`);
    gateway.receive(said({ id: "m1", senderAlso: [NUMBER] }));
    await eventually(() => file().includes(HIDDEN), 5_000, "their file");
    expect(file()).toContain('name = "Mira Ayu"');
  });

  test("somebody not let in adds nothing", async () => {
    const gateway = await daemon(`[person]\nname = "Mira"\nids = ["whatsapp:6289999999999@s.whatsapp.net"]\n`);
    gateway.receive(said({ id: "m1", senderAlso: ["6289999999999@s.whatsapp.net"] }));
    gateway.receive(said({ id: "m2", chatId: "2@lid", senderId: "2@lid", senderAlso: [NUMBER] }));
    await eventually(() => gateway.sent.some((message) => message.text === "Halo."), 5_000, "the answer to the one let in");
    expect(bench!.config.people).toEqual([{ key: "mira", name: "Mira", ids: ["whatsapp:6289999999999@s.whatsapp.net"] }]);
  });
});
