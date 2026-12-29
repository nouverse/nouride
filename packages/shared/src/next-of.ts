/**
 * Where the next of something stands in a text: a function that says where the first one at `from`, or after it,
 * begins, or the text's length where there is none.
 *
 * Asked for ever further on, it reads the text once, however often it is asked. That is what a reader of marks needs: one
 * that looks for the closing mark anew from every opening one reads all that is left each time, and a text from outside
 * made of nothing but opening marks held the daemon up for seconds. `what` looks a few characters ahead at the most.
 */
export function nextOf(text: string, what: RegExp): (from: number) => number {
  const find = new RegExp(what.source, `${what.flags.replace("g", "")}g`);
  let asked = 0;
  let found = -1;
  return (from) => {
    if (from < asked || from > found) {
      find.lastIndex = from;
      found = find.exec(text)?.index ?? text.length;
      asked = from;
    }
    return found;
  };
}
