/**
 * Skills' Explore tab, drawn against the daemon's recorded answers: Nouverse's list of public skills before a word is
 * typed and after a search, and the error alone when it does not answer. Installing by a repository's address stays
 * above it.
 */

import { describe, expect, test } from "bun:test";
import { answer, errors, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually, sleep } from "./wait.ts";

useMountHarness();

describe("Skills Explore", () => {
  const settle = async () => {
    for (let i = 0; i < 6; i += 1) await sleep(10);
  };
  const clickText = async (host: HTMLElement, selector: string, text: string) => {
    const target = [...host.querySelectorAll(selector)].find((el) => el.textContent?.includes(text)) as HTMLElement | undefined;
    if (!target) throw new Error(`nothing matching ${selector} with "${text}"`);
    target.click();
    await settle();
  };

  const search = async (host: HTMLElement, words: string) => {
    await clickText(host, '[role="tab"]', "Explore");
    const input = host.querySelector('input[aria-label="Search skills"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!;
    setter.call(input, words);
    input.dispatchEvent(new (input.ownerDocument.defaultView as unknown as typeof globalThis).Event("input", { bubbles: true }));
    await settle();
    await clickText(host, 'button[type="submit"]', "Search");
  };

  test("the tab says what install means, opens on Nouverse's picks, and offers one search and a repository field", async () => {
    const html = await renderPage("/skills", (host) => clickText(host, '[role="tab"]', "Explore"));
    expect(errors.filter((line) => /Error|error boundary|Cannot read/.test(line))).toEqual([]);
    expect(html).toContain("Find a skill");
    expect(html).toContain("nothing runs until you do");
    expect(html).toContain("Install from a repository or URL");
    // One list, as Connectors' Explore is: no hub to pick, and nothing of a hub's name over the search.
    expect(html).not.toContain("All hubs");
    expect(html).toContain("Nouverse's list of public skills");
    // Before a word is typed: Nouverse's own list, said as that, with which of it Nouverse picked.
    expect(html).toContain('data-explore-list="catalog"');
    expect(html).toContain("Nouverse's picks</p>");
    expect(html).toContain("Nouverse's picks first, from Nouverse's list of public skills, updated");
    expect(html).not.toContain("Most used on ClawHub");
    expect(html.match(/title="Picked by Nouverse"/g)).toHaveLength(1);
    // Installing by repository comes first: it is the one that needs no searching.
    expect(html.indexOf("Install from a repository or URL")).toBeLessThan(html.indexOf("Find a skill"));
  });

  test("words typed are not a search: the list stays Nouverse's picks until Search is pressed", async () => {
    const html = await renderPage("/skills", async (host) => {
      await clickText(host, '[role="tab"]', "Explore");
      const input = host.querySelector('input[aria-label="Search skills"]') as HTMLInputElement;
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, "pdf");
      input.dispatchEvent(new (input.ownerDocument.defaultView as unknown as typeof globalThis).Event("input", { bubbles: true }));
      await settle();
      await settle();
    });
    expect(html).toContain('data-explore-list="catalog"');
    expect(html).toContain("Nouverse's picks</p>");
    expect(html).not.toContain("Matching");
  });

  test("a search lists Nouverse's matches with Install: what each is called, who made it, how much it is used, how many match", async () => {
    const html = await renderPage("/skills", (host) => search(host, "pdf"));
    expect(html).toContain("Matching “pdf”");
    expect(html).toContain("4,012 matches in Nouverse's list of public skills, updated");
    expect(html).toContain("github:anthropics/skills/skills/pdf");
    // A repository's skill has no installs to count: its repository's stars are said, never "0 installs".
    expect(html).toContain("51,234 stars");
    expect(html).not.toContain(">0 installs<");
    expect(html).toContain("492,992 installs");
    // ClawHub's is called what its maker called it, with its own name in the reference under it.
    expect(html).toContain(">self improving agent</span>");
    expect(html).toContain("by pskoett");
    expect(html).toMatch(/<\/svg> Install<\/button>/);
    expect(html).not.toContain("did not answer");
    // The page scrolls, not the list.
    expect(html).not.toMatch(/data-explore-hits[^>]*overflow-y-auto/);
  });

  test("when Nouverse's list does not answer, the page says so and lists nothing in its place; a repository still installs", async () => {
    const plain = "The list of skills could not be reached. Try again in a moment. Skills you already have are not affected.";
    const down = { status: 424, body: { error: "Nouverse's list of skills did not answer: HTTP 503", plain } };
    answer({ "/skills/hub/popular": down, "/skills/hub/search": down });
    for (const html of [
      await renderPage("/skills", (host) => clickText(host, '[role="tab"]', "Explore")),
      await renderPage("/skills", (host) => search(host, "pdf")),
    ]) {
      expect(html.split(plain)).toHaveLength(2);
      expect(html).not.toContain("data-explore-list");
      expect(html).not.toContain("ClawHub</span>");
      // Not reached is not "nothing exists".
      expect(html).not.toContain("Nothing found");
      expect(html).toContain("Install from a repository or URL");
    }
  });

  test("a second install started leaves the first one running: its button stays off until it answers", async () => {
    const real = globalThis.fetch;
    const held: (() => void)[] = [];
    globalThis.fetch = ((input: unknown, init?: RequestInit) => {
      if (!String(input).includes("/skills/hub/install")) return (real as typeof fetch)(input as RequestInfo, init);
      return new Promise<Response>((done) => held.push(() => done(new Response(JSON.stringify({ ok: false, error: "no" }), { headers: { "content-type": "application/json" } }))));
    }) as typeof fetch;
    try {
      await renderPage("/skills", async (host) => {
        await clickText(host, '[role="tab"]', "Explore");
        const buttons = () => [...host.querySelectorAll("button")].filter((b) => b.textContent?.trim() === "Install");
        await eventually(() => buttons().length > 1, 3000, "two rows");
        const [first, second] = buttons() as [HTMLButtonElement, HTMLButtonElement];
        first.click();
        await eventually(() => first.disabled && held.length === 1, 3000, "the first on its way");
        second.click();
        await eventually(() => second.disabled && held.length === 2, 3000, "the second on its way");
        expect(first.disabled).toBe(true);
        for (const release of held) release();
        await eventually(() => !first.disabled && !second.disabled, 3000, "both answered");
      });
    } finally {
      globalThis.fetch = real;
    }
  });
});
