/**
 * How a person is told to have an agent go on with work that stopped: by saying so where the two are alone, and in a
 * room by tagging it, since a message there that tags nobody is another agent's to answer, or nobody's.
 */
export const goOnWords = (room: boolean, agent = "me"): string => (room ? `tag ${agent} with "continue"` : 'say "continue"');

/** The same, as a sentence begins. */
export function goOnSentence(room: boolean): string {
  const words = goOnWords(room);
  return words.charAt(0).toUpperCase() + words.slice(1);
}
