/**
 * A test file that brings a DOM of its own (`useBorrowedGlobals`) has around it what the mount harness gives its pages:
 * a query library that knows it is in a browser, also after a file with no window loaded it first
 * (`mount-after-a-server-load.test.ts`).
 */

import { beforeAll, expect, test } from "bun:test";
import { environmentManager } from "@tanstack/react-query";
import { Window } from "happy-dom";
import { useBorrowedGlobals } from "./borrowed-globals.ts";

// Registered before the helper's own hook, so it runs first: the library as a file with no DOM leaves it.
beforeAll(() => environmentManager.setIsServer(() => true));
const borrow = useBorrowedGlobals();

test("the library is a browser's while the file has its window, and a server's while it has none", () => {
  expect(environmentManager.isServer()).toBe(true);
  borrow(new Window({ url: "http://localhost/dashboard/" }), ["window", "document"]);
  expect(environmentManager.isServer()).toBe(false);
});
