/**
 * A fact's text as a person reads it. A day that comes back every year stands in the file as `(on --03-12)`, a date with
 * no year, which nobody reads as a birthday: here it is "(every year on March 12)", in the browser's own way of dates.
 */

const YEARLY = /\(on --(\d{2})-(\d{2})\)/g;

export const factWords = (text: string): string =>
  text.replace(YEARLY, (_, month: string, day: string) => {
    // A leap year, so that 29 February is itself.
    const date = new Date(2024, Number(month) - 1, Number(day), 12);
    return `(every year on ${date.toLocaleDateString(undefined, { month: "long", day: "numeric" })})`;
  });
