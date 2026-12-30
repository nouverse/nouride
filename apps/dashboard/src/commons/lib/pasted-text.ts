/**
 * A long paste sent as a file, as chat apps do: a log or a document pasted into the composer filled the box, then the
 * person's bubble, and rode along in every turn's history after. As a `.txt` attachment it is a row in the bubble, and
 * the agent opens it when it needs it.
 */

/** Past either, a paste is a file: about a screen of text in the composer. */
const LONGEST_CHARACTERS = 2_000;
const LONGEST_LINES = 40;

/** The pasted text as `pasted-<n>.txt` when it is long enough to be one; null when it stays in the box. */
export function pastedAsFile(text: string, n: number): File | null {
  const lines = text.split("\n").length;
  if (text.length <= LONGEST_CHARACTERS && lines <= LONGEST_LINES) return null;
  return new File([text], `pasted-${n}.txt`, { type: "text/plain" });
}

/**
 * The files of a paste to attach. Copied cells or words come as text with a picture of them drawn beside it, one
 * `image.png`: the words are what was copied, and the picture alone took their place. A screenshot brings no words, a
 * picture copied from a page no plain text, and a file copied in a file manager comes with its name or path as the text.
 */
export function pastedFiles(data: { getData: (type: string) => string; files: ArrayLike<File> }): File[] {
  const files = Array.from(data.files);
  const [first] = files;
  if (files.length !== 1 || first!.name !== "image.png" || !first!.type.startsWith("image/")) return files;
  const words = data.getData("text/plain").trim();
  return words === "" || /(^|[/\\])image\.png$/.test(words) ? files : [];
}
