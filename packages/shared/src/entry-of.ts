/**
 * What a table says of a name that comes from outside: a command's word, a tool's, a tag's.
 *
 * Read as `table[name]`, every table also has what each object has by itself, so `constructor` was a program that sends
 * to another machine, and one that installs. A class written to a file by a command begins a line with that word.
 */
export function entryOf<T>(table: Readonly<Record<string, T>>, name: string): T | undefined {
  return Object.hasOwn(table, name) ? table[name] : undefined;
}
