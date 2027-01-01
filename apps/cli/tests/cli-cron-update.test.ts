/** `nouride cron update`: each thing it can change is a change on its own. */

import { expect, test } from "bun:test";
import type { Client } from "@nouride/cli-kit";
import { cron } from "../src/commands/cron.ts";

test("a new time zone alone is sent", async () => {
  const sent: unknown[] = [];
  const client = {
    post: async (path: string, body: unknown) => {
      sent.push([path, body]);
      return { job: { id: "j", name: "n", nextRunAt: null } };
    },
  } as unknown as Client;

  await cron(client, ["update", "j", "--tz", "Asia/Jakarta"]);

  expect(sent).toEqual([["/cron/j", expect.objectContaining({ tz: "Asia/Jakarta" })]]);
});
