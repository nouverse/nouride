/**
 * Every regular expression the sources hold: written as one, and put together at run time with `new RegExp(…)`. The parts of
 * those are read as far as the file says them (a constant of its own, a template, a list joined); what is only known when
 * it runs, such as an agent's name, stands as one letter.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const ROOT = join(import.meta.dir, "../../../../..");
const UNKNOWN = "a";

export interface Written {
  at: string;
  source: string;
  flags: string;
}

function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** A pattern as it is written, `/…/flags`, in its two parts. */
function parts(literal: string): [source: string, flags: string] {
  const end = literal.lastIndexOf("/");
  return [literal.slice(1, end), literal.slice(end + 1)];
}

/** What an expression says as a text, and as the items of a list. */
class Reader {
  private readonly named = new Map<string, ts.Expression>();

  constructor(tree: ts.SourceFile) {
    for (const statement of tree.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      for (const { name, initializer } of statement.declarationList.declarations) if (ts.isIdentifier(name) && initializer) this.named.set(name.text, initializer);
    }
  }

  text(node: ts.Node, deep = 0): string {
    if (deep > 12) return UNKNOWN;
    const inner = (one: ts.Node) => this.text(one, deep + 1);
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isRegularExpressionLiteral(node)) return parts(node.text)[0];
    if (ts.isTaggedTemplateExpression(node)) return node.tag.getText() === "String.raw" ? this.template(node.template, true, inner) : UNKNOWN;
    if (ts.isTemplateExpression(node)) return this.template(node, false, inner);
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) return inner(node.expression);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) return inner(node.left) + inner(node.right);
    if (ts.isIdentifier(node)) return this.named.has(node.text) ? inner(this.named.get(node.text)!) : UNKNOWN;
    if (ts.isPropertyAccessExpression(node) && node.name.text === "source") return inner(node.expression);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "join") {
      return this.items(node.expression.expression, deep).join(node.arguments[0] ? inner(node.arguments[0]) : ",");
    }
    return UNKNOWN;
  }

  private items(node: ts.Expression, deep: number): string[] {
    if (ts.isIdentifier(node) && this.named.has(node.text)) return this.items(this.named.get(node.text)!, deep + 1);
    if (!ts.isArrayLiteralExpression(node)) return [UNKNOWN];
    return node.elements.flatMap((one) => (ts.isSpreadElement(one) ? this.items(one.expression, deep + 1) : [this.text(one, deep + 1)]));
  }

  private template(node: ts.TemplateLiteral, raw: boolean, inner: (one: ts.Node) => string): string {
    const said = (part: ts.TemplateLiteralLikeNode): string => (raw ? (part.rawText ?? part.text) : part.text);
    if (ts.isNoSubstitutionTemplateLiteral(node)) return said(node);
    return said(node.head) + node.templateSpans.map((span) => inner(span.expression) + said(span.literal)).join("");
  }
}

/** Each pattern once, as it is written, with the first place it stands. */
export function patterns(): Map<string, Written> {
  const found = new Map<string, Written>();
  const members = ["apps/engine", "apps/cli", ...readdirSync(join(ROOT, "packages")).map((name) => `packages/${name}`)];
  for (const file of members.map((member) => join(ROOT, member, "src")).filter(existsSync).flatMap(sources)) {
    const code = readFileSync(file, "utf8");
    if (!code.includes("/")) continue;
    const tree = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
    const reader = new Reader(tree);
    const keep = (node: ts.Node, source: string, flags: string): void => {
      const written = `/${source}/${flags}`;
      const line = tree.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      if (!found.has(written)) found.set(written, { at: `${relative(ROOT, file)}:${line}`, source, flags });
    };
    const visit = (node: ts.Node): void => {
      if (ts.isRegularExpressionLiteral(node)) keep(node, ...parts(node.text));
      if (ts.isNewExpression(node) && node.expression.getText() === "RegExp") {
        const [source, flags] = node.arguments ?? [];
        if (source) keep(node, reader.text(source), flags && ts.isStringLiteralLike(flags) ? flags.text : "");
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  return found;
}
