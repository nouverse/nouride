/**
 * The apps this page knows how to connect, each with what to do in it and what to paste there. Any other that takes an
 * MCP server is "Another app". What a line says of an app is that app's own: its menus, its files, its words.
 */

import type { ReactNode } from "react";
import type { Connection } from "./connections";

/** One thing to paste, where an app takes several apart. */
export interface Piece {
  label: string;
  text: string;
}

export interface ConnectedApp {
  /** Kept with the connection, so it stays as it is. */
  id: string;
  name: string;
  /** Two letters where a logo would be. */
  mark: string;
  kind: string;
  how: ReactNode;
  /** What is pasted there: one text with the address and the key in it, or each apart. */
  paste: (address: string, key: string) => string | Piece[];
  /**
   * For an app that comes in from the internet and signs in by itself: the sites it is sent back to once it is let in.
   * It is given the address alone.
   */
  signsInFrom?: readonly string[];
  /** Where the lines that tell it when to use Nouride go. */
  tell: ReactNode;
}

const json = (value: unknown): string => JSON.stringify(value, null, 2);
const bearer = (key: string): string => `Bearer ${key}`;

export const APPS: readonly ConnectedApp[] = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    mark: "GP",
    kind: "web and phone",
    how: (
      <>
        On chatgpt.com, open <b>Plugins</b>, press the plus and choose <b>Add custom MCP server</b>. Paste this as its <b>Server URL</b> and pick <b>OAuth</b>. {/* plain-words-ok: what ChatGPT's own page calls it */}
      </>
    ),
    paste: (url) => url,
    signsInFrom: ["chatgpt.com"],
    tell: <>Paste it in <b>Settings, Personalization, Custom instructions</b>.</>,
  },
  {
    id: "claude",
    name: "Claude",
    mark: "Cl",
    kind: "web, desktop, phone",
    how: (
      <>
        In Claude, open <b>Customize</b>, then <b>Connectors</b>. Choose <b>Add</b>, then <b>Add custom connector</b>, and paste this.
      </>
    ),
    paste: (url) => url,
    signsInFrom: ["claude.ai", "claude.com"],
    tell: <>Paste it in <b>Settings, Your Claude, Instructions</b>.</>,
  },
  {
    id: "claude-code",
    name: "Claude Code",
    mark: "CC",
    kind: "coding agent",
    how: "Run this in a terminal on the computer where you use Claude Code.",
    paste: (url, key) => `claude mcp add --scope user --transport http nouride ${url} \\\n  --header "Authorization: ${bearer(key)}"`, // plain-words-ok: a command to paste
    tell: <>Add it to <b>CLAUDE.md</b> in your project.</>, // plain-words-ok: the file by the name the app reads it under
  },
  {
    id: "codex",
    name: "Codex",
    mark: "Cx",
    kind: "coding agent",
    how: "Open config.toml in Codex's own folder, add this at its end, and start Codex again.", // plain-words-ok: the file by the name Codex gives it
    paste: (url, key) => `[mcp_servers.nouride]\nurl = "${url}"\nhttp_headers = { Authorization = "${bearer(key)}" }`, // plain-words-ok: settings to paste
    tell: <>Add it to <b>AGENTS.md</b> in your project.</>, // plain-words-ok: the file by the name the app reads it under
  },
  {
    id: "zed",
    name: "Zed",
    mark: "Z",
    kind: "editor",
    how: "Open Zed's settings.json and add this.", // plain-words-ok: the file by the name Zed gives it
    paste: (url, key) => json({ context_servers: { nouride: { url, headers: { Authorization: bearer(key) } } } }),
    tell: <>Add it to <b>.rules</b> in your project.</>,
  },
  {
    id: "t3-code",
    name: "T3 Code",
    mark: "T3",
    kind: "coding app",
    how: "In T3 Code, open Settings, then Tools. Press Add server, name it nouride, choose URL and paste these.", // plain-words-ok: what the form there calls it
    paste: (url, key) => [
      { label: "Address", text: url },
      { label: "Header", text: "Authorization" },
      { label: "Its value", text: bearer(key) },
    ],
    tell: <>Add it to <b>AGENTS.md</b> in your project.</>, // plain-words-ok: the file by the name the app reads it under
  },
  {
    id: "orca",
    name: "Orca",
    mark: "Or",
    kind: "coding app",
    how: "In Orca, open Settings, then MCP servers. Choose Add a server, then Custom server, and paste this.", // plain-words-ok: what Orca's own menu calls it
    paste: (url, key) => json({ mcpServers: { nouride: { type: "http", url, headers: { Authorization: bearer(key) } } } }),
    tell: <>Add it to <b>AGENTS.md</b> in your project.</>, // plain-words-ok: the file by the name the app reads it under
  },
  {
    id: "openbot",
    name: "OpenBot",
    mark: "OB",
    kind: "chat app",
    how: "In OpenBot, open Marketplace, then Apps. Press Add custom, choose Streamable HTTP, name it nouride and paste these.", // plain-words-ok: what the form there calls it
    paste: (url, key) => [
      { label: "Address", text: url },
      { label: "Header", text: "Authorization" },
      { label: "Its value", text: bearer(key) },
    ],
    tell: <>Add it in <b>Agent settings, Instructions</b>.</>,
  },
  {
    id: "hermes",
    name: "Hermes",
    mark: "He",
    kind: "personal agent",
    how: "Run this in a terminal where Hermes is installed. It asks for the key.",
    paste: (url, key) => [
      { label: "Command", text: `hermes mcp add nouride --url ${url}` }, // plain-words-ok: a command to paste
      { label: "Key", text: key },
    ],
    tell: <>Add it to <b>SOUL.md</b>, in Hermes' own folder.</>, // plain-words-ok: the file by the name Hermes gives it
  },
  {
    id: "openclaw",
    name: "OpenClaw",
    mark: "OC",
    kind: "personal agent",
    how: "Run this in a terminal where OpenClaw is installed.",
    // Without `--no-probe` it is refused while OpenClaw's gateway runs, which is most of the time.
    paste: (url, key) => `openclaw mcp add nouride --url ${url} \\\n  --transport streamable-http --no-probe \\\n  --header "Authorization=${bearer(key)}"`, // plain-words-ok: a command to paste
    tell: <>Add it to <b>AGENTS.md</b>, in OpenClaw's workspace folder.</>, // plain-words-ok: the file by the name OpenClaw gives it
  },
  {
    id: "other",
    name: "Another app",
    mark: "+",
    kind: "anything with MCP", // plain-words-ok: the word to look for in the app
    how: "In the app, add an MCP server over HTTP and paste these two. The key is its bearer token.", // plain-words-ok: the words to look for in the app
    paste: (url, key) => [
      { label: "Address", text: url },
      { label: "Key", text: key },
    ],
    tell: "Add it to the app's own instructions or rules.",
  },
];

const OTHER = APPS.at(-1)!;

/** The app a connection was made for; one made on the command line, or for an app no longer here, is another app. */
export const appOf = (id: string | null | undefined): ConnectedApp => APPS.find((app) => app.id === id) ?? OTHER;

/** The app that is sent back to `site`, as its card has it; null where that is none of theirs. */
export const appFrom = (site: string | null): ConnectedApp | null => APPS.find((app) => site !== null && app.signsInFrom?.includes(site)) ?? null;

/** A connection as its page calls it. One that has not said its name yet is "the app". */
export const calledIn = (token: Pick<Connection, "name">): string => token.name ?? "the app";
/** The same where a sentence starts with it. */
export const asTitle = (name: string): string => `${name.charAt(0).toUpperCase()}${name.slice(1)}`;

/** Two letters for a connection: its app's, or its own name's. */
export function markOf(token: Pick<Connection, "app" | "name">): string {
  const app = appOf(token.app);
  if (app !== OTHER || !token.name) return app.mark;
  const [first = "", second] = token.name.split(/[\s._-]+/).filter(Boolean);
  return second ? `${first.charAt(0)}${second.charAt(0)}`.toUpperCase() : `${first.charAt(0).toUpperCase()}${first.slice(1, 2)}`;
}
