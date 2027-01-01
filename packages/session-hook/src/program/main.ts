/**
 * The program on the other computer: called by an app at its events, by a process of ours that sends, and by the script
 * that puts it in or takes it out (`script.ts`). Built into one file that Node.js 18 and Bun run (`program.macro.ts`).
 *
 * Called by an app it says nothing of what goes wrong, and ends well: a session is never held up or stopped by this.
 */

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HOOK_APPS, type HookApp, MOMENTS, OVER } from "../apps.ts";
import { type Here, Moments } from "./moments.ts";
import { ask } from "./nouride.ts";
import { folderIn, keptIn, keyFileIn, profileOf, putIn, Refused, starterIn, takeOut } from "./place.ts";

const program = fileURLToPath(import.meta.url);
const appBy = (id: string): HookApp | undefined => HOOK_APPS.find((app) => app.id === id);

/** What a Nouride that does not take the key said, for whoever put it in the command. */
function refusal(status: number | undefined, said: Record<string, unknown>, address: string): string {
  if (status === undefined) return `Nothing answers at ${address} from here. Is Nouride running, and can this computer reach it?`;
  if (status === 410 && said.nouride === OVER) return "This key opens nothing any more. Turn the switch on again on the app's page in Nouride, and run the command it shows then.";
  if (status === 404) return "Nouride lets no connected app in now. Switch that on again on its Connected apps page, then run this again.";
  return `Nouride did not take this key (${status}). Its Connected apps page says how the app stands.`;
}

function putsIn(app: HookApp, [address = "", key = "", js = "node"]: string[]): void {
  if (!/^[\w-]{20,}$/.test(key)) throw new Refused(`This is not a whole key. Copy the whole command from ${app.name}'s page in Nouride.`);
  const profile = profileOf(app);
  putIn(app, profile, { address, key, js, program: readFileSync(program, "utf8") }, {
    answers: (keyFile) => {
      const answer = ask({ address, keyFile }, "opening", 15);
      if (answer?.status !== 200) throw new Refused(refusal(answer?.status, answer?.said ?? {}, address));
    },
    ends: (before) => void ask(before, "end", 5, {}),
  });
  const settings = JSON.parse(readFileSync(join(profile, app.file), "utf8")) as { disableAllHooks?: unknown };
  const lines = [
    `${app.name} saves its sessions to Nouride from its next one on.`,
    "",
    `  Profile   ${profile}, and no other one`,
    `  Nouride   ${address}`,
    "  Sent      what you write and what it answers, when a session is over. Not what its tools print.",
    "            Keys and passwords are taken out here first.",
    `  Take out  sh ${starterIn(folderIn(profile))} remove`,
    ...[...app.then, ...(settings.disableAllHooks === true ? [`Hooks are switched off in this profile (disableAllHooks in ${app.file}): nothing is saved until that is gone.`] : [])].flatMap((line) => ["", line]),
  ];
  console.log(lines.join("\n"));
}

function takesOut(app: HookApp, profile: string): void {
  console.log(takeOut(app, profile) ? `Taken out of ${profile}. Its sessions are saved no more.` : `There is nothing of Nouride in ${profile}.`);
}

/** Called by the app, or to send: from the folder it was put in. */
function serves(word: string, rest: string[]): void {
  const folder = dirname(program);
  const kept = keptIn(folder);
  const app = appBy(kept?.app ?? "");
  if (!kept || !app) return;
  const keyFile = keyFileIn(folder);
  const key = readFileSync(keyFile, "utf8");
  const here: Here = {
    folder,
    ask: (what, seconds, body) => {
      const answer = ask({ address: kept.address, keyFile }, what, seconds, body);
      // Put in again meanwhile with another key: what is said of the one before is not said of what is here now.
      return readFileSync(keyFile, "utf8") === key ? answer : null;
    },
    later: (sessions) => spawn("sh", [starterIn(folder), "send", ...sessions], { detached: true, stdio: "ignore" }).unref(),
    takeOut: () => void takeOut(app, dirname(folder)),
  };
  const moments = new Moments(here);
  if (word === "send") return moments.send(rest);
  const moment = MOMENTS.find((one) => one === word);
  if (!moment) return;
  const print = moments.came(moment, JSON.parse(readFileSync(0, "utf8")) as object);
  if (print) process.stdout.write(print);
}

const [word = "", ...rest] = process.argv.slice(2);
const byHand = word === "put-in" || word === "take-out" || word === "remove";
try {
  const app = appBy(byHand && word !== "remove" ? (rest[0] ?? "") : (keptIn(dirname(program))?.app ?? ""));
  if (word === "put-in" && app) putsIn(app, rest.slice(1));
  else if (word === "take-out" && app) takesOut(app, profileOf(app));
  else if (word === "remove" && app) takesOut(app, dirname(dirname(program)));
  else if (byHand) throw new Refused(`${basename(dirname(program))} is not whole. Take it out with the command on the app's page in Nouride.`);
  else serves(word, rest);
} catch (error) {
  if (byHand) {
    console.error(error instanceof Refused ? error.message : `It did not work: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
