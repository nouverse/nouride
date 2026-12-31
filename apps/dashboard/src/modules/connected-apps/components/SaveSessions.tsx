/**
 * An app's sessions saved automatically: the one command that is run on the computer the app is on, what else is done
 * there, and the wait for it. Nouride cannot reach that computer, so this page can only show the way.
 */

import { type ReactNode, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { McpSessionApp } from "@nouride/wire";
import { Details } from "@/commons/components/ui/Details";
import { ErrorNote } from "@/commons/components/ui/ui";
import { api } from "@/commons/lib/api";
import { ago } from "@/commons/lib/format";
import { CONNECTED_APPS } from "../hooks/use-connected-apps";
import { waitsForComputer } from "../lib/access";
import type { Connection } from "../lib/connections";
import { keepKey, keyOf, masked, sessionsOf } from "../lib/keys";
import { NotCopied, Paste, small, Stands, Step, WithKey } from "./Pasting";

/** The key of a command for one more computer, kept for the page that shows it. */
export async function forOneMore(connection: string): Promise<string> {
  const { value } = await api.makeMcpSessionKey(connection);
  keepKey(sessionsOf(connection), value);
  return value;
}

export function SaveSessions({
  token,
  app,
  mark,
  main,
  outside,
}: {
  token: Connection;
  app: McpSessionApp;
  mark: ReactNode;
  /** What the person is here to do now: its Copy is the page's main button. */
  main: boolean;
  /** This install's site as the internet reaches it. */
  outside: string | null;
}) {
  const queryClient = useQueryClient();
  const [key, setKey] = useState(() => keyOf(sessionsOf(token.id)));
  const [copied, setCopied] = useState(false);
  const [whole, setWhole] = useState(false);
  const make = useMutation({
    mutationFn: () => forOneMore(token.id),
    onSuccess: async (made) => {
      setKey(made);
      await queryClient.invalidateQueries({ queryKey: CONNECTED_APPS });
    },
  });
  const ran = !waitsForComputer(token);
  if (!key) {
    return (
      <Step mark={mark} done={ran} title="Save its sessions">
        <p className="text-sm text-base-content/75">
          {ran ? `This is set up on a computer that was here ${ago(token.sessions!.usedAt!)}. Another one takes a command of its own.` : `The command for it is shown one time only. Make one, and run it on the computer where you use ${app.name}.`}
        </p>
        <button type="button" className={small(main && !ran)} disabled={make.isPending} onClick={() => make.mutate()}>
          {ran ? "Add a computer" : "Make a command"}
        </button>
        {make.error ? <ErrorNote error={make.error} /> : null}
      </Step>
    );
  }
  // An app moves about with its computer, so by the address that is good everywhere, where there is one.
  const command = `curl -fsSL '${outside ?? window.location.origin}/mcp?hook=${app.id}' | sh -s -- ${key}`; // plain-words-ok: a command to paste
  return (
    <Step mark={mark} done={ran || copied} title="Save its sessions">
      <p className="text-sm leading-relaxed text-base-content/75">Run this once in a terminal, on the computer where you use {app.name}.</p>
      <Paste text={command} main={main && !ran && !copied} note="Your key is in it. It is shown this one time." onCopied={(ok) => (ok ? setCopied(true) : setWhole(true))}>
        <WithKey text={command} value={key} shown={whole ? key : masked(key)} />
      </Paste>
      {whole ? <NotCopied /> : null}
      {app.then.map((line) => (
        <p key={line} className="text-sm leading-relaxed text-base-content/75">
          {line}
        </p>
      ))}
      <p className="text-sm leading-relaxed text-base-content/75">
        It covers one profile of {app.name}, the one you run it for. One you leave out, such as a profile for a client's work, sends nothing.
      </p>
      <p className="text-sm leading-relaxed text-base-content/75">Your agents can look each session up. What they would remember about you from it waits for your yes, under Memory.</p>
      {token.scopes.includes("memory") ? <p className="text-sm leading-relaxed text-base-content/75">Each session begins with a few lines of what they remember about you.</p> : null}
      <Details>
        <p>It runs on macOS, Linux and WSL, with Node.js 18 or later, or Bun.</p>
        <p>
          The profile is <code>~/{app.folder}</code>, or the folder that <code>{app.variable}</code> names when you run it.
        </p>
        <p>
          Turned off here, it takes itself out. By hand: <code>sh ~/{app.folder}/nouride/hook.sh remove</code>
        </p>
      </Details>
      <Stands waiting={!ran}>{ran ? "That computer is set up, from its next session on" : "Waiting for that computer"}</Stands>
    </Step>
  );
}
