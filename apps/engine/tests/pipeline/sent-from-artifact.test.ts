/**
 * A file an agent sends from one of its own artifact's pages is recorded on its turn with that page, and the
 * transcript hands the page to the dashboard, which draws the file in the artifact's card and not a second time as a
 * row. A file from anywhere else, and one that is no page of an artifact, carries none.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ToolContext } from "@nouride/shared";
import { privateWorkspace } from "@nouride/persona";
import { AttachmentStore } from "@/modules/attachments/store.ts";
import { createSendTool } from "@/modules/tools/builtins/send.ts";
import { toTurnPayload } from "@/modules/turns/transcript.ts";
import { FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

let bench: Bench | undefined;
afterEach(() => bench?.dispose());

describe("a file sent from a page of the agent's own artifact", () => {
  test("is kept on the turn with that page, which the transcript gives; any other file has none", async () => {
    const dashboard = new FakeGateway("web:dashboard");
    bench = await pipelineBench({ turns: [], gateway: dashboard, deps: ({ dataDir }) => ({ attachments: new AttachmentStore({ rootDir: join(dataDir, "attachments"), maxBytes: 1_000_000 }) }) });
    const made = bench;
    const own = privateWorkspace(made.config.daemon.workspaceDir, "nouva");
    mkdirSync(join(own, "artifacts/laporan/assets"), { recursive: true });
    mkdirSync(join(own, "notes"), { recursive: true });
    writeFileSync(join(own, "artifacts/laporan/index.html"), "<h1>Laporan</h1>");
    writeFileSync(join(own, "artifacts/laporan/laporan.pdf"), "%PDF-1.4 a report");
    // Beside an HTML page a picture is what the page shows, and one level down a file is the page's own: neither is a page.
    writeFileSync(join(own, "artifacts/laporan/grafik.png"), new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]));
    writeFileSync(join(own, "artifacts/laporan/assets/data.csv"), "a,b\n1,2\n");
    writeFileSync(join(own, "notes/catatan.md"), "# Catatan\n");

    const ctx = { agentId: "nouva", gatewayId: dashboard.id, chatId: "web-1", senderId: "usr_1", workspaceDir: own, workspaceRoots: [] } as unknown as ToolContext;
    const session = made.sessions.load({ agentId: "nouva", gatewayId: dashboard.id, chatId: "web-1" }).id;
    const turn = made.turns.begin({ sessionId: session, agentId: "nouva", gatewayId: dashboard.id, chatId: "web-1", prompt: "kirim laporannya" });
    const tool = createSendTool({ send: (at, file) => made.pipeline.sendAttachment(at, file), sendTogether: (at, files) => made.pipeline.sendAttachment(at, files), maxBytes: 1_000_000 });

    for (const path of ["artifacts/laporan/laporan.pdf", "notes/catatan.md"]) expect((await tool.execute({ path }, ctx)).isError).toBe(false);
    // A set is recorded file by file, as one is.
    expect((await tool.execute({ paths: ["artifacts/laporan/index.html", "artifacts/laporan/grafik.png", "artifacts/laporan/assets/data.csv"] }, ctx)).isError).toBe(false);
    const kept = Object.fromEntries((made.turns.get(turn)!.attachments ?? []).map((file) => [file.name, file.page]));
    expect(kept).toEqual({
      "laporan.pdf": "/artifacts/nouva/artifacts/laporan/laporan.pdf",
      "catatan.md": undefined,
      "index.html": "/artifacts/nouva/artifacts/laporan/index.html",
      "grafik.png": undefined,
      "data.csv": undefined,
    });
    // What a browser is told: the page, beside the address of the kept copy, and still no path on disk.
    const told = toTurnPayload({ ...made.turns.get(turn)!, steps: [] }).attachments ?? [];
    const pdf = told.find((file) => file.name === "laporan.pdf")!;
    expect(pdf.page).toBe("/artifacts/nouva/artifacts/laporan/laporan.pdf");
    expect(pdf.url).toMatch(/^turns\/[^/]+\/files\/\d+$/);
    expect(JSON.stringify(told)).not.toContain(own);
    expect("page" in told.find((file) => file.name === "catatan.md")!).toBe(false);
    // The platform is handed the file, never where it was read from.
    const handed = dashboard.sent.flatMap((msg) => msg.attachments ?? []);
    expect(handed.map((file) => file.filename)).toEqual(["laporan.pdf", "catatan.md", "index.html", "grafik.png", "data.csv"]);
    expect(handed.some((file) => "readFrom" in file)).toBe(false);
  });
});
