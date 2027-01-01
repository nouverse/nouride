/**
 * An account under People written as a person writes one (`whatsapp:+62 812…`), in files that already hold it.
 *
 * It was nobody's until it was read as the address a message carries, so an install that starts on this version may
 * have it beside the same account of somebody else, or in a morning line, or in the block an earlier version moved.
 * None of those may stop the start, leave a person out, or put an old entry over a newer one.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sha256Text } from "@nouride/runtime";
import { readConfigText } from "@/modules/config/global/index.ts";
import { movePeopleToFiles, savePerson, updatePersonNotes, type PeopleWriteDeps } from "@/modules/config/settings/people.ts";
import { personFileText, readPeopleDir } from "@/modules/people/files.ts";
import { personOf } from "@/modules/people/match.ts";

const TYPED = "whatsapp:+62 812-3456-7890";
const ADDRESS = "whatsapp:6281234567890@s.whatsapp.net";

let dir = "";
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = "";
});

function install(config: string, files: Record<string, string> = {}): PeopleWriteDeps {
  dir = mkdtempSync(join(tmpdir(), "people-accounts-"));
  const configPath = join(dir, "config.toml");
  writeFileSync(configPath, config);
  if (Object.keys(files).length > 0) mkdirSync(join(dir, "people"));
  for (const [key, body] of Object.entries(files)) writeFileSync(join(dir, "people", `${key}.toml`), `[person]\n${body}\n`);
  return { config: readConfigText(config, configPath), configPath } as PeopleWriteDeps;
}

const onDisk = (key: string) => readFileSync(join(dir, "people", `${key}.toml`), "utf8");

describe("files that hold an account as it was typed", () => {
  test("load, and name the person their messages come from; their morning line goes there too", () => {
    const { config } = install("", { mira: `name = "Mira"\nids = ["${TYPED}", "telegram:Sam_Lee"]\nmorning = "07:00"\nmorning_to = "${TYPED}"` });
    expect(config.people).toEqual([{ key: "mira", name: "Mira", ids: [ADDRESS, "telegram:@sam_lee"], morning: "07:00", morningTo: ADDRESS }]);
    expect(personOf(config.people, ADDRESS)?.key).toBe("mira");
  });

  test("the same account twice in one person's file is one account", () => {
    expect(install("", { mira: `name = "Mira"\nids = ["${TYPED}", "${ADDRESS}"]` }).config.people[0]?.ids).toEqual([ADDRESS]);
  });

  test("an account two people have stays with the one who has it in full, whichever file comes first, and nobody is left out", () => {
    for (const [typedBy, fullBy] of [["ani", "zed"], ["zed", "ani"]] as const) {
      const deps = install("", {
        [typedBy]: `name = "Typed"\nids = ["${TYPED}", "telegram:5"]\nnotes = "Kept."\nmorning = "07:00"\nmorning_to = "${TYPED}"`,
        [fullBy]: `name = "Full"\nids = ["${ADDRESS}"]`,
      });
      expect(readPeopleDir(join(dir, "people"))?.problems).toEqual([]);
      expect(personOf(deps.config.people, ADDRESS)?.key).toBe(fullBy);
      expect(deps.config.people.find((person) => person.key === typedBy)).toEqual({ key: typedBy, name: "Typed", ids: ["telegram:5"], notes: "Kept.", morning: "07:00" });
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("typed by two, it stays with the first; both load, and in config.toml's block as well", () => {
    const files = { ani: `name = "Ani"\nids = ["${TYPED}"]`, zed: `name = "Zed"\nids = ["whatsapp:6281234567890"]` };
    expect(install("", files).config.people.map((person) => [person.key, person.ids])).toEqual([["ani", [ADDRESS]], ["zed", undefined]]);
    rmSync(dir, { recursive: true, force: true });
    const block = Object.entries(files).map(([key, body]) => `[[people]]\nkey = "${key}"\n${body}\n`).join("\n");
    expect(install(block).config.people.map((person) => [person.key, person.ids])).toEqual([["ani", [ADDRESS]], ["zed", undefined]]);
  });

  test("an account claimed in full by two is still the later file's problem", () => {
    install("", { ani: `name = "Ani"\nids = ["${ADDRESS}"]`, zed: `name = "Zed"\nids = ["${ADDRESS}"]` });
    expect(readPeopleDir(join(dir, "people"))?.problems).toEqual([expect.stringContaining("is already claimed by Ani")]);
  });
});

describe("the block an earlier version moved to people/", () => {
  /** As that version left it: the print over the accounts as they are spelled in the block. */
  const moved = (people: { key: string; name: string; ids: string[] }[]) =>
    ["# not read while people/ exists", `# moved as: ${sha256Text(people.map((person) => personFileText(person)).join("\n"))}`, ...people.flatMap((person) => ["[[people]]", `key = "${person.key}"`, `name = "${person.name}"`, `ids = ${JSON.stringify(person.ids)}`])].join("\n");

  test("is not taken for a changed one because an account in it is read another way: the newer files stay", async () => {
    const block = moved([{ key: "ani", name: "Ani", ids: [ADDRESS] }, { key: "mira", name: "Mira", ids: [TYPED, "telegram:Sam_Lee"] }]);
    const deps = install(block, { ani: `name = "Ani"\nids = ["${ADDRESS}"]`, mira: `name = "Mira"\nids = ["${TYPED}"]\nnotes = "Written since."` });
    expect(await movePeopleToFiles(deps)).toBe(0);
    expect(onDisk("mira")).toContain('notes = "Written since."');
  });

  test("a first move writes each account as its messages carry it, and the next start moves nothing", async () => {
    const deps = install(`[[people]]\nkey = "mira"\nname = "Mira"\nids = ["${TYPED}"]\n`);
    expect(await movePeopleToFiles(deps)).toBe(1);
    expect(onDisk("mira")).toContain(`ids = ["${ADDRESS}"]`);
    expect(await movePeopleToFiles({ ...deps, config: readConfigText(readFileSync(deps.configPath, "utf8"), deps.configPath) } as PeopleWriteDeps)).toBe(0);
  });
});

describe("a write", () => {
  test("refuses only an account nobody holds yet: one a file has held all along does not stop a change to notes or a name", async () => {
    const deps = install("", { mira: 'name = "Mira"\nids = ["whatsapp:0812-3456-7890"]' });
    expect((await updatePersonNotes(deps, { key: "mira", edit: () => ({ ok: true, notes: "Likes tea." }) })).ok).toBe(true);
    expect(await savePerson(deps, { person: { key: "mira", name: "Mira Ayu", ids: ["whatsapp:0812-3456-7890", TYPED] } })).toMatchObject({ ok: true, person: { ids: ["whatsapp:0812-3456-7890", ADDRESS] } });
    expect(await savePerson(deps, { person: { key: "mira", name: "Mira", ids: ["whatsapp:0813-3456-7890"] } })).toEqual({ ok: false, field: "account", error: '"0813-3456-7890" has no country code. Write the number with it, as in +62 812 3456 7890.' });
  });

  test("a block with no key is found by a number it has as somebody typed it, never written a second time", async () => {
    const deps = install(`[[people]]\nname = "Mira"\nids = ["${TYPED}"]\n`);
    expect((await savePerson(deps, { person: { name: "Mira Ayu" }, account: ADDRESS })).ok).toBe(true);
    const written = readFileSync(deps.configPath, "utf8");
    expect(written.match(/\[\[people\]\]/g)).toHaveLength(1);
    expect(written).toContain('name = "Mira Ayu"');
  });
});
