/**
 * The connections as these pages read them, whole. From an update until the daemon is started anew the page is new and
 * the daemon is not: what it leaves out is filled in here, once, with what it meant.
 */

import type { McpServerView, McpTokenView } from "@nouride/wire";

export type Connection = Required<McpTokenView>;
export type Connections = Required<Omit<McpServerView, "tokens">> & {
  tokens: Connection[];
  /** The daemon is from before these pages: it lists its keys, lets them in or not and takes one back, and no more. */
  older: boolean;
};

/** Such a daemon knew a key by the name it was made under, and let every one of them do all it says. */
export const wholeOf = ({ tokens, ...server }: McpServerView): Connections => ({
  admins: [],
  adminScopes: [],
  stands: {},
  outside: null,
  sessionApps: [],
  ...server,
  older: server.adminScopes === undefined,
  tokens: tokens.map((token) => ({ app: null, name: token.label, expiresAt: null, lastsDays: null, renewing: false, signsIn: false, standing: "acts", sessions: null, ...token })),
});
