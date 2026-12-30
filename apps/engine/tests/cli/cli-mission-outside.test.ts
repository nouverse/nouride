/** `nouride mission accept <id> --outside`: the grammar lets through the flag the command reads. */

import { expect, test } from "bun:test";
import { unreadFlag } from "../../../cli/src/grammar.ts";

test("mission accept takes --outside", () => {
  expect(unreadFlag("mission", ["accept", "msn_1", "--outside", "merged by hand"])).toBeNull();
});
