/**
 * The engine's check of an artifact: whether the page is what an artifact is, one static page whose content is
 * written in the file. Findings, never a refusal: the page still opens. What it finds is what does not work on an
 * artifact's page, whose policy lets no request leave it, and what an edit cannot reach:
 *
 * - a script that fetches (nothing it asks for comes);
 * - content from another host, or a script or style beside the file (none is fetched);
 * - a `<canvas>`, which a script draws: not editable, blank wherever scripts do not run;
 * - an element left empty for a script to fill, and a page with no words of its own at all;
 * - a `data-computed` naming a script that is not in the folder.
 */

import { attr, elements, isTextElement, tokens, tree } from "./artifact-html.ts";

export interface ArtifactCheck {
  /** Text elements an edit can reach. */
  textElements: number;
  findings: string[];
  /** Each script `data-computed` names, and where in the agent's folder it may be: beside the page, or from the folder's top. */
  computed: { named: string; paths: string[] }[];
}

const FETCHES = /\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|EventSource|\bimport\s*\(/;
const ELSEWHERE = /^(?:[a-z][a-z0-9+.-]*:)?\/\//i;
/** What a tag loads into the page, by its attribute: an anchor's `href` is a way out, not content. */
const LOADS: Record<string, string> = { script: "src", img: "src", iframe: "src", source: "src", video: "src", audio: "src", embed: "src", object: "data", link: "href" };

/** `path` in the folder `folder`, as the page names it: relative to the page's own folder. */
function inFolder(folder: string, path: string): string {
  const parts = folder ? folder.split("/") : [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

export function checkArtifact(html: string, folder: string): ArtifactCheck {
  const findings: string[] = [];
  const list = tokens(html);
  const scripts: string[] = [];
  for (const [i, token] of list.entries()) {
    if (token.kind !== "open") continue;
    const next = list[i + 1];
    if (token.name === "script" && next?.kind === "raw") scripts.push(html.slice(next.start, next.end));
    const attribute = LOADS[token.name];
    const value = attribute ? attr(token, attribute)?.trim() : null;
    if (token.name === "link" && !/stylesheet|icon|preload|modulepreload/i.test(attr(token, "rel") ?? "")) continue;
    if (!value || value.startsWith("data:") || value.startsWith("#")) continue;
    if (ELSEWHERE.test(value)) findings.push(`<${token.name}> loads ${value.slice(0, 80)}: nothing from another host is fetched on an artifact's page. Put it in the file (inline SVG, a data: picture).`);
    else if (token.name === "script" || token.name === "link") findings.push(`<${token.name}> loads ${value.slice(0, 80)} beside the file: an artifact is one file, and that is not loaded. Put it in the page.`);
  }
  if (scripts.some((code) => FETCHES.test(code))) findings.push("A script fetches when the page loads: no request leaves an artifact's page, so what it asks for never comes. Write the data into the file.");
  if (list.some((token) => token.kind === "open" && token.name === "canvas")) findings.push("A <canvas> is drawn by a script: its words cannot be edited, and it is blank where scripts do not run. Draw it as inline SVG.");
  const all = elements(tree(html));
  const textElements = all.filter((el) => isTextElement(html, el)).length;
  if (textElements === 0) findings.push("The page has no words of its own to edit: its content is all drawn by its scripts, or there is none.");
  const code = scripts.join("\n");
  for (const el of all) {
    const id = attr(el.tag, "id");
    if (!id || el.children.length > 0 || /^(script|style|img|input|br|hr|canvas|svg|iframe)$/.test(el.tag.name)) continue;
    if (code.includes(`"${id}"`) || code.includes(`'${id}'`) || code.includes(`#${id}`)) findings.push(`#${id} is empty until a script fills it: write its content into the file.`);
  }
  const named = [...new Set(all.map((el) => attr(el.tag, "data-computed")).filter((path): path is string => Boolean(path)))];
  const computed = named.map((path) => ({ named: path, paths: [...new Set([inFolder(folder, path), inFolder("", path)])].filter(Boolean) }));
  return { textElements, findings, computed };
}
