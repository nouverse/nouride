/** A file as base64, for a request whose body is JSON. The bytes read for it are cleared: a file may be somebody's keys. */
export async function base64Of(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  bytes.fill(0);
  return btoa(text);
}
