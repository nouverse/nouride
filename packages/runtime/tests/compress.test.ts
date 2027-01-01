/** gzip for text (`compress.ts`): what is packed on another thread is the same gzip, and nothing waits for it meanwhile. */

import { expect, test } from "bun:test";
import { gunzipText, gzipText, gzipTextAside } from "@nouride/runtime";

test("a text packed beside everything else is the text packed here", async () => {
  const text = "Rumah-Tamu, untuk tamu 👋\n".repeat(200);
  const packed = await gzipTextAside(text);
  expect(gunzipText(packed)).toBe(text);
  expect(packed).toEqual(gzipText(text));
  expect(packed.length).toBeLessThan(text.length / 10);
});

test("and everything else goes on while it is packed", async () => {
  let meanwhile = 0;
  const others = setInterval(() => (meanwhile += 1), 1);
  try {
    await gzipTextAside("one line of a very long conversation, and another\n".repeat(400_000));
  } finally {
    clearInterval(others);
  }
  expect(meanwhile).toBeGreaterThan(0);
});
