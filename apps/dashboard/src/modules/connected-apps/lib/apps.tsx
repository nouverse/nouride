/**
 * The apps this page knows how to connect, each with what to do in it and what to paste there. Any other that takes an
 * MCP server is "Another app". What a line says of an app is that app's own: its menus, its files, its words.
 */

import type { ReactNode } from "react";
import type { McpTokenView } from "@nouride/wire";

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
  how: string;
  /** What is pasted there: one text with the address and the key in it, or each apart. */
  paste: (address: string, key: string) => string | Piece[];
  /** Where the lines that tell it when to use Nouride go. */
  tell: ReactNode;
}

const json = (value: unknown): string => JSON.stringify(value, null, 2);
const bearer = (key: string): string => `Bearer ${key}`;

export const APPS: readonly ConnectedApp[] = [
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
    how: "In T3 Code, open Settings, then Tools, add a server and paste these.",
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
    how: "In OpenBot, add a custom MCP server and paste these.", // plain-words-ok: what OpenBot's own form calls it
    paste: (url, key) => [
      { label: "Address", text: url },
      { label: "Header", text: "Authorization" },
      { label: "Its value", text: bearer(key) },
    ],
    tell: "Add it to your bot's own instructions.",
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
    paste: (url, key) => `openclaw mcp add nouride --url ${url} \\\n  --transport streamable-http \\\n  --header "Authorization=${bearer(key)}"`, // plain-words-ok: a command to paste
    tell: <>Add it to <b>AGENTS.md</b>, in OpenClaw's own folder.</>, // plain-words-ok: the file by the name OpenClaw gives it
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

/** A connection as its page calls it. One that has not said its name yet is "the app". */
export const calledIn = (token: Pick<McpTokenView, "name">): string => token.name ?? "the app";
/** The same where a sentence starts with it. */
export const asTitle = (name: string): string => `${name.charAt(0).toUpperCase()}${name.slice(1)}`;

/** Two letters for a connection: its app's, or its own name's. */
export function markOf(token: Pick<McpTokenView, "app" | "name">): string {
  const app = appOf(token.app);
  if (app !== OTHER || !token.name) return app.mark;
  const [first = "", second] = token.name.split(/[\s._-]+/).filter(Boolean);
  return second ? `${first.charAt(0)}${second.charAt(0)}`.toUpperCase() : `${first.charAt(0).toUpperCase()}${first.slice(1, 2)}`;
}
