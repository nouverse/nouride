/**
 * A press the instant a button is drawn sends what that render shows (`use-shown-mutation.ts`), for each kind of form:
 * a field of text, a list of picks, a switch.
 *
 * The moment is one a render nobody's click caused opens: data arriving, a timer, an effect. React runs a click's
 * effects before anything else can happen, and every other render's after the browser is told of it; until then
 * TanStack's `useMutation` holds the function of the render before. The setup's Sign in was drawn by data arriving,
 * pressed in that moment, and sent no app. Here the value and the button that sends it change together on a timer, and
 * the button is pressed the moment it is turned on: with plain `useMutation` the press sends the value from before,
 * which is what the first case shows; with the shown form, the value on the screen.
 */

import { beforeAll, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { eventually } from "./wait.ts";
import { useBorrowedGlobals } from "./borrowed-globals.ts";

const GLOBALS = ["window", "document", "navigator", "HTMLElement", "Element", "Node", "MutationObserver"] as const;
let dom: Window;
const borrow = useBorrowedGlobals();
beforeAll(() => {
  dom = new Window({ url: "http://localhost/dashboard/" });
  borrow(dom, GLOBALS);
});

type Hook = "useMutation" | "useShownMutation";

/** One form: `before` until a timer fills it with `after` and turns Save on, as data arriving does. What Save sent. */
async function pressedAsDrawn<T>(hook: Hook, before: T, after: T): Promise<T[]> {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { QueryClient, QueryClientProvider, useMutation } = await import("@tanstack/react-query");
  const { useShownMutation } = await import("@/commons/hooks/use-shown-mutation");
  const sent: T[] = [];
  function Form() {
    const [value, setValue] = React.useState<T>(before);
    const [ready, setReady] = React.useState(false);
    React.useEffect(() => {
      const timer = setTimeout(() => {
        setValue(after);
        setReady(true);
      }, 10);
      return () => clearTimeout(timer);
    }, []);
    const options = { mutationFn: async () => void sent.push(value) };
    const save = hook === "useShownMutation" ? useShownMutation(options) : useMutation(options);
    return React.createElement("button", { type: "button", disabled: !ready, onClick: () => save.mutate() }, "Save");
  }
  const host = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.appendChild(host as never);
  // Pressed as the render that turns Save on is committed, before anything that render scheduled has run.
  const watch = new dom.MutationObserver(() => {
    const button = host.querySelector("button");
    if (button && !button.disabled && sent.length === 0) button.click();
  });
  watch.observe(host as never, { subtree: true, attributes: true, childList: true });
  const root = createRoot(host);
  const client = new QueryClient();
  root.render(React.createElement(QueryClientProvider, { client }, React.createElement(Form)));
  try {
    await eventually(() => sent.length > 0, 2_000, "the press sent");
    return sent;
  } finally {
    watch.disconnect();
    root.unmount();
    host.remove();
  }
}

describe("a press the instant a button is drawn", () => {
  test("with plain useMutation it sends the render before's value: why the shown form exists", async () => {
    expect(await pressedAsDrawn("useMutation", "", "porch light")).toEqual([""]);
  });

  test("a field of text: the words on the screen", async () => {
    expect(await pressedAsDrawn("useShownMutation", "", "porch light")).toEqual(["porch light"]);
  });

  test("a list of picks: the ones ticked on the screen", async () => {
    expect(await pressedAsDrawn<string[]>("useShownMutation", [], ["nox", "nera"])).toEqual([["nox", "nera"]]);
  });

  test("a switch: where it stands on the screen", async () => {
    expect(await pressedAsDrawn("useShownMutation", false, true)).toEqual([true]);
  });
});
