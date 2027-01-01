/**
 * A skill's text in the Skills Workshop, typed by a person while agents write the same files.
 */

import { describe, expect, test } from "bun:test";
import { answer, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";
import { holdsUnsaved } from "@/commons/lib/unsaved";

useMountHarness();
const ok = (body: unknown) => ({ status: 200, body });
const q = <T extends Element>(h: HTMLElement, s: string) => h.querySelector(s) as unknown as T;

const BODY = 'textarea[aria-label="pdf: the skill\'s text"]';
const FILE = 'textarea[aria-label="references/a.md"]';
const agent = { id: "nexa", displayName: "Nexa", enabled: true, decided: false, missingTools: [], offered: true };
const skill = { name: "pdf", description: "Read a PDF.", scope: "shared", path: "/srv/skills/pdf/SKILL.md", requires: [], missing: [], needsTools: [], offGlobally: false, lastUsedAt: null, reads: 0, readsSinceChange: 0, agents: [agent] };
const pages = {
  "/skills/catalog": ok({ skills: [skill], software: [], poolDir: "/srv/skills", editable: true }),
  "/skills/drafts": ok({ enabled: true, pending: [], recent: [] }),
  "/skills/pdf/files": ok({ name: "pdf", scope: "shared", editable: true, files: [{ path: "references/a.md", bytes: 10, kind: "markdown", editable: true, referenced: true }] }),
};

/** The two files on a stand-in daemon that refuses a write whose `expected` is not what the file holds, as `routes/skills.ts` does. */
function onDisk() {
  const disk = { body: "v1 text", file: "file v1", writes: [] as { source: string; expected?: string; status: number }[] };
  const spy = globalThis.fetch;
  let held: Promise<void> | null = null;
  /** Holds the next writes until the returned function is called. */
  const hold = () => {
    let release = () => {};
    held = new Promise<void>((resolve) => (release = resolve));
    return () => release();
  };
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const path = new URL(String(typeof input === "string" ? input : (input as Request).url), "http://localhost").pathname.replace("/api/control", "");
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const which = path === "/skills/pdf/source" ? "body" : path.startsWith("/skills/pdf/files/") ? "file" : null;
    if (!which) return (spy as typeof fetch)(input as RequestInfo, init);
    if (init?.method !== "POST") return reply(200, { name: "pdf", path: which === "body" ? skill.path : "references/a.md", kind: "markdown", source: disk[which] });
    await held;
    const sent = JSON.parse(String(init.body)) as { source: string; expected?: string };
    const status = sent.expected === undefined || sent.expected === disk[which] ? 200 : 409;
    disk.writes.push({ source: sent.source, ...(sent.expected === undefined ? {} : { expected: sent.expected }), status });
    if (status === 409) return reply(409, { error: "the file changed since it was opened", plain: "Not saved: it changed since you opened it." });
    disk[which] = sent.source;
    return reply(200, { ok: true, source: sent.source });
  }) as typeof fetch;
  return { disk, hold, restore: () => void (globalThis.fetch = spy) };
}

