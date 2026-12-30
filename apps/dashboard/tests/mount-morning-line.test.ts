/**
 * A person's morning line shows the time that is saved: turned off and on again the field still read the old one, and
 * tabbing through it wrote that back.
 */

import { expect, test } from "bun:test";
import { answer, press, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const person = { key: "sam", name: "Sam", ids: ["telegram:1"] };
const saved = (morning?: string) =>
  answer({ "/people": { status: 200, body: { people: [{ ...person, ...(morning ? { morning } : {}) }] } }, "/people/sam/morning": { status: 200, body: { ok: true } } });

test("turned off and on again the field reads the saved time, and leaving it sends nothing", async () => {
  saved("09:00");
  const sent: string[] = [];
  let shown = "";
  await renderPage("/people", async (host) => {
    const real = globalThis.fetch;
    globalThis.fetch = ((input: string, init?: RequestInit) => {
      if (init?.method === "POST" || init?.method === "PUT") sent.push(String(init.body));
      return real(input, init);
    }) as typeof fetch;
    const time = () => host.querySelector<HTMLInputElement>('input[type="time"]');
    await eventually(() => time() !== null, 3_000, "the line");
    saved();
    press(host, "Turn off");
    await eventually(() => host.textContent?.includes("Morning line: off") === true, 3_000, "off");
    saved("07:00");
    press(host, "Morning line: off");
    await eventually(() => time() !== null, 3_000, "on");
    shown = time()!.value;
    time()!.focus();
    time()!.blur();
    // Something that is sent, after it: whatever leaving the field sent is in by then.
    saved();
    press(host, "Turn off");
    await eventually(() => sent.length >= 3, 3_000, "the last write");
    globalThis.fetch = real;
  });
  expect(shown).toBe("07:00");
  expect(sent).toEqual(['{"at":null}', '{"at":"07:00"}', '{"at":null}']);
}, 20_000);
