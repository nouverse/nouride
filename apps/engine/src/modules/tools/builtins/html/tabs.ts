/**
 * A tabbed block read whole: every panel, each under its tab's name.
 *
 * A docs page writes one set of instructions per platform and shows one at a time. The panels of the tabs not picked
 * carry `hidden`, which everywhere else marks furniture, so they were dropped: an install page reached a model with
 * its Linux command and neither its macOS nor its Docker one, and nothing in the text said anything was missing. A
 * panel is hidden by which tab is picked, not by being unwanted, so it is kept (`isNoise`), and since the tab's name
 * sits in a list above all the panels, each panel is given its own name as its first line.
 */

import type { ElementNode, Node } from "@/modules/tools/builtins/html/parse.ts";

/** A tab's panel, shown or not. */
export function isTabPanel(node: ElementNode): boolean {
  return node.attrs.role === "tabpanel";
}

/** Put each panel's tab name at its top, where the page says which tab is its (`aria-labelledby`). */
export function nameTabPanels(root: ElementNode): void {
  const names = new Map<string, string>();
  const panels: ElementNode[] = [];
  const walk = (node: Node): void => {
    if (node.type !== "element") return;
    if (node.attrs.role === "tab" && node.attrs.id) names.set(node.attrs.id, textOf(node).trim());
    if (isTabPanel(node)) panels.push(node);
    for (const child of node.children) walk(child);
  };
  walk(root);
  for (const panel of panels) {
    const name = names.get(panel.attrs["aria-labelledby"] ?? "");
    if (!name) continue;
    const strong: ElementNode = { type: "element", name: "strong", attrs: {}, children: [{ type: "text", value: name }] };
    panel.children.unshift({ type: "element", name: "p", attrs: {}, children: [strong] });
  }
}

function textOf(node: Node): string {
  return node.type === "text" ? node.value : node.children.map(textOf).join("");
}
