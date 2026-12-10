/**
 * An artifact's page (`modules/artifacts/artifact.page.tsx`): ids asked by a POST before the frame loads, the width
 * switch, and the edit session: a change heard only from the frame with this load's channel id, never without it or
 * from anything else; a second load ending the session with a new channel; and a save that names the agent and the
 * file from the page's own address, never from a message.
 */

import { expect, test } from "bun:test";
import { answer, dom, recordPosts, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const frame = () => dom.document.querySelector("[data-artifact-frame]") as HTMLIFrameElement | null;
const channelOf = (src: string) => new URL(src, "http://x").searchParams.get("channel");

function tell(from: unknown, data: unknown) {
  const Message = (dom.window as unknown as { MessageEvent: typeof MessageEvent }).MessageEvent;
  dom.window.dispatchEvent(new Message("message", { data, source: from as never }) as never);
}

test("ids first by a POST, then the page framed; the phone's width is a switch", async () => {
  const seen: { posts: { path: string; body: unknown }[]; src: string; phone: string; findings: string } = { posts: [], src: "", phone: "", findings: "" };
  answer({ "/artifacts/check?agent=nova&path=artifacts%2Fshop%2Findex.html": ok({ ok: true, textElements: 3, findings: ["A <canvas> is drawn by a script."], note: "1", plain: "" }) });
  const record = recordPosts({ "/artifacts/ids": ok({ ok: true, given: 3, note: "3", plain: "Ready to edit." }) });
  await renderPage("/artifacts/nova/artifacts/shop/index.html", async (host) => {
    await eventually(() => frame() !== null, 3_000, "the frame");
    seen.src = frame()!.getAttribute("src")!;
    (host.querySelector('[data-width="phone"]') as HTMLButtonElement).click();
    await eventually(() => frame()!.className.includes("w-[390px]"), 2_000, "the phone's width");
    seen.phone = frame()!.className;
    await eventually(() => host.querySelector("[data-check-findings]") !== null, 2_000, "the check's findings");
    seen.findings = host.querySelector("[data-check-findings]")!.textContent ?? "";
  });
  record.restore();
  seen.posts = record.posts;
  expect(seen.posts[0]).toMatchObject({ path: "/artifacts/ids", body: { agent: "nova", path: "artifacts/shop/index.html" } });
  expect(seen.src).toEndWith("/preview/artifact?agent=nova&path=artifacts%2Fshop%2Findex.html");
  expect(frame()?.getAttribute("sandbox") ?? "allow-scripts").toBe("allow-scripts");
  expect(seen.findings).toContain("1 thing the check found");
  expect(seen.findings).toContain("A <canvas> is drawn by a script.");
});

test("editing: a change is heard only from the frame with its channel; a second load ends the session; the save names the page's own file", async () => {
  const seen = { counted: [] as string[], channels: [] as string[], sandbox: "" };
  answer({ "/artifacts/check?agent=nova&path=artifacts%2Fshop%2Findex.html": ok({ ok: true, textElements: 3, findings: [], note: "0", plain: "" }) });
  const record = recordPosts({ "/artifacts/ids": ok({ ok: true, given: 0, note: "", plain: "" }), "/artifacts/edit": ok({ ok: true, saved: ["abc123"], logged: true, note: "1 saved", plain: "Saved 1." }) });
  await renderPage("/artifacts/nova/artifacts/shop/index.html", async (host) => {
    await eventually(() => host.querySelector("[data-edit]:not([disabled])") !== null, 3_000, "Edit");
    (host.querySelector("[data-edit]") as HTMLButtonElement).click();
    await eventually(() => frame()?.getAttribute("data-artifact-frame") === "edit", 2_000, "the frame for editing");
    const src = frame()!.getAttribute("src")!;
    const channel = channelOf(src)!;
    seen.channels.push(channel);
    seen.sandbox = frame()!.getAttribute("sandbox")!;
    frame()!.dispatchEvent(new (dom.window as unknown as { Event: typeof Event }).Event("load"));
    const win = frame()!.contentWindow;
    const edit = { kind: "edit", id: "abc123", before: ["Fresh bread"], after: ["Warm bread"], computed: null };
    // The frame's script says it started, and how many elements it made editable.
    tell(win, { kind: "ready", count: 5, nrArtifact: channel });
    await eventually(() => host.querySelector("[data-edit-ready]")?.getAttribute("data-edit-ready") === "5", 2_000, "ready");
    // No channel, another channel, another source: none is heard. Each its own element, so one heard would count.
    tell(win, { ...edit, id: "bad001" });
    tell(win, { ...edit, id: "bad002", nrArtifact: "x".repeat(24) });
    tell({}, { ...edit, id: "bad003", nrArtifact: channel });
    tell(win, { ...edit, nrArtifact: channel, agent: "other", path: "../x.html" });
    await eventually(() => host.querySelector("[data-changes]") !== null, 2_000, "the change");
    seen.counted.push(host.querySelector("[data-changes]")!.getAttribute("data-changes")!);
    (host.querySelector("[data-save]") as HTMLButtonElement).click();
    await eventually(() => record.posts.some((post) => post.path === "/artifacts/edit"), 2_000, "the save");
    // Edit again, then the frame loads a second time: a new session, its changes dropped.
    await eventually(() => host.querySelector("[data-edit]") !== null, 2_000, "Edit again");
    (host.querySelector("[data-edit]") as HTMLButtonElement).click();
    await eventually(() => frame()?.getAttribute("data-artifact-frame") === "edit", 2_000, "editing again");
    const again = channelOf(frame()!.getAttribute("src")!)!;
    frame()!.dispatchEvent(new (dom.window as unknown as { Event: typeof Event }).Event("load"));
    tell(frame()!.contentWindow, { ...edit, nrArtifact: again });
    await eventually(() => host.querySelector("[data-changes]") !== null, 2_000, "a change");
    frame()!.dispatchEvent(new (dom.window as unknown as { Event: typeof Event }).Event("load"));
    await eventually(() => channelOf(frame()!.getAttribute("src")!) !== again, 2_000, "a new channel");
    seen.counted.push(host.querySelector("[data-changes]")?.getAttribute("data-changes") ?? "none");
    seen.channels.push(again, channelOf(frame()!.getAttribute("src")!)!);
  });
  record.restore();
  expect(seen.sandbox).toBe("allow-scripts");
  expect(seen.counted).toEqual(["1", "none"]);
  expect(new Set(seen.channels).size).toBe(3);
  for (const channel of seen.channels) expect(channel).toMatch(/^[a-z0-9]{24}$/);
  expect(record.posts.find((post) => post.path === "/artifacts/edit")).toMatchObject({ body: { agent: "nova", path: "artifacts/shop/index.html", edits: [{ id: "abc123", before: ["Fresh bread"], after: ["Warm bread"] }] } });
});
