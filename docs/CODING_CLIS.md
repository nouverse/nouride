# Adding a coding CLI

An agent can be run by a coding CLI instead of a model Nouride calls. Nouride drives the CLI over the Agent Client
Protocol (ACP): it starts the CLI's ACP mode, opens a session per conversation, and answers its permission requests
through Nouride's own gate. Nothing that drives a CLI names one. Everything a CLI needs is its **row**, one file of
`packages/acp/src/clis/`.

## The steps

1. **Find out how it runs, on a Linux machine with no account and no browser.** Install it the way its own
   documentation says. Start its ACP mode and send `initialize` and `session/new`. Read its version command, how its
   sign-in behaves with no browser (it should print a link, a code, or ask for one pasted back), and what it says when
   signed out. A CLI with no ACP mode on Linux cannot be built in.
2. **Write its row** as `packages/acp/src/clis/<id>.ts`, exporting one `CliRow` (the shape is `clis/row.ts`, each field
   explained there), and add it to the list in `clis/index.ts`. The fields most CLIs need:
   - `command` and `args`: what starts its ACP mode.
   - `install`, and `package` with `tested` where it ships on npm (Nouride then reads its newest version and offers
     updates). A CLI its maker installs with a script of its own gives `script` instead (the script's address, and
     where under HOME it leaves the CLI), and its `install` is `nouride agents install <id>`: the card's Install then
     has the daemon run it, as it does an npm one (`external-agents/cli-jobs.ts`), and its Uninstall takes off what that
     install put there (`scriptUninstall`). Give `script.leaves` what else the maker's installer puts under HOME (a
     second name it links the CLI by, the folder its versions are kept in, its own cache), each a path of its own under
     HOME, read from a real install: without it an uninstall leaves a link to nothing and the maker's folder behind.
   - `profileEnv` and `profileFiles`: the variable that points it at a profile folder (its sign-in and settings), and
     files a new profile starts with, such as the setting that keeps it from updating itself. Absent: its `HOME`.
   - `modes`: Nouride's three presets as the session modes the CLI offers. On *Free in its folder* Nouride allows
     whatever the CLI still asks, so a CLI with no mode that asks nothing takes its least asking one there.
   - `steering` or `steerByPrompt`: how it takes a message mid-prompt, by `_session/steering` (its handshake says so)
     or as a second prompt into the running one, from a version on. Neither: the message is its next prompt.
   - `instructionFile` and `skillsDir`: where Nouride writes the agent's instructions and copies its skills.
     `skillsDir` is where the CLI reads its user skills in any folder, under its profile folder or, where it has none,
     under its HOME. Prove it on a real install: put a skill there and have the CLI list it.
   - `login`, `status`, `signedOut`: how a person signs it in from the dashboard's terminal, and how Nouride tells it is
     signed in. A `status` command that exits 0 whether or not it is signed in is no status: leave it out.
   - `authenticate`: the sign-in methods to name when it refuses a session as signed out.
   - `fetches`: the names its connector gives the calls of its own tools that read the web, where it says such a call
     otherwise than by ACP's kind `fetch`. What the agent's own call of that kind, or of one of those names, brought is
     outside content for the turn (`external-agents/updates.ts`): a command run with the lent `exec` after it asks
     before it uses a credential sent in chat. Name only a tool seen in its source, its documentation or a real turn.
   - `limit`, `use`, `readUse`: how a refusal for the account's limit is marked, what it says of its use while it works,
     and how its account's use is asked for at any time. `readUse` parses the answer into `CliUse`, the one shape
     every CLI's use is shown and acted on in.
3. **Mark it `experimental: true` until it has run on a real account.** It is offered with an Experimental label and
   names no `tested` versions. Once a turn has run on it, take the flag off and record the versions it ran (one its
   maker's script installs has none to record: the script installs the newest). Give it `ownKept: true` as well: a
   person may already have a `[[external_clis]]` row of its id, and that row is then kept, not refused at the upgrade.
4. **Test it.** `packages/acp/tests/clis.test.ts` holds every row to the shape; a parse in `readUse` gets a test with
   the answer its maker sends. Docs: the manual's coding CLIs page in both languages, and the release notes.

A CLI a person adds by hand (`[[external_clis]]` in `config.toml`) is a row of the same shape, without the promise that
it was tried. It takes some of a row's fields, written in snake_case and each checked at load
(`config/global/external-clis.ts`): `skills_dir` is `skillsDir`, held to folder names joined by `/`, so what a person
writes cannot name a place outside the profile folder or the HOME it is read under. A row without it is given no
skills.
