/**
 * Pages and texts kept before the reader was corrected are read once more after an update (migration 127): what a search
 * finds in them is what a new page would say. What another program reads, and a table, stays as it was read.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openDatabase } from "@nouride/runtime";
import { migrate } from "@/db/index.ts";
import { MIGRATIONS } from "@/db/migrations.ts";
import { household, type Household } from "./fixture.ts";

const READ_AGAIN = MIGRATIONS.find((one) => one.name === "127_documents_read_again.sql")!;

const open: Household[] = [];
afterEach(() => {
  for (const h of open.splice(0)) h.close();
});

describe("a database from before the reader was corrected", () => {
  test("has its pages and texts read once more, and nothing else", async () => {
    const db = openDatabase(":memory:");
    await migrate(db, {}, MIGRATIONS.filter((one) => one.version < READ_AGAIN.version));
    const row = db.prepare("INSERT INTO knowledge_documents (collection, path, size, mtime, title, status, sections, indexed_at) VALUES (?, ?, 10, 5000, 't', 'indexed', 1, 5000)");
    const again = ["Guide.MARKDOWN", "list.text", "notes.md", "old/page.htm", "page.HTML", "todo.txt"];
    const kept = ["NIB.pdf", "html", "md", "prices.csv", "settings.json"];
    for (const path of [...again, ...kept]) row.run("house", path);
    await migrate(db);
    const times = (at: number) => db.prepare<{ path: string }>("SELECT path FROM knowledge_documents WHERE mtime = ? ORDER BY path").all(at).map((one) => one.path);
    expect(times(0)).toEqual(again);
    expect(times(5000)).toEqual(kept);
    db.close();
  });

  test("answers from the page as it is read now, with the title given to it still there", async () => {
    const h = await household();
    open.push(h);
    const dir = join(h.knowledgeRoot, "house");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "knowledge.toml"), 'name = "House"\nreaders = "everyone"\n\n[titles]\n"fees.html" = "School fees"\n');
    writeFileSync(join(dir, "fees.html"), "<html><head><link rel=a><link rel=b></head><body><table><tr><td>Grade one</td><td>250</td></tr></table></body></html>");
    writeFileSync(join(dir, "prices.csv"), "thing,price\nchalk,3\n");
    await h.memory.knowledge.sync();
    const words = () => h.memory.knowledge.sectionsOf("house", "fees.html").map((one) => one.text).join("\n");
    const asRead = words();
    expect(asRead).toContain("Grade one");

    // As the reader before left it: the same file, and a text that is not what it says.
    h.db.prepare("UPDATE knowledge_sections SET text = '-  -  Grade one250' WHERE path = 'fees.html'").run();
    expect(await h.memory.knowledge.sync()).toMatchObject({ indexed: 0, unchanged: 2 });
    expect(words()).toBe("-  -  Grade one250");

    h.db.exec(READ_AGAIN.sql);
    expect(await h.memory.knowledge.sync()).toMatchObject({ indexed: 1, unchanged: 1 });
    expect(words()).toBe(asRead);
    expect(h.memory.knowledge.document("house", "fees.html")?.title).toBe("School fees");
    // Once is enough: the file's own time stands there again.
    expect(await h.memory.knowledge.sync()).toMatchObject({ indexed: 0, unchanged: 2 });
  });
});
