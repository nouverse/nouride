/**
 * A contact card (vCard), read for who it is of and how to reach them. Nothing else on it is read: a card may hold a
 * photo, a birthday and a home address, and its sender meant to hand over a contact.
 */

export interface ContactCard {
  name?: string;
  organisation?: string;
  phones: string[];
  emails: string[];
}

/** One line of a card: what it gives, after the group some phones write before it (`item1.TEL`), its parameters, the value. */
const LINE = /^(?:[\w-]{1,40}\.)?([A-Za-z-]{1,40})((?:;[^:]{0,400})?):(.*)$/;

export function readCard(card: string): ContactCard {
  const found: ContactCard = { phones: [], emails: [] };
  // A long line goes on in the next, after a space or a tab.
  for (const line of card.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    const [, property = "", parameters = "", value = ""] = LINE.exec(line) ?? [];
    // Written in another encoding (an old phone's card): its value would be read as gibberish.
    if (/ENCODING=/i.test(parameters)) continue;
    const text = plain(value);
    if (!text) continue;
    switch (property.toUpperCase()) {
      case "FN":
        found.name ??= text;
        break;
      case "ORG":
        found.organisation ??= value.split(/(?<!\\);/).map(plain).filter(Boolean).join(", ");
        break;
      case "TEL":
        found.phones.push(text.replace(/^tel:/i, ""));
        break;
      case "EMAIL":
        found.emails.push(text.replace(/^mailto:/i, ""));
        break;
    }
  }
  return found;
}

/** A value as it reads: a card writes a comma, a semicolon and a line break with a backslash before them. */
function plain(value: string): string {
  return value.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();
}
