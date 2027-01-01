/**
 * The way to a message of the conversation on screen, from a line that answers it and from its pin: in the middle of the
 * view, and lit for a moment (`LIT` in `MessageRow.tsx`), since a jump alone does not say which one it was.
 *
 * At once, not a slow scroll: the view follows an answer while it is written, and took a slow one back to the end. One
 * older than what the page opened on is gone to once that part is read (`use-older-turns.ts`).
 */

/** Reads what is older than what is drawn, done once it is on the page. Null where all there is stands there already. */
type ReadOlder = () => Promise<void> | null;

let readOlder: ReadOlder | null = null;

/** The conversation on screen says how its older part is read. Answers how to take that back. */
export function leadToOlder(read: ReadOlder): () => void {
  readOlder = read;
  return () => {
    if (readOlder === read) readOlder = null;
  };
}

function show(id: string): boolean {
  const message = [...document.querySelectorAll<HTMLElement>("[data-message]")].find((one) => one.dataset.message === id);
  if (!message) return false;
  message.scrollIntoView({ block: "center" });
  // Taken off and drawn without it, so that going there again lights it again.
  delete message.dataset.lit;
  void message.offsetWidth;
  message.dataset.lit = "";
  return true;
}

/** False where it is not there: gone, or from before what the daemon keeps. */
export async function goToMessage(id: string): Promise<boolean> {
  if (show(id)) return true;
  const reading = readOlder?.();
  if (!reading) return false;
  await reading;
  return show(id);
}
