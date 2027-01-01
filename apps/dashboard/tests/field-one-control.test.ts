/**
 * A `Field` drawn as a label holds one control.
 *
 * A label hands a press anywhere in it (its words, its hint, the room between its controls) to its first control, and
 * names that one alone. Around several controls that is a press on "Days" picking Monday, a press on a hint taking the
 * first account off a person, a press on "What it may do without asking" choosing the first answer. A `Field` around
 * more than one control is a group (`group`), which hands a press to nothing.
 *
 * Read from the source with the compiler: most forms are drawn only after a press, and a mount test reaches few.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import ts from "typescript";

const SRC = join(dirname(import.meta.path), "..", "src");
/** Modules whose components draw a glyph and nothing to press. */
const ICON_MODULES = new Set(["lucide-react", "@/commons/components/brand/logos"]);
/** What an element of the page is to a label: something a press can land on. */
const CONTROLS = new Set(["input", "select", "textarea", "button", "a"]);
const SEVERAL = 2;
/**
 * The controls each of the dashboard's own components draws inside a `Field`. One with its own button beside its box (a
 * password's eye, a list's arrow) is one control: the label's press goes to the box. A component not here stops the
 * test until it is, so a new one is read before a label is put around it.
 */
const DRAWS: Record<string, number> = {
  SearchSelect: 1,
  Combobox: 1,
  PasswordInput: 1,
  AgentSelect: 1,
  ProviderSelect: 1,
  ModelField: 1,
  HeadlineField: 1,
  CopyButton: 1,
  Link: 1,
  NougateHidden: 1,
  FieldsEditor: SEVERAL,
  ToolPicker: SEVERAL,
};

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith(".tsx") ? [path] : [];
  });
}

interface Read {
  /** `file:line label` of every `Field` drawn as a label around more than one control. */
  several: string[];
  /** Components inside such a `Field` that `DRAWS` does not say the controls of. */
  unread: string[];
  /** `file:line label` of every `Field` drawn as a group. */
  groups: string[];
}

/** The `Field`s of one source file, as the rule sees them. */
function fieldsOf(name: string, text: string): Read {
  const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const icons = new Set<string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !ICON_MODULES.has(statement.moduleSpecifier.text)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) for (const one of bindings.elements) icons.add(one.name.text);
  }
  const read: Read = { several: [], unread: [], groups: [] };
  const drawnBy = (tag: ts.JsxTagNameExpression): number => {
    const name = tag.getText();
    if (/^[a-z]/.test(name)) return CONTROLS.has(name) ? 1 : 0;
    if (icons.has(name)) return 0;
    if (DRAWS[name] === undefined) read.unread.push(name);
    return DRAWS[name] ?? 0;
  };
  /** The most controls a piece of JSX can draw at once: one side of a choice, and a list's row as many times as it has rows. */
  const controls = (node: ts.Node): number => {
    if (ts.isConditionalExpression(node)) return Math.max(controls(node.whenTrue), controls(node.whenFalse));
    let count = ts.isJsxElement(node) ? drawnBy(node.openingElement.tagName) : ts.isJsxSelfClosingElement(node) ? drawnBy(node.tagName) : 0;
    ts.forEachChild(node, (child) => void (count += controls(child)));
    return ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "map" ? count * SEVERAL : count;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText() === "Field") {
      const attributes = node.openingElement.attributes.properties.filter(ts.isJsxAttribute);
      const label = attributes.find((one) => one.name.getText() === "label")?.initializer?.getText() ?? "";
      const at = `${name}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${label}`;
      if (attributes.some((one) => one.name.getText() === "group")) read.groups.push(at);
      else if (node.children.reduce((sum, child) => sum + controls(child), 0) > 1) read.several.push(at);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return read;
}

describe("how the rule reads a Field", () => {
  const several = (inside: string, field = 'label="Name"') => fieldsOf("one.tsx", `import { Lock } from "lucide-react";\nconst one = <Field ${field}>${inside}</Field>;`).several.length === 1;

  test("one control is a label's, with its icon and its words; two are not, whatever draws them", () => {
    expect(several('<input className="input" />')).toBe(false);
    expect(several("<div><Lock /><input /><span>days</span></div>")).toBe(false);
    expect(several("<select><option>one</option><option>two</option></select>")).toBe(false);
    expect(several("<PasswordInput />")).toBe(false);
    expect(several("<div><input /><select><option>minutes</option></select></div>")).toBe(true);
    expect(several("<SearchSelect /><Link to=\"/models\">Add one</Link>")).toBe(true);
    expect(several("<input /><button type=\"button\">Add</button>")).toBe(true);
    expect(several("<FieldsEditor />")).toBe(true);
  });

  test("a list's row is drawn many times, and a choice draws one of its two sides", () => {
    expect(several("{days.map((day) => <button key={day}>{day}</button>)}")).toBe(true);
    expect(several("<select>{units.map((unit) => <option key={unit}>{unit}</option>)}</select>")).toBe(false);
    expect(several("{known ? <ProviderSelect /> : <input />}")).toBe(false);
    expect(several("{known ? <ProviderSelect /> : <div><input /><button>Add</button></div>}")).toBe(true);
    expect(several("<input />{more ? <button>Clear</button> : null}")).toBe(true);
  });

  test("a group is never read as a label, and a component the rule does not know is named", () => {
    expect(several("<div><input /><select /></div>", 'group label="Name"')).toBe(false);
    expect(fieldsOf("one.tsx", 'const one = <Field group label="Name"><input /><input /></Field>;').groups).toEqual(['one.tsx:1 "Name"']);
    expect(fieldsOf("one.tsx", 'const one = <Field label="Name"><Unheard /></Field>;').unread).toEqual(["Unheard"]);
  });
});

describe("the dashboard's forms", () => {
  const files = sources(SRC).map((path) => fieldsOf(relative(SRC, path), readFileSync(path, "utf8")));

  test("no Field drawn as a label holds more than one control", () => {
    expect(files.flatMap((one) => one.several)).toEqual([]);
  });

  test("every component a label is put around is one the rule has read", () => {
    expect([...new Set(files.flatMap((one) => one.unread))]).toEqual([]);
  });

  test("the forms with several controls under one name are groups", () => {
    expect(files.flatMap((one) => one.groups).map((at) => at.replace(/:\d+ /, " ")).sort()).toEqual([
      'modules/agents/components/AnsweredBy.tsx "Account"',
      'modules/agents/components/AnsweredBy.tsx "Answered by"',
      'modules/agents/components/CliHowItRuns.tsx "What it may do without asking"',
      'modules/agents/components/NewAgentForm.tsx "Provider"',
      'modules/agents/components/NewAgentForm.tsx "Tools"',
      'modules/agents/components/NewAgentForm.tsx "What it can do"',
      'modules/automations/components/TriggerFields.tsx "Days"',
      'modules/automations/components/TriggerFields.tsx "Run every"',
      'modules/connected-apps/components/AccessForm.tsx "Acts for"',
      'modules/connected-apps/components/AccessForm.tsx "With these agents"',
      'modules/people/index.page.tsx "Accounts (optional)"',
      'modules/secrets/components/SecretForm.tsx "Details (optional)"',
    ]);
  });
});
