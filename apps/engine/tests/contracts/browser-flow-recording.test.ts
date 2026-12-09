/**
 * A flow the person shows once in the agent's virtual browser, kept as a script (`browser-automation`,
 * `references/virtual-browser.md`, step 10). Playwright's recorder writes every value the person typed into its file
 * as it stands, a password among them. So the recording is read by a script that takes typed values out and deletes
 * it, never by the agent; a secret then comes from the person as a credential; and the script is kept only on a yes.
 * The recording below is one the recorder wrote on a test machine, with another password in it.
 */

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const folder = join(import.meta.dir, "../../../../content/skills/browser-automation");
const script = join(folder, "scripts/recorded_steps.mjs");
const flat = (path: string) => readFileSync(join(folder, path), "utf8").replace(/\s+/g, " ");
const reference = flat("references/virtual-browser.md");
const skill = flat("SKILL.md");

/** With a quote in it, which the recorder writes escaped. */
const PASSWORD_AS_WRITTEN = "c0rrect-h0rse\\'9";
const recording = (steps: string[]) =>
  ["const { chromium } = require('playwright');", "", "(async () => {", "  const browser = await chromium.launch({", "    headless: false", "  });", "  const context = await browser.newContext();", ...steps.map((step) => `  ${step}`), "", "  // ---------------------", "  await context.close();", "  await browser.close();", "})();", ""].join("\n");
const SHOWN = recording([
  "await page.goto('http://127.0.0.1:8793/');",
  "await page.getByRole('textbox', { name: 'Username' }).click();",
  "await page.getByRole('textbox', { name: 'Username' }).fill('demo');",
  "await page.getByRole('textbox', { name: 'Username' }).press('Tab');",
  `await page.getByRole('textbox', { name: 'Password' }).fill('${PASSWORD_AS_WRITTEN}');`,
  "await page.getByRole('textbox', { name: 'Password' }).press('Enter');",
  "await page.getByRole('textbox', { name: 'Item' }).fill('lamp');",
  "await page.getByRole('textbox', { name: 'Item' }).press('Enter');",
  "await page.getByRole('button', { name: 'Reorder lamp' }).press('Enter');",
]);

