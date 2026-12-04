import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { newWords, unreadFrom } from "../src/commons/lib/unread-line.ts";
import { ToNewest } from "../src/commons/components/chat/ToNewest.tsx";

const agent = (at: number) => ({ fromAgent: true, at });
const person = (at: number) => ({ fromAgent: false, at });

describe("where the unread part of a conversation begins", () => {
  test("over the first thing an agent said after the last seen, counting what agents said from there", () => {
    expect(unreadFrom([agent(10), person(20), agent(30), person(40), agent(50)], 25)).toEqual({ index: 2, count: 2 });
  });

  test("a person's message after the last seen does not open it, and is not counted", () => {
    expect(unreadFrom([agent(10), person(30), agent(40)], 25)).toEqual({ index: 2, count: 1 });
  });

  test("everything read: none; nothing known of what was seen: none", () => {
    expect(unreadFrom([agent(10), agent(20)], 25)).toBeNull();
    expect(unreadFrom([agent(10), agent(30)], undefined)).toBeNull();
  });

  test("nothing read before it: no line over the first message, and still the count", () => {
    expect(unreadFrom([agent(30), agent(40)], 25)).toEqual({ index: null, count: 2 });
  });
});

describe("the count on the way to the newest", () => {
  test("said on the button, and in what it is called; without one, the arrow alone", () => {
    const counted = renderToStaticMarkup(createElement(ToNewest, { onPress: () => {}, count: 3 }));
    expect(counted).toContain('aria-label="Go to the newest message, 3 new messages"');
    expect(counted).toContain('<span data-new-count="">3</span>');
    const plain = renderToStaticMarkup(createElement(ToNewest, { onPress: () => {} }));
    expect(plain).toContain('aria-label="Go to the newest message"');
    expect(plain).not.toContain("data-new-count");
    expect(newWords(1)).toBe("1 new message");
  });
});