const openRow = async (h: HTMLElement) => {
  await eventually(() => q(h, '[aria-label="Read pdf"]') !== null, 3000, "the row");
  q<HTMLElement>(h, '[aria-label="Read pdf"]').click();
  await eventually(() => q(h, BODY) !== null, 3000, "the text");
};
const fileButton = (h: HTMLElement) => [...h.querySelectorAll("button")].find((b) => b.textContent === "references/a.md") as HTMLElement | undefined;
const openFile = async (h: HTMLElement) => {
  await eventually(() => fileButton(h) !== undefined, 3000, "the files");
  fileButton(h)!.click();
  await eventually(() => q(h, FILE) !== null, 3000, "the file");
};
/** The Save or Revert under one of the two boxes. */
const under = (h: HTMLElement, box: string, label: string) => [...q<HTMLElement>(h, box).parentElement!.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement;

describe("a save over a file written meanwhile", () => {
  for (const [name, box, which, query] of [
    ["the skill's text", BODY, "body", "skill-source"],
    ["a support file", FILE, "file", "skill-file"],
  ] as const) {
    test(`${name}: refused, what was typed stays, and Revert shows the new text`, async () => {
      answer(pages);
      const server = onDisk();
      try {
        await renderPage("/skills", async (h, app) => {
          await openRow(h);
          if (which === "file") await openFile(h);
          type(q(h, box), "my line");
          await eventually(() => !under(h, box, "Save").disabled, 3000, "Save on");
          server.disk[which] = "a pitfall the agent added";
          await app.queryClient.refetchQueries({ queryKey: [query, "pdf"] });
          // Typed on after the page read the new text: what the save is checked against stays what the first words were typed over.
          type(q(h, box), "my line, and");
          type(q(h, box), "my line, and more");
          under(h, box, "Save").click();
          await eventually(() => h.querySelector("[role=alert]")?.textContent?.includes("changed since you opened it") === true, 3000, "the refusal");
          expect(q<HTMLTextAreaElement>(h, box).value).toBe("my line, and more");
          under(h, box, "Revert").click();
          await eventually(() => q<HTMLTextAreaElement>(h, box).value === "a pitfall the agent added", 3000, "the new text");
          expect(h.querySelector("[role=alert]")).toBeNull();
        });
      } finally {
        server.restore();
      }
      expect(server.disk.writes.map((w) => w.status)).toEqual([409]);
      expect(server.disk[which]).toBe("a pitfall the agent added");
    });
  }
});

describe("what was typed into a support file", () => {
  test("is still there after the file, and after the row, was closed", async () => {
    answer(pages);
    const server = onDisk();
    try {
      await renderPage("/skills", async (h) => {
        await openRow(h);
        await openFile(h);
        type(q(h, FILE), "a long paragraph I typed");
        fileButton(h)!.click();
        await eventually(() => q(h, FILE) === null, 3000, "the file closed");
        await openFile(h);
        expect(q<HTMLTextAreaElement>(h, FILE).value).toBe("a long paragraph I typed");

        q<HTMLElement>(h, '[aria-label="Collapse pdf"]').click();
        await eventually(() => q(h, BODY) === null, 3000, "the row closed");
        await openRow(h);
        await openFile(h);
        expect(q<HTMLTextAreaElement>(h, FILE).value).toBe("a long paragraph I typed");
      });
    } finally {
      server.restore();
    }
  });
});

describe("a save refused after what it was pressed on was closed", () => {
  for (const [name, box, which, said] of [
    ["the skill's text", BODY, "body", "pdf was not saved"],
    ["a support file", FILE, "file", "pdf/references/a.md was not saved"],
  ] as const) {
    test(`${name}: is said, by its name`, async () => {
      answer(pages);
      const server = onDisk();
      try {
        await renderPage("/skills", async (h) => {
          await openRow(h);
          if (which === "file") await openFile(h);
          type(q(h, box), "my line");
          await eventually(() => !under(h, box, "Save").disabled, 3000, "Save on");
          const release = server.hold();
          server.disk[which] = "written meanwhile";
          under(h, box, "Save").click();
          await eventually(() => under(h, box, "Saving…") !== undefined, 3000, "the save on its way");
          q<HTMLElement>(h, '[aria-label="Collapse pdf"]').click();
          await eventually(() => q(h, BODY) === null, 3000, "the row closed");
          await openRow(h);
          release();
          await eventually(() => h.ownerDocument.body.textContent?.includes(said) === true, 3000, "what is said");
        });
      } finally {
        server.restore();
      }
    });
  }
});

describe("words typed while a save is on its way", () => {
  for (const [name, box, which] of [
    ["the skill's text", BODY, "body"],
    ["a support file", FILE, "file"],
  ] as const) {
    test(`${name}: stay, unsaved, and the next save is taken`, async () => {
      answer(pages);
      const server = onDisk();
      try {
        await renderPage("/skills", async (h) => {
          await openRow(h);
          if (which === "file") await openFile(h);
          type(q(h, box), "first words");
          await eventually(() => !under(h, box, "Save").disabled, 3000, "Save on");
          const release = server.hold();
          under(h, box, "Save").click();
          await eventually(() => under(h, box, "Saving…") !== undefined, 3000, "the save on its way");
          type(q(h, box), "first words, and more");
          release();
          await eventually(() => under(h, box, "Save") !== undefined && !under(h, box, "Save").disabled, 3000, "Save on for the rest");
          expect(q<HTMLTextAreaElement>(h, box).value).toBe("first words, and more");
          under(h, box, "Save").click();
          await eventually(() => server.disk.writes.length === 2 && under(h, box, "Revert").disabled, 3000, "the second save");
        });
      } finally {
        server.restore();
      }
      expect(server.disk.writes.map((w) => w.status)).toEqual([200, 200]);
      expect(server.disk[which]).toBe("first words, and more");
    });
  }
});

describe("typing for what was deleted", () => {
  const press = (h: HTMLElement, label: string) => q<HTMLElement>(h.ownerDocument.body as unknown as HTMLElement, label).click();
  const yes = async (h: HTMLElement) => {
    const button = () => [...h.ownerDocument.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Delete") as HTMLButtonElement | undefined;
    await eventually(() => button() !== undefined, 3000, "the question");
    button()!.click();
  };

  for (const [name, box, remove, which] of [
    ["a skill", BODY, '[aria-label="Delete pdf"]', "body"],
    ["a support file", FILE, '[aria-label="Delete references/a.md"]', "file"],
  ] as const) {
    test(`${name}: nothing is left unsaved, and a new one of that name shows its own text`, async () => {
      answer(pages);
      const server = onDisk();
      try {
        await renderPage("/skills", async (h) => {
          await openRow(h);
          if (which === "file") await openFile(h);
          type(q(h, box), "my line");
          await eventually(() => holdsUnsaved(), 3000, "unsaved");
          press(h, remove);
          await yes(h);
          await eventually(() => !holdsUnsaved(), 3000, "nothing left unsaved");
          // The same name again, as the stand-in's listing still has it.
          if (q(h, box) === null) {
            if (which === "file") await openFile(h);
            else await openRow(h);
          }
          await eventually(() => q<HTMLTextAreaElement>(h, box)?.value === server.disk[which], 3000, "its own text");
        });
      } finally {
        server.restore();
      }
    });
  }
});
