/**
 * The program (`program/main.ts`) as one file, made by the bundler as it reads `script.ts`: what this returns stands
 * there in place of the call, in the binary as in a run from source, so what is served is always what is in this tree.
 * The patterns secrets are known by come into it the same way, out of `@nouride/secrets` itself.
 */
export function programText(): string {
  const built = Bun.spawnSync([process.execPath, "build", "src/program/main.ts", "--target=node", "--format=esm"], { cwd: new URL("..", import.meta.url).pathname });
  if (built.exitCode !== 0) throw new Error(`the session hook's program did not build: ${built.stderr.toString()}`);
  return built.stdout.toString();
}