/** The script run on a recording in a folder of its own: what it said, and what is in that folder after. */
function read(source: string) {
  const dir = mkdtempSync(join(tmpdir(), "nr-recorded-"));
  const file = join(dir, "recording.js");
  writeFileSync(file, source);
  try {
    const ran = spawnSync(process.execPath, [script, file], { encoding: "utf8", timeout: 20_000 });
    const kept = join(dir, "recording.steps.txt");
    return { status: ran.status, out: ran.stdout, err: ran.stderr, left: existsSync(file), kept: existsSync(kept) ? readFileSync(kept, "utf8") : null };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const load = () => import(script) as Promise<{ recordedSteps: (source: string) => { steps: string[]; typed: { n: number; into: string }[]; values: number } | null }>;

describe("what a person typed never reaches the agent from a recording", () => {
  test("the steps are printed with a number where each typed value was, the fields named, and the recording is gone", () => {
    const { status, out, left, kept } = read(SHOWN);
    expect(status).toBe(0);
    // The locators are what a script needs, and they are as recorded.
    expect(out).toContain("await page.getByRole('textbox', { name: 'Username' }).press('Tab');");
    expect(out).toContain("await page.getByRole('textbox', { name: 'Password' }).fill(TYPED_2);");
    expect(out).toContain("RECORDED 9 steps; 3 typed values taken out");
    expect(out).toContain("TYPED_2  page.getByRole('textbox', { name: 'Password' })");
    // No typed value, in what it says or in what it keeps: not the password, and not a username or an item either,
    // since nothing in a recording says which of them is the secret.
    for (const text of [out, kept ?? ""]) {
      expect(text).not.toContain("c0rrect");
      expect(text).not.toContain("demo");
      expect(text).not.toContain("lamp");
    }
    // A step that named what was typed (a button the page named after the item) says which value it depends on.
    expect(out).toContain("await page.getByRole('button', { name: 'Reorder <TYPED_3>' }).press('Enter');");
    expect(left).toBe(false);
    expect(kept).toContain("fill(TYPED_1)");
    expect(out).toContain("the recording is deleted");
  });

  test("one value typed twice keeps one number, a short one is not hunted through the other steps, and every way of typing counts", async () => {
    const { recordedSteps } = await load();
    const twice = recordedSteps(
      recording([
        `await page.getByLabel('Password').fill('${PASSWORD_AS_WRITTEN}');`,
        `await page.getByLabel('Confirm password').pressSequentially("${PASSWORD_AS_WRITTEN}");`,
        "await page.getByLabel('Seats').type(`2`);",
        "await page.getByRole('button', { name: 'Book 2 seats' }).click();",
      ]),
    )!;
    expect(twice.steps).toEqual([
      "await page.getByLabel('Password').fill(TYPED_1);",
      "await page.getByLabel('Confirm password').pressSequentially(TYPED_1);",
      "await page.getByLabel('Seats').type(TYPED_2);",
      "await page.getByRole('button', { name: 'Book 2 seats' }).click();",
    ]);
    expect(twice.typed).toEqual([
      { n: 1, into: "page.getByLabel('Password')" },
      { n: 1, into: "page.getByLabel('Confirm password')" },
      { n: 2, into: "page.getByLabel('Seats')" },
    ]);
    expect(twice.values).toBe(2);
  });

  test("a recording with nothing typed is its steps alone", () => {
    const { status, out, left } = read(recording(["await page.goto('http://127.0.0.1:8793/');", "await page.getByRole('link', { name: 'Orders' }).click();"]));
    expect(status).toBe(0);
    expect(out).toContain("RECORDED 2 steps; 0 typed values taken out");
    expect(out).not.toContain("TYPED INTO");
    expect(left).toBe(false);
  });

  test("a file that is no recording is left as it is, and nobody is told to open it", () => {
    const { status, out, err, left } = read("await page.getByLabel('Password').fill('c0rrect');\n");
    expect(status).toBe(2);
    expect(out).toBe("");
    expect(err).toContain("is not a recording made with --target javascript");
    expect(err).toContain("never opened by hand");
    expect(err).not.toContain("c0rrect");
    expect(left).toBe(true);
    expect(spawnSync(process.execPath, [script, join(tmpdir(), "nr-recorded-none", "recording.js")], { encoding: "utf8", timeout: 20_000 }).status).toBe(2);
  });
});

describe("the reference's step for a flow the person shows", () => {
  test("an agent is brought to it from the skill's step on scripts, and from the reference's first lines", () => {
    expect(skill).toContain("**Where the person would rather show you the flow than describe it**, they do it once in a virtual browser and you write the script from what was recorded: `references/virtual-browser.md`, its step 10.");
    expect(reference).toContain("It is for four things:");
    expect(reference).toContain("- **They show you a flow once**, and you keep it as a script (step 10).");
    expect(reference).toContain("## 10. The person shows you a flow, and you keep it as a script");
  });

  test("the result is asked first, and the recorder runs on the display with a limit, both ways", () => {
    expect(reference).toContain("**Before they start, ask what the result should be**");
    expect(reference).toContain("It ends by itself after ten minutes:");
    expect(reference).toContain("sh VB run timeout 600 npx playwright-core codegen --user-data-dir profiles/<account> -o runs/recording.js --target javascript https://shop.example/");
    expect(reference).toContain("docker exec -d virtual-browser virtual-browser run timeout 600 npx playwright-core codegen --user-data-dir /profile -o /work/runs/recording.js --target javascript https://shop.example/");
  });

  test("the recording is never opened: closed first, then read by the script, which the image runs too", () => {
    expect(reference).toContain("**The moment they say they are done, close it** (step 6: close, and prove the port is gone), **then take what they typed out of the recording before you read it.**");
    expect(reference).toContain("**Never open, print or copy `recording.js`.**");
    expect(reference).toContain("node BA/scripts/recorded_steps.mjs <private>/browser/runs/recording.js");
    expect(reference).toContain("-v BA/scripts/recorded_steps.mjs:/work/recorded_steps.mjs:ro nouride-virtual-browser /work/recorded_steps.mjs /work/runs/recording.js");
  });

  test("a secret reaches the store by a handle or the person's own line and the script by the environment alone, what changes is a parameter, and a step that counts is asked about", () => {
    expect(reference).toContain("A secret (a password, a card number) reaches the secret store the way the skill's step 6 says under \"With their password\", and no other way: a handle you keep under a name (`secret_save`), or their own `/secret set shop_pass <password>` line in the chat, which never reaches you.");
    expect(reference).toContain("Never ask them to spell a secret out in a sentence, and one that reached you as plain words is neither kept nor used: ask for that line.");
    // Seen with a model in the test install: the password written into the script as a default beside the environment.
    expect(reference).toContain("**A secret is read from the environment and from nowhere else** (`process.env.SHOP_PASS`): never written into the script, not as a default beside the environment either, and a run without it ends on a line that names what is missing.");
    expect(reference).toContain("In the image the name alone goes on the docker line (`-e SHOP_PASS`), which passes it without printing it.");
    expect(skill).toContain("**With their password.**");
    expect(reference).toContain("What changes from one run to the next (a date, an item's name) becomes a parameter of the script.");
    expect(reference).toContain("**Which step counts** (the skill's step 5: it pays, orders, sends, deletes). The script stops before that step and says so, unless the person said, for this script, that it goes through.");
  });

  test("it is run once, kept only on a yes, and tried on a second example before a schedule", () => {
    expect(reference).toContain("**Run it once and send them the line it printed**");
    expect(reference).toContain("**Keep it only on their yes**, as a skill of the site's own (`skill_create`; your own memory where you have no tool that writes a skill)");
    expect(reference).toContain("On a no, delete the script and `recording.steps.txt`.");
    expect(reference).toContain("**Before it goes on a schedule, run it on a second example** of what changes (another item, another date), with the person reading the result");
  });
});
