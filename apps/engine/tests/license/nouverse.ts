/**
 * Nouverse's answers to a Nouride that asks about a license, as its test service gave them: each copied whole, with the
 * names in it replaced. `BUILD` alone is written from the service's contract, as no Pro was registered there.
 *
 * And a Nouverse of a test's own: what it answers by path, and everything it was asked.
 */

import { join } from "node:path";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import type { NouRate } from "@nouride/wire";
import type { Edition } from "@/modules/license/client.ts";

export const ID = "NRD-SERV-TEST-0002";
export const SECRET = "s".repeat(43);

const said = <P extends object>(payload: P, message = "OK", status = 200) => ({ status, body: { success: true, message, payload, error: null } });
const refused = (status: number, message: string, error: object | null) => ({ status, body: { success: false, message, payload: null, error } });

const IDENTITY = { deviceId: ID, endpoint: "https://service.nouverse.tech", appUrl: "https://app.nouverse.tech", edition: "pro", kind: "server" };
const TAKEN = { identity: IDENTITY, license: { name: "Nouride Pro" }, owner: { name: "Ana", email: "ana@example.com" } };

export const BUILD = {
  tag: "v0.8.99",
  notesUrl: "https://nouride.com/releases/0.8.99",
  artifact: "nouride-pro-linux-x64",
  checksumFile: "CHECKSUMS-pro",
  sha256: "ab".repeat(32),
  size: 93_000_000,
  url: "https://builds.example/nouride-pro-linux-x64.tar.gz?X-Amz-Signature=1",
  checksumUrl: "https://builds.example/CHECKSUMS-pro?X-Amz-Signature=2",
  signatureUrl: "https://builds.example/CHECKSUMS-pro.sig?X-Amz-Signature=3",
  expiresAt: "2026-12-23T06:15:00.000Z",
};

/** What the Vault had of the two. A picture's address opens for two days, by what follows its `?`. */
export const COMMUNITY = {
  url: "https://app.nouverse.tech/vault/products/nouride-community",
  description: "For one person, with agents on their own machine.",
  benefits: ["All your agents, with memory, automations and missions", "Telegram, Discord, WhatsApp and your browser", "Your own subscription or API key for the models", "One account on the dashboard"],
  picture: { url: "https://files.example/vault-images/29c81023/31484a1f.jpg?X-Amz-Date=20261225T000000Z&X-Amz-Expires=172800&X-Amz-Signature=1", alt: "Nouride Community: one Nouride just for you" },
  price: null,
  moves: null,
} satisfies Edition;
export const PRO = {
  url: "https://app.nouverse.tech/vault/products/nouride-pro",
  description: "For a family or a team that shares one Nouride.",
  benefits: ["An account for each person", "Their own chats, automations and missions", "Admin, operator and viewer roles"],
  picture: { url: "https://files.example/vault-images/4be2bff7/b1b6fe33.jpg?X-Amz-Date=20261225T000000Z&X-Amz-Expires=172800&X-Amz-Signature=2", alt: "Nouride Pro: one Nouride for all of you" },
  price: { credits: "500", was: null, unit: "NOU" as const },
  moves: { limit: 3, months: 3 },
} satisfies Edition;
/** What a NOU costs there: ten US cents, or a thousand rupiah. */
export const RATE = { USD: "10", IDR: "1000" } satisfies NouRate;
/** The smallest picture there is: its format's own mark, and nothing after it. */
export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]);

/** What an offer says beside the two editions and the rate, and all it said before a service that has them. */
const BESIDE = {
  product: { name: "Nouride Pro", url: PRO.url },
  build: { state: "none", tag: null },
  targets: [],
  libraryUrl: "https://app.nouverse.tech/vault/library",
  connectUrl: "https://app.nouverse.tech/connect",
};

export const ANSWERS = {
  offer: said({ rate: { unit: "NOU", ...RATE }, community: { name: "Nouride Community", ...COMMUNITY }, pro: { name: "Nouride Pro", ...PRO, price: { ...PRO.price, fiat: "≈ $50" } }, ...BESIDE }),
  offerWithoutEditions: said(BESIDE),
  offerRefused: refused(422, "Validation failed", { version: "Invalid input: expected string, received undefined" }),
  taken: said(TAKEN, "License taken"),
  unknownCode: refused(404, "No license has this code. Check it, or make a new one in your Nouverse Library", { license: "NOT_FOUND" }),
  onMachine: refused(409, "This license is on another machine. Move it in your Nouverse Library first", { license: "ON_MACHINE" }),
  connect: said({
    deviceCode: "W3-3EguLgVeEL8MBOdckGigJOtYUYBD2QAeUFPQqXxc",
    userCode: "Y0FT-J72N",
    url: "https://app.nouverse.tech/connect",
    link: "https://app.nouverse.tech/connect?code=Y0FT-J72N",
    buyUrl: "https://app.nouverse.tech/vault/products/nouride-pro?connect=Y0FT-J72N",
    expiresAt: "2026-12-23T05:30:22.498Z",
    interval: 5,
  }),
  pending: said({ state: "pending", expiresAt: "2026-12-23T05:30:22.498Z", interval: 5 }),
  denied: said({ state: "denied" }),
  expired: said({ state: "expired" }),
  approved: said({ state: "approved", taken: TAKEN }),
  build: said({ build: BUILD }),
  noBuild: said({ build: null, reason: "none" }),
  ended: said({ build: null, reason: "retired", retired: { reason: "refunded", at: "2026-12-23T03:42:41.960Z" } }, "This license has ended", 410),
  movedAway: refused(401, "Unknown license or bad secret", null),
} as const;

export interface Asked {
  method: string;
  url: string;
  body: Record<string, unknown> | null;
  init: RequestInit;
}

/** `body`: an answer in its envelope, a page of a proxy's, or a file. */
type Answer = { status: number; body: object | string | Uint8Array };

/** A Nouverse that answers by path: the same each time, or what a function says of the ask. An unnamed path is a test's mistake. */
export function nouverse(answers: Record<string, Answer | ((asked: Asked) => Answer | Promise<Answer>)>) {
  const asked: Asked[] = [];
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    const one: Asked = { method: init.method ?? "GET", url, body: init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null, init };
    asked.push(one);
    const path = new URL(url).pathname.replace("/api/licenses/nouride", "");
    const answer = answers[path];
    if (!answer) throw new Error(`nothing answers ${path} in this test`);
    const { status, body } = typeof answer === "function" ? await answer(one) : answer;
    if (body instanceof Uint8Array) return new Response(new Blob([Uint8Array.from(body)]), { status });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": typeof body === "string" ? "text/html" : "application/json" } });
  }) as unknown as typeof fetch;
  return { asked, fetchImpl };
}

/** A data directory of a test's own, and its end. */
export function dataDirectory(): { dataDir: string; appliance: string; remove: () => void } {
  const root = mkdtempSync(join(tmpdir(), "nouride-license-"));
  const dataDir = join(root, ".nouride", "data");
  mkdirSync(dataDir, { recursive: true });
  return { dataDir, appliance: join(dataDir, "appliance"), remove: () => rmSync(root, { recursive: true, force: true }) };
}
