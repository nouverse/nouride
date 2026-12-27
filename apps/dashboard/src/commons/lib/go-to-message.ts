/**
 * The way to a message of the conversation on screen, from a line that answers it and from its pin: in the middle of the
 * view, and lit for a moment (`LIT` in `MessageRow.tsx`), since a jump alone does not say which one it was.
 *
 * At once, not a slow scroll: the view follows an answer while it is written, and took a slow one back to the end.
 */

/** False where it is not on the page: older than what is drawn, or gone. */
export function goToMessage(id: string): boolean {
  const message = [...document.querySelectorAll<HTMLElement>("[data-message]")].find((one) => one.dataset.message === id);
  if (!message) return false;
  message.scrollIntoView({ block: "center" });
  // Taken off and drawn without it, so that going there again lights it again.
  delete message.dataset.lit;
  void message.offsetWidth;
  message.dataset.lit = "";
  return true;
}
