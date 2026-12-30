/**
 * The list of who may write, read again when the stores are opened (`boot/stores.ts`): somebody an older version kept
 * under their phone number as it was typed is let in from the first start of this one, with nothing done by hand.
 */

import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath } from "@nouride/runtime";
import { openStores } from "@/boot/stores.ts";
import { parseConfig } from "@/modules/config/global/index.ts";
import { tempDir } from "../helpers.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

test("a number kept as it was typed is the address its messages come from once the daemon has started again", async () => {
  const root = tempDir("access-at-boot");
  cleanup.push(() => removePath(root));
  const home = process.env.HOME;
  process.env.HOME = root;
  cleanup.push(() => {
    if (home === undefined) delete process.env.HOME;
    else process.env.HOME = home;
  });
  const config = parseConfig({
    daemon: { data_dir: join(root, "data"), agents_dir: join(root, "agents"), workspace_dir: join(root, "workspace") },
    memory: { dir: join(root, "memory") },
  });
  const start = () => openStores({ config, configPath: join(root, "config.toml"), progress: { phase: "" }, agent: () => undefined });

  const before = await start();
  before.db
    .prepare("INSERT INTO sender_access (gateway_id, sender_id, status, requested_at, resolved_at, resolved_by) VALUES ('whatsapp:main', '6281234567890', 'approved', 1, 1, 'owner')")
    .run();
  before.db.close();

  const after = await start();
  cleanup.push(() => after.db.close());
  expect(after.access.list().map((row) => [row.senderId, row.status])).toEqual([["6281234567890@s.whatsapp.net", "approved"]]);
});
