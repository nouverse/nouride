/**
 * A room before anybody wrote in it (`EmptyState.tsx`): the agents in it, by name, and who answers what is written there.
 *
 * It said that nobody answers unless tagged, over a box whose own line names the agent that does, and called a room
 * nobody named by its agents' ids. An account that only looks was asked to type.
 */

import { describe, expect, test } from "bun:test";
import type { OpenRoom } from "@nouride/wire";
import { answer, renderPage, useMountHarness } from "./mount-harness.ts";
import { as, ok, roomPages } from "./room-pages.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const greeting = (host: HTMLElement) => host.querySelector("h2 + p.max-w-md") as HTMLElement | null;
/** What the room at `path` says of itself: its name, and the words under it. */
async function said(pages: Parameters<typeof answer>[0], path = "/chat/room/room_1"): Promise<{ name: string; words: string; box: string | undefined; placeholder: string | undefined }> {
  let read = { name: "", words: "", box: undefined as string | undefined, placeholder: undefined as string | undefined };
  answer(pages);
  await renderPage(path, async (host) => {
    await eventually(() => greeting(host) !== null, 4_000, "the empty room");
    const words = greeting(host)!;
    read = { name: words.previousElementSibling!.textContent!, words: words.textContent!, box: host.textContent!.match(/No tag: [^.]+\./)?.[0], placeholder: host.querySelector<HTMLTextAreaElement>("[data-composer]")?.placeholder };
  });
  return read;
}

describe("a room nobody has written in", () => {
  test("says who answers there, as the line under its box does", async () => {
    const others = "To ask another one, tag it with @: it reads everything said since it last spoke.";
    expect(await said(roomPages({}))).toMatchObject({ name: "Launch", words: `2 agents are in this room. Nouva answers what you write here. ${others}`, box: "No tag: Nouva answers." });
    // Changed on another page since the room was opened: its row in the list has the newer word.
    expect(await said(roomPages({ row: { untagged: "nix" } }))).toMatchObject({ words: `2 agents are in this room. Nix answers what you write here. ${others}`, box: "No tag: Nix answers." });
    expect(await said(roomPages({ untagged: null }))).toMatchObject({ words: "2 agents are in this room. Nobody answers until you tag one with @. It reads everything said since it last spoke.", box: "No tag: nobody answers here." });
  });

  test("with one agent there is no other to ask, and with none left nobody to tag", async () => {
    expect((await said(roomPages({ members: ["nix"], untagged: "nix" }))).words).toBe("One agent is in this room. Nix answers what you write here.");
    expect((await said(roomPages({ members: ["nix"], untagged: null }))).words).toBe("One agent is in this room. Nobody answers until you tag it with @. It reads everything said since it last spoke.");
    expect((await said(roomPages({ members: [], untagged: null }))).words.trim()).toBe("No agent is in this room.");
  });

  test("a topic is called a topic, in its box too", async () => {
    const topic = await said(roomPages({}), "/chat/room/room_2");
    expect(topic.name).toBe("Port permits");
    expect(topic.words).toStartWith("2 agents are in this topic. Nouva answers what you write here.");
    expect(topic.placeholder).toBe("Message the topic");
    expect((await said(roomPages({}))).placeholder).toBe("Message the room");
  });

  test("one nobody named goes by its agents' names, as its bar does", async () => {
    const pages = roomPages({});
    const { title: _named, ...room } = (pages["/rooms/room_1"]!.body as { room: OpenRoom }).room;
    expect((await said({ ...pages, "/rooms/room_1": ok({ room }) })).name).toBe("Nouva, Nix");
  });

  test("an account that only looks is told that nobody wrote yet, and asked for nothing", async () => {
    expect(await said(roomPages({ me: as("viewer") }))).toEqual({ name: "Launch", words: "2 agents are in this room. Nobody has written here yet.", box: undefined, placeholder: undefined });
  });
});
