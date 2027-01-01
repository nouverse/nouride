/**
 * Whole answers read from streams, as the daemon opens its providers (`boot/stores.ts`): what a turn's closing request,
 * a reviewer's verdict and a summary are asked through. `[llm.streaming] enabled` is read at each request, so a save
 * that switches it off holds from the next one, and what leaves is still masked of the credentials the daemon knows.
 */

import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, serveHttp } from "@nouride/runtime";
import { openStores } from "@/boot/stores.ts";
import { parseConfig } from "@/modules/config/global/index.ts";
import { tempDir } from "../helpers.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

/** An environment variable for this test alone. */
function setEnv(name: string, value: string): void {
  const was = process.env[name];
  cleanup.push(() => {
    if (was === undefined) delete process.env[name];
    else process.env[name] = was;
  });
  process.env[name] = value;
}

test("asked for as a stream while streaming is on, in one piece once it is switched off, masked either way", async () => {
  const bodies: { stream?: boolean; messages: { content: string }[] }[] = [];
  const server = serveHttp({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (req) => {
      const body = (await req.json()) as (typeof bodies)[number];
      bodies.push(body);
      if (!body.stream) return Response.json({ choices: [{ message: { content: "in one piece" }, finish_reason: "stop" }] });
      return new Response('data: {"choices":[{"delta":{"content":"from a stream"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { headers: { "content-type": "text/event-stream" } });
    },
  });
  const root = tempDir("stores");
  cleanup.push(() => removePath(root), () => server.stop(true));
  setEnv("HOME", root);
  setEnv("GW_KEY", "key-of-the-gateway-0123456789");

  const config = parseConfig({
    daemon: { data_dir: join(root, "data"), agents_dir: join(root, "agents"), workspace_dir: join(root, "workspace") },
    memory: { dir: join(root, "memory") },
    providers: { gw: { kind: "openai", base_url: `http://127.0.0.1:${server.port}/v1`, api_key: "gw_key" } },
  });
  const stores = await openStores({ config, configPath: join(root, "config.toml"), progress: { phase: "" }, agent: () => undefined });
  cleanup.push(() => stores.db.close());
  await stores.secrets.set("mine", "value-somebody-kept-9876543210");
  const ask = async () => (await stores.providers.get("gw").chat({ model: "m", messages: [{ role: "user", content: "it is value-somebody-kept-9876543210" }] })).text;

  expect(await ask()).toBe("from a stream");
  config.llm.streaming.enabled = false;
  expect(await ask()).toBe("in one piece");
  expect(bodies.map((body) => body.stream)).toEqual([true, false]);
  for (const body of bodies) expect(JSON.stringify(body)).not.toContain("value-somebody-kept");
});
