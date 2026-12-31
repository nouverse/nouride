/**
 * What the tests of connected apps share: the daemon's side, kept here while a test runs, so what a page then shows is
 * what its own request left there; the people and agents around it; and the ways a person works those pages.
 */

import type { McpServerView, McpSessions, McpSignInAsked, McpTokenView } from "@nouride/wire";
import type { Borrowed } from "./borrowed-globals.ts";
import { answer, dom, renderPage, WIRE, type MountedApp } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

export const DAY = 86_400_000;
export const ok = (body: unknown) => ({ status: 200, body });
const agent = (id: string, displayName: string) => ({ id, displayName, enabled: true, state: "ready", provider: "ollama", model: "m", tools: [], approvals: "careful" });
/** Mira, who reads the page, Dimas, and somebody with a name here and no account of any kind. */
export const AROUND = {
  "/people": ok({ people: [{ key: "dimas", name: "Dimas", ids: ["telegram:555"] }, { key: "mira", name: "Mira", ids: ["web:usr_1"] }, { key: "tamu", name: "Tamu" }] }),
  "/people/me": ok({ person: { key: "mira", name: "Mira", ids: ["web:usr_1"] } }),
  "/status": ok({ ...(WIRE["/status"] as object), agents: [agent("nova", "Nova"), agent("kelana", "Kelana"), agent("sari", "Sari")] }),
};
export const connection = (id: string, more: Partial<McpTokenView> = {}): McpTokenView => ({
  id, person: "mira", agents: ["nova"], scopes: ["agents"], label: id, app: "zed", name: "Zed",
  createdAt: Date.now() - DAY, lastUsedAt: Date.now() - 5 * 60_000, expiresAt: Date.now() + 80 * DAY, lastsDays: 90, renewing: false, signsIn: false, standing: "acts", ...more,
});

const SESSION_APPS = [
  { id: "claude-code", name: "Claude Code", folder: ".claude", variable: "CLAUDE_CONFIG_DIR", then: [] },
  { id: "codex", name: "Codex", folder: ".codex", variable: "CODEX_HOME", then: ["Open Codex and trust them there."] },
];
/** An app whose sessions no computer saves yet. */
export const UNHEARD: Omit<McpSessions, "app"> = { waiting: false, usedAt: null, savedAt: null };

interface Asked {
  method: string;
  path: string;
  body?: unknown;
}

/**
 * The daemon's side: what it holds, what was asked of it, and a refusal for the next change where a test wants one.
 * `asks`: what apps that sign in by themselves ask, by the id a browser is sent to the page with.
 */
