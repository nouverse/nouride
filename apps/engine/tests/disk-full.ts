import { spyOn } from "bun:test";
import * as runtime from "@nouride/runtime";

/** A disk with no room left for the one file whose path holds `name`: every other write lands. Restore it after. */
export function diskFullAt(name: string) {
  const write = runtime.writeTextFileAtomic;
  return spyOn(runtime, "writeTextFileAtomic").mockImplementation((path, content, options) =>
    path.includes(name) ? Promise.reject(new Error("ENOSPC: no space left on device, write")) : write(path, content, options),
  );
}
