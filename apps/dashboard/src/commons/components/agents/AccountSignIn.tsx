/**
 * A coding CLI account's sign-in while it runs: polled, shown as the CLI's own steps (`CliSignIn`), and said to its
 * caller once it signed in, so the accounts are asked again. One that ended without that stays, with what it printed,
 * until it is closed: taken away at once, nothing said why the account was still signed out. Shared by the Models
 * page, where accounts are kept, and the first-run setup, where a person with no API key signs in the one their first
 * agent answers with.
 */

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api } from "@/commons/lib/api";
import { CliSignIn } from "@/commons/components/agents/CliSignIn";

export function AccountSignIn({ cli, account, admin, onEnded }: { cli: { id: string; name: string }; account: string; admin: boolean; onEnded: () => void }) {
  const queryClient = useQueryClient();
  const key = ["cli-account-login", cli.id, account];
  const login = useQuery({ queryKey: key, queryFn: () => api.accountLogin(cli.id, account), refetchInterval: (query) => (query.state.data && !query.state.data.login?.running ? false : 1_500), gcTime: 0 });
  // `gcTime` 0: a second try must not open on what the first one ended with.
  const now = login.data?.login;
  const running = now?.running ?? true;
  const signedIn = now?.signedIn === true;
  const was = useRef(running);
  useEffect(() => {
    if (was.current && !running && signedIn) onEnded();
    was.current = running;
  }, [running, signedIn, onEnded]);
  if (!login.data) return null;
  // Asked only after a start, so none here is one the daemon no longer holds: it was restarted in the middle.
  if (!now) {
    return (
      <div className="space-y-2">
        <p className="text-warning text-xs">The sign-in for the account {account} was cut off before it finished. Close this and sign in again.</p>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onEnded}>Close</button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <CliSignIn
        what={`account ${account}`}
        cliName={cli.name}
        admin={admin}
        login={now}
        answer={(text) => api.answerAccountLogin(cli.id, account, text)}
        stop={() => api.stopAccountLogin(cli.id, account)}
        onChanged={() => void queryClient.invalidateQueries({ queryKey: key })}
      />
      {running || signedIn ? null : <button type="button" className="btn btn-ghost btn-sm" onClick={onEnded}>Close</button>}
    </div>
  );
}
