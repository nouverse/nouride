/**
 * A guest link's copy and a secret stored after the link was made (`control/artifact-share-start.ts`, `hideStored`):
 * the value hidden in the copy before the store answers, the link revoked where it cannot be, every way a value
 * comes to be held, two stored at once, one stored while a copy is written, and the look as the daemon starts.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SecretStore } from "@nouride/secrets";
import { GONE_PAGE, GUEST_PATH } from "@/modules/web/artifact-guest-page.ts";
import { holdsSecret, linkName, REVOKED_FOR_SECRET } from "@/modules/web/control/artifact-share.store.ts";
import { eventually } from "../wait.ts";
import { audited, folder, PAGE, root, setup, shop } from "./artifact-share.harness.ts";

shop();

describe("a secret stored after a link was made", () => {
  // Nothing a rule knows the shape of: only the store's own value hides it.
  const CODE = "bakery-till-7781-moon-4412";
  const store = () => SecretStore.open(join(root, "data/secrets"), {});
  /** Every file of a link's copy, by its path, as text. */
  const copyOf = (dir: string, under = ""): Record<string, string> =>
    Object.fromEntries(
      readdirSync(join(dir, under), { withFileTypes: true }).flatMap((entry) => {
        const rel = under ? `${under}/${entry.name}` : entry.name;
        return entry.isDirectory() ? Object.entries(copyOf(dir, rel)) : [[rel, readFileSync(join(dir, rel), "latin1")]];
      }),
    );
  const holds = (dir: string, value: string) => Object.entries(copyOf(dir)).filter(([, words]) => holdsSecret(Buffer.from(words, "latin1"), { it: value })).map(([path]) => path).sort();
  const write = () => {
    writeFileSync(join(folder, "index.html"), PAGE.replace("Fresh bread", `Fresh bread, till ${CODE}`));
    writeFileSync(join(folder, "lib/app.js"), `window.till = "${CODE}"`);
    writeFileSync(join(folder, "data/orders.csv"), `item,total\n${CODE},3\n`);
    writeFileSync(join(folder, "sources.json"), JSON.stringify({ files: [{ path: "data/orders.csv", rows: 1, columns: ["item", "total"] }], calculations: [] }));
  };

  test("a value written into the page before it was a secret is hidden in the copy before the store answers, and the guest reads the hidden form", async () => {
    const secrets = await store();
    const it = setup({ secrets });
    write();
    const id = await it.made();
    const dir = it.shares.copyDir(id);
    const page = `${GUEST_PATH}/${id}`;
    const frame = it.frameOf(await (await it.open(page)).text());
    // Until it is stored it is no secret, and the guest reads it: in the page, a script, a data file and the sources.
    expect(await (await it.open(frame, { "sec-fetch-dest": "iframe" })).text()).toContain(CODE);
    expect(await (await it.open(page)).text()).toContain(`<td>${CODE}</td>`);
    expect(holds(dir, CODE)).toEqual(["data/orders.csv", "index.html", "lib/app.js"]);

    await secrets.set("TILL_CODE", CODE);
    expect(holds(dir, CODE)).toEqual([]);
    expect(await (await it.open(frame, { "sec-fetch-dest": "iframe" })).text()).toContain("Fresh bread, till [REDACTED:secret]");
    expect(await (await it.open(frame.replace(/index\.html$/, "lib/app.js"))).text()).toBe('window.till = "[REDACTED:secret]"');
    expect(await (await it.open(frame.replace(/index\.html$/, "data/orders.csv"))).text()).toBe("item,total\n[REDACTED:secret],3\n");
    // What was made from the copy and kept is made again: the sources' rows.
    const shell = await (await it.open(page)).text();
    expect(shell).toContain("<td>[REDACTED:secret]</td>");
    expect(shell).not.toContain(CODE);
    // A guest learns that something was hidden, never what the install calls it.
    expect(JSON.stringify(copyOf(dir)) + shell).not.toContain("TILL_CODE");
    // The link is the same link, weighed as it is now; the artifact's own files are the agent's, and are as they were.
    const row = it.shares.live(id)!;
    expect(row.copyBytes).toBe(Object.values(copyOf(dir)).reduce((sum, words) => sum + words.length, 0));
    expect(readFileSync(join(folder, "lib/app.js"), "utf8")).toContain(CODE);
    expect(audited.filter((one) => one.action === "artifact_share_secret_hidden")).toEqual([{ action: "artifact_share_secret_hidden", actor: "system", details: { agent: "nova", path: "artifacts/shop/index.html", link: linkName(id) } }] as never);
    expect(JSON.stringify(audited)).not.toContain(id);
  });

  test("a value written down another way is hidden there too, and the link stays", async () => {
    const ways: Record<string, [string, string, string]> = {
      hex: ["data/orders.csv", `item\n${Buffer.from(CODE).toString("hex")}`, "item\n[REDACTED:secret]"],
      "base64 after one byte": ["lib/app.js", `atob("${Buffer.from(`:${CODE}`).toString("base64")}")`, 'atob("Om[REDACTED:secret]'],
    };
    for (const [way, [file, written, hidden]] of Object.entries(ways)) {
      const secrets = await SecretStore.open(mkdtempSync(join(root, "store-")), {});
      const it = setup({ secrets });
      const was = readFileSync(join(folder, file), "utf8");
      writeFileSync(join(folder, file), written);
      const id = await it.made();
      expect(readFileSync(join(it.shares.copyDir(id), file), "utf8"), way).toBe(written);
      await secrets.set("TILL_CODE", CODE);
      expect(readFileSync(join(it.shares.copyDir(id), file), "utf8"), way).toStartWith(hidden);
      expect(it.shares.live(id)?.id, way).toBe(id);
      it.shares.revoke(id, "the test");
      writeFileSync(join(folder, file), was);
    }
  });

  test("where the value cannot be hidden, in a file that is no text, the link is revoked; a link that never held it is left alone", async () => {
    const ways: Record<string, [string, string | Buffer]> = {
      "inside bytes that are no text": ["data/orders.csv", Buffer.concat([Buffer.from([0, 255, 137, 80]), Buffer.from(CODE), Buffer.from([0, 1])])],
      "in a picture": ["lib/logo.png", Buffer.concat([Buffer.from([137, 80, 78, 71]), Buffer.from(CODE)])],
    };
    for (const [way, [file, written]] of Object.entries(ways)) {
      const secrets = await SecretStore.open(mkdtempSync(join(root, "store-")), {});
      const it = setup({ secrets });
      const clean = await it.made();
      const before = copyOf(it.shares.copyDir(clean));
      writeFileSync(join(folder, file), written);
      const id = await it.made();
      const frame = it.frameOf(await (await it.open(`${GUEST_PATH}/${id}`)).text());
      audited.length = 0;
      await secrets.set("TILL_CODE", CODE);
      expect(it.shares.live(id), way).toBeNull();
      expect(it.shares.byId(id)?.revokedBy, way).toBe(REVOKED_FOR_SECRET);
      expect(existsSync(it.shares.copyDir(id)), way).toBe(false);
      expect(await (await it.open(`${GUEST_PATH}/${id}`)).text(), way).toBe(GONE_PAGE);
      expect((await it.open(frame.replace(/index\.html$/, file))).status, way).toBe(404);
      expect(audited, way).toEqual([{ action: "artifact_share_revoked", actor: "system", details: { agent: "nova", path: "artifacts/shop/index.html", link: linkName(id), why: "a stored secret in its copy" } }] as never);
      expect(copyOf(it.shares.copyDir(clean)), way).toEqual(before);
      expect(it.shares.live(clean)?.id, way).toBe(clean);
      it.shares.revoke(clean, "the test");
      writeFileSync(join(folder, "data/orders.csv"), "item,total\nbread,3\n");
      writeFileSync(join(folder, "lib/app.js"), "window.ran = 1");
      rmSync(join(folder, "lib/logo.png"), { force: true });
    }
  });

  test("a secret replaced, several stored in one write, one stored by another process and one stored again after it was deleted are each looked for", async () => {
    const secrets = await store();
    const it = setup({ secrets });
    const values = { replaced: "bakery-oven-1188-sun-9917", together: "bakery-door-5521-star-0043", theirs: "bakery-cart-6612-rain-7781", again: "bakery-roof-9034-wind-2256" };
    await secrets.set("OVEN", "the-value-before-0001");
    await secrets.set("ROOF", values.again);
    await secrets.delete("ROOF");
    writeFileSync(join(folder, "lib/app.js"), `window.all = ${JSON.stringify(Object.values(values))}`);
    const dir = it.shares.copyDir(await it.made());
    const held = () => Object.values(values).filter((value) => holds(dir, value).length > 0);
    expect(held()).toEqual(Object.values(values));
    await secrets.set("OVEN", values.replaced);
    expect(held()).toEqual([values.together, values.theirs, values.again]);
    await secrets.setMany({ DOOR: values.together, OTHER: "another-value-0002" });
    expect(held()).toEqual([values.theirs, values.again]);
    await (await store()).set("CART", values.theirs);
    // Read again by the running store where it is next asked for one it does not hold.
    expect(secrets.resolve("CART")).toBe(values.theirs);
    await eventually(() => held().length === 1, 4_000, "the other process's value hidden");
    await secrets.set("ROOF", values.again);
    expect(held()).toEqual([]);
    expect(readFileSync(join(dir, "lib/app.js"), "utf8")).toBe('window.all = ["[REDACTED:secret]","[REDACTED:secret]","[REDACTED:secret]","[REDACTED:secret]"]');
    // A short value and a plain word are hidden nowhere, here as in a chat.
    await secrets.set("MODE", "window");
    expect(readFileSync(join(dir, "lib/app.js"), "utf8")).toStartWith("window.all");
  });

  test("a secret stored while a link's copy is being written refuses the link, and names the file", async () => {
    const secrets = await store();
    const hashing: (() => void)[] = [];
    const it = setup({
      secrets,
      hash: async () => {
        await new Promise<void>((done) => hashing.push(done));
        return "$argon2id$held";
      },
    });
    write();
    const making = it.post("/artifacts/shares", { ...it.at, days: 7, password: "bread-and-butter" });
    // Every file was looked through and copied while the value was no secret; the row is not written yet.
    await eventually(() => hashing.length === 1, 4_000, "the copy written");
    await secrets.set("TILL_CODE", CODE);
    hashing[0]!();
    const refused = await making;
    expect(refused.status).toBe(422);
    expect(refused.body.plain).toBe("data/orders.csv holds a stored secret, so nothing was shared. Take it out of the artifact first.");
    expect(readdirSync(join(root, "data/shares"))).toEqual([]);
    expect(it.shares.liveOf()).toEqual([]);
  });

  test("two secrets stored at the same moment, both in one file of a copy: the file ends with neither", async () => {
    const SAFE = "bakery-safe-2290-star-8813";
    const it = setup();
    write();
    writeFileSync(join(folder, "lib/app.js"), `window.till = "${CODE}"; window.safe = "${SAFE}"`);
    const id = await it.made();
    const dir = it.shares.copyDir(id);
    // Each look reads the file before the other has written it back: looked through at once, the later write put the
    // other's value back, and nothing looked again.
    const found = await Promise.all([it.shares.hideStored({ TILL_CODE: CODE }), it.shares.hideStored({ SAFE_CODE: SAFE }), it.shares.hideStored({ TILL_CODE: CODE })]);
    expect([holds(dir, CODE), holds(dir, SAFE)]).toEqual([[], []]);
    expect(readFileSync(join(dir, "lib/app.js"), "utf8")).toBe('window.till = "[REDACTED:secret]"; window.safe = "[REDACTED:secret]"');
    // The first hid its value and the second its own; the third found the copy clean.
    expect(found.map((one) => [one.hidden.length, one.revoked.length])).toEqual([[1, 0], [1, 0], [0, 0]]);
    expect(it.shares.live(id)!.copyBytes).toBe(Object.values(copyOf(dir)).reduce((sum, words) => sum + words.length, 0));
  });

  test("as the daemon starts, the live copies are looked through for what was stored while it was stopped", async () => {
    const first = setup({ secrets: await store() });
    write();
    const id = await first.made();
    // Another process, with no daemon running to tell.
    await (await store()).set("TILL_CODE", CODE);
    const second = setup({ secrets: await store() });
    await eventually(() => holds(second.shares.copyDir(id), CODE).length === 0, 4_000, "the copy looked through at the start");
    const frame = second.frameOf(await (await second.open(`${GUEST_PATH}/${id}`)).text());
    expect(await (await second.open(frame.replace(/index\.html$/, "lib/app.js"))).text()).toBe('window.till = "[REDACTED:secret]"');
  });
});
