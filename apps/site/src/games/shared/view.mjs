// @ts-check
/**
 * A game's canvas, fitted to its box: how much of the game's world it shows, and how sharply. The smallest stage shows
 * a whole view of `wide` by `tall`; one of another shape shows more of the world, and never less.
 */

/** Sharper than this costs a phone more than it shows. */
const SHARPEST = 2;

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ wide: number, tall: number }} least  In the game's units.
 * @param {(k: number) => void} fitted  The canvas has another size: what was drawn ahead for it is drawn again.
 */
export function createView(canvas, { wide, tall }, fitted) {
  const pen = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { alpha: false }));
  let sharp = Math.min(SHARPEST, window.devicePixelRatio || 1);
  /** What is shown, in units; the canvas's own pixels to a unit; and the page's. */
  const view = { w: 0, h: 0, k: 1, scale: 1 };

  const fit = () => {
    const { clientWidth, clientHeight } = canvas;
    const scale = Math.min(clientWidth / wide, clientHeight / tall);
    canvas.width = Math.round(clientWidth * sharp);
    canvas.height = Math.round(clientHeight * sharp);
    Object.assign(view, { w: clientWidth / scale, h: clientHeight / scale, k: scale * sharp, scale });
    fitted(view.k);
  };

  return {
    pen,
    view,
    fit,
    /** Draws less sharply: this device is not keeping up. Says whether there was anything left to give. */
    blur() {
      if (sharp <= 1) return false;
      sharp = Math.max(1, sharp - 0.5);
      fit();
      return true;
    },
  };
}
