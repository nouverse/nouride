/**
 * What a row says of a coding CLI's sign-in while the daemon is still asking it (`use-cli-accounts.ts`,
 * `CodingClis.tsx`). The list answers before the CLIs have, so an agent may have no answer yet: each word here keeps
 * "not asked yet" apart from "signed out", which before meant the same row.
 */

import { describe, expect, test } from "bun:test";
import type { CliAccountView, CliAccountsView } from "@nouride/wire";
import { signInStands, stillChecking } from "@/commons/hooks/use-cli-accounts";
import { accountStands, accountsGlance, checkedWords } from "@/modules/models/components/CodingClis";

const agent = (signedIn: boolean | null, more: { checking?: true; checkedAt?: number } = {}) => ({ id: "a", name: "A", signedIn, ...more });
const account = (signedIn: boolean | null, agents: CliAccountView["agents"]): CliAccountView => ({ name: "work", signedIn, agents });
const cli = (accounts: CliAccountView[]): CliAccountsView => ({ id: "codex", name: "Codex", installed: true, install: "", shared: false, canLogin: true, accounts });

describe("one agent's sign-in", () => {
  test("answers, cannot, or is being asked where nothing is known yet", () => {
    expect(signInStands(agent(true))).toBe("answers");
    expect(signInStands(agent(false))).toBe("cannot");
    expect(signInStands(agent(null, { checking: true }))).toBe("asking");
    // The CLI was asked and could not say: that is not "being asked".
    expect(signInStands(agent(null))).toBe("cannot");
    // Asked again: the answer before is kept.
    expect(signInStands(agent(true, { checking: true }))).toBe("answers");
    expect(signInStands(agent(false, { checking: true }))).toBe("cannot");
  });

  test("when it was found, and that it is asked again", () => {
    const now = 10_000_000;
    expect(checkedWords({}, now)).toBe("Not checked yet");
    expect(checkedWords({ checking: true }, now)).toBe("Not checked yet, checking now");
    expect(checkedWords({ checkedAt: now - 3 * 3_600_000 }, now)).toBe("Checked 3 h ago");
    expect(checkedWords({ checkedAt: now - 5 * 60_000, checking: true }, now)).toBe("Checked 5 min ago, checking now");
  });
});

describe("an account", () => {
  test("signed in here says so whatever its agents' checks are doing", () => {
    expect(accountStands(account(true, [agent(null, { checking: true })]))).toBe("in");
  });

  test("not signed in here: its agents' own sign-ins decide, and one not asked yet is not one signed out", () => {
    expect(accountStands(account(false, [agent(true), agent(true)]))).toBe("own");
    expect(accountStands(account(false, [agent(true), agent(null, { checking: true })]))).toBe("asking");
    // One known to be signed out is enough to say so, whatever is still asked.
    expect(accountStands(account(false, [agent(false), agent(null, { checking: true })]))).toBe("out");
    expect(accountStands(account(false, [agent(null)]))).toBe("out");
    expect(accountStands(account(false, []))).toBe("out");
  });

  test("a CLI's accounts in a few words: one not signed in first, then one still asked, then how many are in", () => {
    const asking = account(false, [agent(null, { checking: true })]);
    expect(accountsGlance([asking])).toEqual({ words: "Checking the sign-in", out: false });
    expect(accountsGlance([account(true, []), asking])).toEqual({ words: "Checking the sign-in", out: false });
    expect(accountsGlance([account(false, [agent(false)]), asking])).toEqual({ words: "1 of 2 not signed in", out: true });
    expect(accountsGlance([account(true, []), account(false, [agent(true)])])).toEqual({ words: "2 accounts signed in", out: false });
    expect(accountsGlance([])).toBeNull();
  });
});

describe("whether the list is asked again", () => {
  test("while any agent on any account of any CLI is being checked, and not after", () => {
    expect(stillChecking(undefined)).toBe(false);
    expect(stillChecking([cli([account(false, [agent(true, { checkedAt: 5 })])])])).toBe(false);
    expect(stillChecking([cli([account(true, [])]), cli([account(false, [agent(true), agent(false, { checking: true })])])])).toBe(true);
    // One of several on an account is enough.
    expect(stillChecking([cli([account(false, [agent(true), agent(false, { checking: true })])])])).toBe(true);
    expect(stillChecking([cli([account(true, [])])])).toBe(false);
  });
});
