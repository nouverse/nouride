/**
 * The engine's check of an artifact's page: whether what it loads will load. Findings, never a refusal: the page still
 * opens. A page loads the files of its own folder and nothing else (`artifact-policy.ts`), so what it finds is what
 * that policy will refuse, said before a person sees a page with a hole in it:
 *
 * - content from another host (a library from a CDN, a picture on the web);
 * - a path from the address's root or out of the folder, which is not the folder's;
 * - a script that asks another host, the address's root, or opens a socket;
 * - a page with no words of its own in the file, where an edit by hand has nothing to reach;
 * - a file the page names that is not in its folder, and a `data-computed` naming a script that is not (the route
 *   looks for both, as the agent).
 */

import { entryOf } from "@nouride/shared";
import { attr, elements, isTextElement, tokens, tree } from "./artifact-html.ts";

export interface ArtifactCheck {
  /** Text elements an edit can reach. */
  textElements: number;
  findings: string[];
  /** Each script `data-computed` names, and where in the agent's folder it may be: beside the page, or from the folder's top. */
  computed: { named: string; paths: string[] }[];
  /** Each file the page loads from its own folder: as the page names it, and its path in the agent's folder. */
  loads: { named: string; path: string }[];
}

const ELSEWHERE = /^(?:[a-z][a-z0-9+.-]*:)?\/\//i;
/** A script's own request, by where it goes: another host, the address's root, or a socket. */
const ASKS_ELSEWHERE = /\b(?:fetch|importScripts)\s*\(\s*["'`](?:[a-z][a-z0-9+.-]*:)?\/\/|\bnew\s+(?:WebSocket|EventSource)\b/i;
const ASKS_ROOT = /\bfetch\s*\(\s*["'`]\/(?!\/)/;
/** What a tag loads into the page, by its attribute: an anchor's `href` is a way out, not content. */
const LOADS: Record<string, string> = { script: "src", img: "src", iframe: "src", source: "src", video: "src", audio: "src", embed: "src", object: "data", link: "href" };

/** `path` in the folder `folder`, as the page names it: relative to the page's own folder; null where it leaves it. */
function inFolder(folder: string, path: string): string | null {
  const base = folder ? folder.split("/") : [];
  const parts = [...base];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part !== "..") parts.push(part);
    else if (parts.length <= base.length) return null;
    else parts.pop();
  }
  return parts.join("/");
}

/** What a page names, without its query and fragment, decoded; null where it cannot be. */
function named(value: string): string | null {
  try {
    return decodeURIComponent(value.replace(/[?#].*$/, ""));
  } catch {
    return null;
  }
}

export function checkArtifact(html: string, folder: string): ArtifactCheck {
  const findings: string[] = [];
  const loads: ArtifactCheck["loads"] = [];
  const list = tokens(html);
  const scripts: string[] = [];
  for (const [i, token] of list.entries()) {
    if (token.kind !== "open") continue;
    const next = list[i + 1];
    if (token.name === "script" && next?.kind === "raw") scripts.push(html.slice(next.start, next.end));
    const attribute = entryOf(LOADS, token.name);
    const value = attribute ? attr(token, attribute)?.trim() : null;
    if (token.name === "link" && !/stylesheet|icon|preload|modulepreload/i.test(attr(token, "rel") ?? "")) continue;
    if (!value || /^(?:data:|blob:|#)/i.test(value)) continue;
    const path = ELSEWHERE.test(value) || /^[a-z][a-z0-9+.-]*:/i.test(value) ? null : named(value);
    const inside = path !== null && !path.startsWith("/") ? inFolder(folder, path) : null;
    if (ELSEWHERE.test(value)) findings.push(`<${token.name}> loads ${value.slice(0, 80)}: nothing from another host is loaded on an artifact's page. Keep the file in the artifact's folder (a library in lib/) and name it by its path there.`);
    else if (inside === null) findings.push(`<${token.name}> loads ${value.slice(0, 80)}: a page loads only the files of its own folder. Name it by its path there.`);
    else if (inside !== "") loads.push({ named: value.slice(0, 80), path: inside });
  }
  const code = scripts.join("\n");
  if (ASKS_ELSEWHERE.test(code)) findings.push("A script asks another host or opens a socket: nothing but the page's own folder answers, so what it asks for never comes. Keep the data in the folder (data/orders.json) and fetch it from there.");
  if (ASKS_ROOT.test(code)) findings.push("A script fetches from the address's root (a path that starts with /): a page reads only the files of its own folder. Name the file by its path there, as in fetch('data/orders.json').");
  const all = elements(tree(html));
  const textElements = all.filter((el) => isTextElement(html, el)).length;
  if (textElements === 0) findings.push("The page has no words of its own to edit: its content is all drawn by its scripts, or there is none.");
  const figures = [...new Set(all.map((el) => attr(el.tag, "data-computed")).filter((path): path is string => Boolean(path)))];
  const computed = figures.map((path) => ({ named: path, paths: [...new Set([inFolder(folder, path), inFolder("", path)])].filter((one): one is string => Boolean(one)) }));
  return { textElements, findings, computed, loads };
}
