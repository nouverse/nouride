/** `Heard`: every listener is told, whatever became of the one before it, until it says that it has heard enough. */

import { expect, test } from "bun:test";
import { createLogger } from "@nouride/shared";
import { Heard } from "@/commons/heard.ts";

const said = () => new Heard<number>(createLogger("test.heard"), "not heard");

test("one that fails keeps nobody else from being told, nor the part that tells", () => {
  const heard = said();
  const got: number[] = [];
  heard.on(() => {
    throw new Error("a listener that fails");
  });
  heard.on((one) => got.push(one));
  heard.tell(1);
  heard.tell(2);
  expect(got).toEqual([1, 2]);
});

test("one that stopped hears nothing more, and the same function listening twice is two listeners", () => {
  const heard = said();
  const got: number[] = [];
  const listener = (one: number) => void got.push(one);
  const [first] = [heard.on(listener), heard.on(listener)];
  heard.tell(1);
  first();
  first();
  heard.tell(2);
  expect(got).toEqual([1, 1, 2]);
});

test("one that stops, or begins, while it is told changes nothing for the others of that time", () => {
  const heard = said();
  const got: string[] = [];
  const off = heard.on(() => {
    got.push("first");
    off();
    heard.on(() => got.push("new"));
  });
  heard.on(() => got.push("second"));
  heard.tell(1);
  expect(got).toEqual(["first", "second"]);
  heard.tell(2);
  expect(got).toEqual(["first", "second", "second", "new"]);
});
