/**
 * A turn the daemon started is a note in the chat, not a person's bubble (`SystemNote`). Its reason was drawn in capitals
 * and a monospace face, and on a phone it broke over three lines with "woke the agent" left on its own beside them. It is
 * a sentence now: the reason, what came of it under it, a chevron that says it opens, and an icon for the kind of reason.
 */

import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { TurnCause } from "@nouride/wire";
import { SystemNote } from "@/commons/components/chat/SystemNote";

const render = (cause?: TurnCause) => renderToStaticMarkup(createElement(SystemNote, { text: "[The agent's coding CLI went on by itself]", cause }));

describe("a turn the daemon started", () => {
  test("its reason is a sentence: capital first, in the body's face, with what came of it under it", () => {
    const html = render({ via: "cli own words" });
    expect(html).toContain(">Its coding CLI went on by itself</span>");
    expect(html).toContain(">Woke the agent · what it was told</span>");
    expect(html).not.toContain("uppercase");
    expect(html).not.toContain("font-mono tracking");
    expect(html).toContain('aria-expanded="false"');
    // What it was told stays folded until it is opened.
    expect(html).not.toContain("<pre");
  });

  test("the longest reason wraps inside the note, which is never wider than the chat", () => {
    const html = render({ via: "cli stopped" });
    expect(html).toContain(">A restart stopped a command its coding CLI had left running</span>");
    expect(html).toMatch(/class="flex w-full max-w-sm /);
    expect(html).toContain("min-w-0 flex-1");
  });

  test("a message the agent sent here from another chat: its own words, its own icon, and no agent said to have woken", () => {
    const html = render({ via: "sent message" });
    expect(html).toContain(">Sent from another chat</span>");
    expect(html).toContain(">Nobody asked here · what it was told</span>");
    expect(html).not.toContain("Woke the agent");
    expect(/lucide-([a-z-]+)/.exec(html)?.[1]).toBe("send");
  });

  test("each kind of reason has its own icon", () => {
    const icon = (cause?: TurnCause) => /lucide-([a-z-]+)/.exec(render(cause))?.[1];
    expect(icon({ via: "cli own words" })).toBe("square-terminal");
    expect(icon({ via: "cli stopped" })).toBe("rotate-cw");
    expect(icon({ via: "schedule" })).toBe("calendar-clock");
    // The mark Work has in the navigation.
    expect(icon({ via: "mission word", outcome: "finished" })).toBe("target");
    expect(icon({ via: "job completion", outcome: "finished", helper: true })).toBe("bot");
    expect(icon({ via: "job completion", outcome: "finished", asked: "nox" })).toBe("messages-square");
    expect(icon({ via: "silent resumed" })).toBe("play");
    // The mark an approval has on every other page.
    expect(icon({ via: "approval resumed" })).toBe("shield-check");
    expect(icon(undefined)).toBe("cog");
  });
});