export function daemonOf(lent: Borrowed, tokens: McpTokenView[] = [], enabled = true) {
  const view: Required<McpServerView> = { tokens, enabled, admins: ["mira"], adminScopes: ["admin", "secrets"], stands: {}, outside: null, sessionApps: SESSION_APPS };
  // `older`: it answers as a daemon from before these pages does.
  const now = { ...view, older: false, asks: {} as Record<string, McpSignInAsked>, refuse: null as string | null, /** Only what ends so. */ refuseAt: "", asked: [] as Asked[], reads: 0, keys: 0 };
  const other = globalThis.fetch;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const made = (token: McpTokenView) => json({ token, value: token.signsIn ? null : `nmcp_EXAMPLE-${(now.keys += 1)}-not-a-real-key`, enabled: now.enabled }, 201);
  const put = (id: string, to: Partial<McpTokenView>) => {
    now.tokens = now.tokens.map((one) => (one.id === id ? { ...one, ...to } : one));
    return now.tokens.find((one) => one.id === id)!;
  };
  lent.borrow({
    fetch: (async (input: RequestInfo, init?: RequestInit) => {
      const path = new URL(String(typeof input === "string" ? input : (input as Request).url), "http://localhost").pathname.replace(/^\/api\/control/, "");
      if (!path.startsWith("/mcp-server")) return other(input, init);
      const method = init?.method ?? "GET";
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      const over = () => json({ error: "no sign-in waits under that id", plain: "This is over. Go back to the app and start again there." }, 404);
      const waits = /^\/mcp-server\/sign-ins\/(.+)$/.exec(path)?.[1];
      if (method === "GET") {
        now.reads += 1;
        if (waits) return now.asks[waits] ? json(now.asks[waits]) : over();
        if (now.older) return json({ enabled: now.enabled, tokens: now.tokens.map(({ app: _, name: _n, lastsDays: _l, renewing: _r, signsIn: _s, standing: _h, sessions: _e, ...kept }) => kept) });
        return json({ enabled: now.enabled, tokens: now.tokens, admins: now.admins, adminScopes: now.adminScopes, stands: now.stands, outside: now.outside, sessionApps: now.sessionApps } satisfies McpServerView);
      }
      now.asked.push({ method, path, ...(body ? { body } : {}) });
      if (now.refuse && path.endsWith(now.refuseAt)) return json({ error: "refused", plain: now.refuse }, 400);
      if (waits) {
        if (!now.asks[waits]) return over();
        delete now.asks[waits];
        return json({ to: `https://app.example/back?${body!.allow ? "code=its-code" : "error=access_denied"}` });
      }
      if (method === "PUT") return json({ enabled: (now.enabled = body!.enabled as boolean) });
      const [, id = "", key] = /^\/mcp-server\/tokens(?:\/([^/]+))?(?:\/(key|session-key))?$/.exec(path)!;
      const days = body?.ttl_days as number | undefined;
      const lasting = days === undefined ? {} : { lastsDays: days || null, expiresAt: days ? Date.now() + days * DAY : null };
      if (method === "POST" && !id) {
        const { ttl_days: _, signs_in: signsIn = false, ...access } = body!;
        const hooked = SESSION_APPS.find((one) => one.id === access.app);
        const token = connection("fresh", { name: null, lastUsedAt: null, ...access, ...lasting, signsIn: signsIn as boolean, sessions: hooked ? { app: hooked.id, ...UNHEARD } : null });
        now.tokens = [...now.tokens, token];
        return made(token);
      }
      if (key === "session-key") {
        const { sessions } = now.tokens.find((one) => one.id === id)!;
        put(id, { sessions: { ...sessions!, waiting: true } });
        return json({ value: `nmcs_EXAMPLE-${(now.keys += 1)}-not-a-real-key` }, 201);
      }
      if (key) return made(put(id, { renewing: true }));
      if (method === "PATCH") return json({ token: put(id, { ...(body as Partial<McpTokenView>), ...lasting }) });
      now.tokens = now.tokens.filter((one) => one.id !== id);
      return json({ id, revoked: true });
    }) as unknown,
  });
  /** The computer a command was made for has run it. */
  const runs = (id: string) => void put(id, { sessions: { ...now.tokens.find((one) => one.id === id)!.sessions!, waiting: false, usedAt: Date.now() } });
  return { now, calls: (id: string) => void put(id, { lastUsedAt: Date.now(), renewing: false }), runs };
}

export const said = (host: HTMLElement) => host.textContent?.replace(/\s+/g, " ") ?? "";
export const says = (host: HTMLElement, words: string) => eventually(() => said(host).includes(words), 3_000, `"${words}"`);
export const toasts = (host: HTMLElement) => [...host.querySelectorAll('[role="status"], [role="alert"]')].map((one) => said(one as HTMLElement)).join(" | ");
export const follow = (host: HTMLElement, words: string) => ([...host.querySelectorAll("a")].find((one) => one.textContent?.trim().endsWith(words)) as HTMLElement).click();
export const box = (host: HTMLElement, label: string) => [...host.querySelectorAll("label")].find((one) => said(one).startsWith(label))!.querySelector("input")!;
export const choose = (host: HTMLElement, label: string, value: string) => {
  const select = [...host.querySelectorAll("label, div")].find((one) => said(one as HTMLElement).startsWith(label) && one.querySelector("select"))!.querySelectorAll("select");
  const field = [...select].find((one) => [...one.options].some((option) => option.value === value))!;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
  field.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("change", { bubbles: true }));
};
/** The card of what only a trusted app is given, by its own title. */
export const more = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("section")].find((one) => said(one).startsWith("More access"))!;
export const unfold = async (host: HTMLElement) => {
  more(host).querySelector("button")!.click();
  await eventually(() => more(host).querySelectorAll("input").length > 0, 2_000, "More access opened");
};
export const flip = async (host: HTMLElement, label: string) => {
  const was = box(host, label).checked;
  box(host, label).click();
  await eventually(() => box(host, label).checked !== was, 2_000, `${label} switched`);
};
/** The page's main buttons: one at most, in whatever state it is. */
export const main = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>(".btn-primary")].map((one) => one.textContent?.trim());
export const step = (host: HTMLElement, number: number) => host.querySelector<HTMLElement>(`[data-step="${number}"]`)!;
/** The step an app's sessions are saved by, wherever it stands among the others. */
export const sessionsStep = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-step]")].find((one) => said(one).includes("Save its sessions"))!;
export const ticked = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-step]")].filter((one) => one.dataset.done).map((one) => Number(one.dataset.step));

/** The page at `path`, with the people and agents around it, given to `walk` once it is there. */
export const at = (path: string, walk: (host: HTMLElement, app: MountedApp) => Promise<void>, around: Parameters<typeof answer>[0] = {}) => {
  answer({ ...AROUND, ...around });
  return renderPage(path, walk);
};
