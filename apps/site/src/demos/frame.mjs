// @ts-check
/**
 * What every demo's script begins with: its words, its parts, the copy buttons, and the cat in the corner, which is
 * glad when a reader plays one to its end.
 */

/** How long a copy button says that it copied, in milliseconds. */
const SAID = 1800;

/**
 * Text onto the clipboard. A page not served over https has no clipboard to write to: there the text is selected and
 * copied the way a person does it.
 *
 * @param {Element} code  The element that holds it.
 */
async function toClipboard(code) {
  try {
    await navigator.clipboard.writeText(code.textContent ?? '');
    return true;
  } catch {
    getSelection()?.selectAllChildren(code);
    // The old way, which asks for no https.
    return /** @type {{ execCommand: (name: string) => boolean }} */ (/** @type {unknown} */ (document)).execCommand('copy');
  }
}

/** @template Words @param {HTMLElement} root @param {{ copied?: () => void }} [on] */
export function openDemo(root, on = {}) {
  /** @type {Words & { copy: string, copied: string, selected: string, you: string }} */
  const words = JSON.parse(root.dataset.words ?? '{}');
  let glad = false;
  /** @type {Map<string, string>} */
  const shown = new Map();
  /** @template {HTMLElement} [T=HTMLElement] @param {string} name @returns {T} */
  const part = (name) => /** @type {T} */ (root.querySelector(`[data-${name}]`));

  root.addEventListener('click', async (event) => {
    const button = event.target instanceof Element ? event.target.closest('[data-copy]') : null;
    const code = button?.parentElement?.querySelector('[data-code]');
    if (!button || !code) return;
    button.textContent = (await toClipboard(code)) ? words.copied : words.selected;
    setTimeout(() => (button.textContent = words.copy), SAID);
    on.copied?.();
  });

  return {
    words,
    part,
    /**
     * Draws a part again, if it is another picture than the one there. A field says that it changed once more when the
     * focus leaves it, which is as a button under it is pressed: drawn anew just then, the button pressed is gone
     * before the press ends, and nothing happens.
     *
     * @param {string} name @param {string} markup
     */
    show: (name, markup) => {
      if (shown.get(name) === markup) return;
      shown.set(name, markup);
      part(name).innerHTML = markup;
    },
    /** Says something to a screen reader, where what changed is not where the focus is. @param {string} text */
    say: (text) => {
      part('live').textContent = text;
    },
    /** The first time a reader gets to the end of it, the cat hops. */
    done: () => {
      if (glad) return;
      glad = true;
      document.dispatchEvent(new CustomEvent('nouride:cheer'));
    },
  };
}
