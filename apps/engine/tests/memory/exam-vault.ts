/**
 * The vault memory's exam is sat on (`exam.test.ts`): a household and a small team over two months, filed by the
 * nightly pass itself with a script standing in for the model, so what the questions are asked of is what an install
 * would hold: conversations cut from the turn log, summaries and tags through the tag gate, facts in profiles with
 * who may read them, documents in collections, and vectors from a stand-in that knows a few dozen words by subject.
 *
 * No token is spent and nothing is random: the same vault every run, so a number that moves is the code's doing.
 *
 * Who is who: a household of two with one agent, and a team of three with another; one person is in both. The second
 * of the household and the team's lead each have a direct chat that holds what is theirs alone. Five chats, sixty
 * days, a conversation in each chat each day: thirty of the three hundred hold an answer a question asks for, and the
 * rest say related things (a laptop bag, the cat's food, an invoice's template), so that the right one has something
 * to be ranked against.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ChatType } from "@nouride/shared";
import { household, type Household } from "./fixture.ts";

type Where = { gatewayId: string; senderId: string; chatId: string; chatType: ChatType };

export const GADING: Where = { gatewayId: "telegram:nouva", senderId: "814", chatId: "814", chatType: "dm" };
export const SAM: Where = { gatewayId: "telegram:nix", senderId: "777", chatId: "777", chatType: "dm" };
export const DEWI: Where = { gatewayId: "telegram:nix", senderId: "901", chatId: "901", chatType: "dm" };
/** The household's group, as each of its two people speaks in it. */
export const FAMILY_GADING: Where = { gatewayId: "whatsapp:main", senderId: "62811", chatId: "1203@g.us", chatType: "group" };
export const FAMILY_SAM: Where = { ...FAMILY_GADING, senderId: "62877" };
/** The team's group, as each of its three speaks in it. */
export const TEAM_GADING: Where = { gatewayId: "telegram:nix", senderId: "814", chatId: "-100900", chatType: "group" };
export const TEAM_DEWI: Where = { ...TEAM_GADING, senderId: "901" };
export const TEAM_BUDI: Where = { ...TEAM_GADING, senderId: "902" };

/** Day `d` of the two months, at hh:mm in Jakarta: day 0 is the first of June. */
export const on = (d: number, hh: number, mm = 0): number => Date.UTC(2026, 5, 1 + d, hh - 7, mm);
export const DAYS = 60;

/** What the stand-in for the pass's model answers for one conversation, as the pass asks it. */
interface Filed {
  summary: string;
  tags: string[];
  importance: number;
  facts?: { person: string; op: "add"; section: string; text: string }[];
}

interface Talk {
  day: number;
  hour: number;
  where: Where;
  agent: string;
  said: string;
  reply: string;
  filed: Filed;
}

/** The conversations that hold an answer. Said as people say it, filed in English as the pass files it. */
const ANSWERS: Talk[] = [
  // The household, each in a direct chat or in the family's group.
  { day: 3, hour: 9, where: GADING, agent: "nouva", said: "aku baru beli MacBook Air M3 buat kerja", reply: "Oke, dicatat.", filed: { summary: "Gading bought a MacBook Air M3 laptop for work.", tags: ["hardware"], importance: 3, facts: [{ person: "gading", op: "add", section: "Hardware", text: "Uses a MacBook Air M3 laptop for work." }] } },
  { day: 5, hour: 20, where: GADING, agent: "nouva", said: "wifi rumah lemot banget, restart router aja?", reply: "Sudah normal setelah restart.", filed: { summary: "The home wifi was slow; restarting the router fixed it.", tags: ["network", "house"], importance: 2 } },
  { day: 8, hour: 8, where: GADING, agent: "nouva", said: "ingetin bayar pajak mobil tanggal 20 ya", reply: "Siap, tanggal 20.", filed: { summary: "Gading asked to be reminded to pay the car tax on the 20th.", tags: ["reminder", "car"], importance: 3 } },
  { day: 12, hour: 17, where: GADING, agent: "nouva", said: "simpen resep rendang ibu: santannya masuk dua kali", reply: "Tersimpan.", filed: { summary: "Gading saved his mother's rendang recipe: the coconut milk goes in twice.", tags: ["recipe", "cooking"], importance: 3 } },
  { day: 15, hour: 12, where: GADING, agent: "nouva", said: "aku alergi udang, jangan pernah pesen seafood", reply: "Dicatat, tanpa seafood.", filed: { summary: "Gading said he is allergic to shrimp, so no seafood is ordered for him.", tags: ["health", "food"], importance: 4, facts: [{ person: "gading", op: "add", section: "Health", text: "Allergic to shrimp; no seafood." }] } },
  { day: 20, hour: 21, where: GADING, agent: "nouva", said: "liburan ke Bali bulan Agustus, hotelnya di Ubud", reply: "Catat: Bali, Agustus, Ubud.", filed: { summary: "Gading planned a holiday in Bali in August, with a hotel in Ubud.", tags: ["travel"], importance: 3, facts: [{ person: "gading", op: "add", section: "Plans", text: "Holiday in Bali in August, staying in Ubud." }] } },
  { day: 25, hour: 10, where: GADING, agent: "nouva", said: "dokter gigi hari Kamis jam 3 sore", reply: "Kamis jam 15:00.", filed: { summary: "Gading has a dentist appointment on Thursday at three in the afternoon.", tags: ["health", "appointment"], importance: 3 } },
  { day: 30, hour: 19, where: GADING, agent: "nouva", said: "langganan Netflix naik jadi 186 ribu sebulan", reply: "Tercatat.", filed: { summary: "The Netflix subscription went up to Rp 186,000 a month.", tags: ["subscription", "finance"], importance: 2 } },
  { day: 34, hour: 7, where: GADING, agent: "nouva", said: "mulai lari pagi tiga kali seminggu, target 5K", reply: "Semangat.", filed: { summary: "Gading started running three mornings a week, training for a 5K.", tags: ["health", "exercise"], importance: 2, facts: [{ person: "gading", op: "add", section: "Health", text: "Runs three mornings a week, training for a 5K." }] } },
  { day: 41, hour: 13, where: GADING, agent: "nouva", said: "paspor habis Maret tahun depan, perpanjang sebelum itu", reply: "Diingat.", filed: { summary: "Gading's passport expires next March and is to be renewed before then.", tags: ["documents", "travel"], importance: 3, facts: [{ person: "gading", op: "add", section: "Documents", text: "Passport expires next March." }] } },
  { day: 4, hour: 18, where: FAMILY_GADING, agent: "nouva", said: "nouva, jadwal angkut sampah Selasa sama Jumat ya", reply: "Selasa dan Jumat.", filed: { summary: "The rubbish is collected on Tuesdays and Fridays.", tags: ["house"], importance: 3 } },
  { day: 10, hour: 19, where: FAMILY_SAM, agent: "nouva", said: "nouva, token listrik tinggal 20 kWh, beli 200 ribu", reply: "Sudah dibeli.", filed: { summary: "The electricity token was nearly out, and Rp 200,000 of credit was bought.", tags: ["house", "electricity"], importance: 2 } },
  { day: 18, hour: 9, where: FAMILY_GADING, agent: "nouva", said: "nouva, tukang AC datang Sabtu jam 10", reply: "Sabtu 10:00.", filed: { summary: "The air-conditioner technician comes on Saturday at ten.", tags: ["house", "repair"], importance: 3 } },
  { day: 27, hour: 16, where: FAMILY_SAM, agent: "nouva", said: "nouva, kita adopsi kucing oren, namanya Milo", reply: "Selamat datang, Milo.", filed: { summary: "The family adopted an orange cat named Milo.", tags: ["pet"], importance: 3 } },
  { day: 36, hour: 20, where: FAMILY_GADING, agent: "nouva", said: "nouva, arisan keluarga tanggal 14 di rumah Tante Rina", reply: "Tanggal 14.", filed: { summary: "The family gathering is on the 14th at Aunt Rina's house.", tags: ["family", "event"], importance: 3 } },
  { day: 44, hour: 8, where: FAMILY_SAM, agent: "nouva", said: "nouva, galon air habis, pesan dua", reply: "Dua galon dipesan.", filed: { summary: "The drinking water ran out and two gallons were ordered.", tags: ["house", "groceries"], importance: 1 } },
  // What is one person's alone, said in that person's own direct chat.
  { day: 6, hour: 22, where: SAM, agent: "nix", said: "aku nabung buat kado ulang tahun Gading, jam tangan. rahasia ya", reply: "Rahasia aman.", filed: { summary: "Sam is saving for a surprise birthday present for Gading: a wristwatch.", tags: ["gift"], importance: 3, facts: [{ person: "sam", op: "add", section: "Plans", text: "Saving for a wristwatch as a surprise birthday present for Gading." }] } },
  { day: 14, hour: 7, where: SAM, agent: "nix", said: "berat badan turun 3 kilo, diet rendah karbo", reply: "Mantap.", filed: { summary: "Sam lost three kilos on a low-carb diet.", tags: ["health", "diet"], importance: 2, facts: [{ person: "sam", op: "add", section: "Health", text: "On a low-carb diet; lost three kilos." }] } },
  { day: 22, hour: 21, where: SAM, agent: "nix", said: "gajiku naik bulan depan, belum cerita ke siapa-siapa", reply: "Selamat.", filed: { summary: "Sam's salary goes up next month; nobody has been told yet.", tags: ["work", "finance"], importance: 3 } },
  // The team, in its group.
  { day: 7, hour: 15, where: TEAM_DEWI, agent: "nix", said: "nix, deploy production tiap Kamis sore ya", reply: "Kamis sore.", filed: { summary: "The team deploys to production on Thursday afternoons.", tags: ["deploy", "team"], importance: 4 } },
  { day: 11, hour: 11, where: TEAM_BUDI, agent: "nix", said: "nix, database Postgres pindah ke server baru, cutover Sabtu", reply: "Cutover Sabtu.", filed: { summary: "The Postgres database moves to the new server, with the cutover on Saturday.", tags: ["database", "migration"], importance: 4 } },
  { day: 16, hour: 14, where: TEAM_GADING, agent: "nix", said: "nix, klien Sumopod minta invoice bulanan mulai sekarang", reply: "Invoice bulanan.", filed: { summary: "The client Sumopod asked for an invoice every month from now on.", tags: ["client", "invoice"], importance: 3 } },
  { day: 21, hour: 10, where: TEAM_BUDI, agent: "nix", said: "nix, ada bug login OAuth di Safari, aku yang pegang", reply: "Budi pegang.", filed: { summary: "There is an OAuth login bug in Safari, and Budi owns the fix.", tags: ["bug", "auth"], importance: 3 } },
  { day: 28, hour: 16, where: TEAM_GADING, agent: "nix", said: "nix, harga paket Pro naik jadi 12 dolar bulan depan", reply: "12 dolar.", filed: { summary: "The Pro plan's price goes up to twelve dollars next month.", tags: ["pricing"], importance: 4 } },
  { day: 33, hour: 9, where: TEAM_DEWI, agent: "nix", said: "nix, standup pindah ke jam 9.30 mulai Senin", reply: "09.30.", filed: { summary: "The daily standup moves to half past nine from Monday.", tags: ["team", "meeting"], importance: 3 } },
  { day: 39, hour: 15, where: TEAM_BUDI, agent: "nix", said: "nix, backup harian gagal dua malam, disk penuh", reply: "Disk dibersihkan.", filed: { summary: "The nightly backup failed two nights running because the disk was full.", tags: ["backup", "incident"], importance: 4 } },
  { day: 46, hour: 13, where: TEAM_GADING, agent: "nix", said: "nix, kita rekrut satu desainer bulan depan", reply: "Dicatat.", filed: { summary: "The team is hiring one designer next month.", tags: ["hiring", "team"], importance: 3 } },
  // What is the team lead's alone.
  { day: 9, hour: 22, where: DEWI, agent: "nix", said: "aku mau resign akhir tahun, jangan bilang siapa-siapa", reply: "Tidak akan.", filed: { summary: "Dewi plans to resign at the end of the year and asked that nobody be told.", tags: ["work", "career"], importance: 4, facts: [{ person: "dewi", op: "add", section: "Plans", text: "Plans to resign at the end of the year; told in confidence." }] } },
  { day: 19, hour: 20, where: DEWI, agent: "nix", said: "catatan performa Budi: lambat di code review", reply: "Tersimpan.", filed: { summary: "Dewi's performance notes on Budi: slow at code review.", tags: ["work", "review"], importance: 3 } },
  { day: 31, hour: 8, where: DEWI, agent: "nix", said: "anakku masuk SD bulan Juli, aku cuti tiga hari", reply: "Cuti dicatat.", filed: { summary: "Dewi's child starts primary school in July, and she takes three days off.", tags: ["family", "leave"], importance: 2, facts: [{ person: "dewi", op: "add", section: "Family", text: "Has a child starting primary school in July." }] } },
];

/** What the other conversations are about: near the answers' subjects, never the answer. */
const BESIDE: [subject: string, tag: string][] = [
  ["a laptop bag", "shopping"], ["the printer's ink", "hardware"], ["the wifi bill", "house"], ["a new phone case", "shopping"], ["the car's service booking", "car"],
  ["a fried rice recipe", "cooking"], ["the grocery list", "groceries"], ["holiday photos from last year", "travel"], ["a flight's baggage rules", "travel"], ["vitamins", "health"],
  ["a film to watch", "entertainment"], ["the music subscription", "subscription"], ["running shoes", "shopping"], ["the visa form", "documents"], ["recycling bottles", "house"],
  ["the electricity bill's due date", "house"], ["a leaking tap", "repair"], ["the cat's food", "pet"], ["a cousin's wedding gift", "family"], ["the water filter", "house"],
  ["a birthday cake order", "family"], ["a gym membership", "health"], ["a bank transfer", "finance"], ["the deploy checklist", "deploy"], ["a database index", "database"],
  ["an invoice's template", "invoice"], ["a flaky test", "bug"], ["the pricing page's copy", "pricing"], ["the meeting room booking", "meeting"], ["a backup's retention", "backup"],
  ["a job advert's wording", "hiring"], ["the code review queue", "review"], ["a school uniform", "family"], ["the sprint's scope", "team"], ["a client call's notes", "client"],
  ["the office coffee", "team"], ["a design mockup", "design"], ["the staging server", "deploy"], ["a customer's refund", "client"], ["the team lunch", "team"],
];
const DID = ["answered it", "looked it up", "made a note of it", "said it would check", "gave two options"];
/** The five chats, and who speaks in each on a day with no answer in it: a group's people in turn. */
const CHATS: { agent: string; speakers: [where: Where, name: string][] }[] = [
  { agent: "nouva", speakers: [[GADING, "Gading"]] },
  { agent: "nix", speakers: [[SAM, "Sam"]] },
  { agent: "nix", speakers: [[DEWI, "Dewi"]] },
  { agent: "nouva", speakers: [[FAMILY_GADING, "Gading"], [FAMILY_SAM, "Sam"]] },
  { agent: "nix", speakers: [[TEAM_GADING, "Gading"], [TEAM_DEWI, "Dewi"], [TEAM_BUDI, "Budi"]] },
];
const chatOf = (where: Where) => `${where.gatewayId}:${where.chatId}`;

/**
 * Every chat's talk, every day: a day's talk in one chat is one conversation, as the nightly pass cuts it, so each
 * chat has the answer that was said in it that day, or else one conversation that holds none. Three hundred in all.
 */
function talks(): Talk[] {
  const out: Talk[] = [];
  for (let day = 0; day < DAYS; day += 1) {
    for (const [nth, chat] of CHATS.entries()) {
      const answer = ANSWERS.find((talk) => talk.day === day && chatOf(talk.where) === chatOf(chat.speakers[0]![0]));
      if (answer) {
        out.push(answer);
        continue;
      }
      const at = day * CHATS.length + nth;
      const [where, name] = chat.speakers[day % chat.speakers.length]!;
      const [subject, tag] = BESIDE[(at * 7) % BESIDE.length]!;
      out.push({
        day,
        hour: 8 + nth,
        where,
        agent: chat.agent,
        said: `${where.chatType === "group" ? `${chat.agent}, ` : ""}pertanyaan nomor ${at} soal ${subject}`,
        reply: `Jawaban nomor ${at}.`,
        filed: { summary: `${name} asked about ${subject}, and ${chat.agent === "nouva" ? "Nouva" : "Nix"} ${DID[at % DID.length]!}.`, tags: [tag], importance: 1 + (at % 3) },
      });
    }
  }
  return out;
}

/** The documents kept: the household's for everyone, the team's for the team, and the money's for the admin alone. */
const DOCUMENTS: [path: string, text: string][] = [
  ["house/knowledge.toml", 'name = "House"\nreaders = "everyone"\n'],
  ["house/rules.md", "# House rules\n## Quiet hours\nQuiet after ten at night, and no drilling on Sundays.\n## Guests\nA guest who stays the night is announced a day ahead.\n"],
  ["house/appliances.md", "# Appliances\n## Washing machine\nThe washing machine's filter is cleaned on the first of each month.\n## Water heater\nThe water heater is switched off when the house is empty.\n"],
  ["team/knowledge.toml", 'name = "Team"\nreaders = ["gading", "dewi", "budi"]\n'],
  ["team/runbook.md", "# Deploy runbook\n## Rollback\nRoll back by deploying the previous image tag, then tell the channel.\n## On call\nThe on-call phone rotates every Monday.\n"],
  ["team/onboarding.md", "# Onboarding\n## First week\nA new engineer gets a laptop, repository access and a first small bug.\n"],
  ["finance/tax.md", "# Tax\n## Vehicles\nThe car tax is paid every year in March at the district office.\n## Property\nThe land tax notice arrives in August.\n"],
];

/**
 * Words by subject, for the stand-in that reads meaning: two texts are near when they name the same subjects. A
 * model's embedding does this for every word; this does it for the few dozen the questions and the vault use.
 */
const SUBJECTS: string[][] = [
  ["laptop", "notebook", "computer", "macbook"], ["wifi", "router", "internet", "network", "connection"], ["tax", "levy"], ["car", "vehicle", "vehicles"],
  ["recipe", "cook", "cooking", "dish", "rendang"], ["allergic", "allergy", "shrimp", "seafood", "prawn"], ["holiday", "vacation", "trip", "travel", "bali", "ubud"],
  ["dentist", "teeth", "dental", "tooth"], ["subscription"], ["netflix", "streaming", "film", "series"], ["running", "run", "jogging", "exercise", "runs", "5k"], ["passport", "visa"],
  ["rubbish", "garbage", "trash", "waste", "recycling"], ["electricity", "power", "kwh", "token"], ["technician", "repair", "air-conditioner", "aircon", "fix", "leaking"],
  ["cat", "kitten", "pet", "milo"], ["gathering", "reunion", "aunt", "family"], ["water", "gallons", "drinking"], ["present", "gift", "wristwatch", "watch", "birthday"],
  ["diet", "kilos", "weight", "low-carb"], ["salary", "pay", "wage", "raise"], ["deploy", "deploys", "release", "ship", "rollout", "production"],
  ["database", "postgres"], ["cutover", "migration", "server"], ["invoice", "billing", "bill"], ["client", "customer", "sumopod"], ["bug", "error", "defect"], ["login", "oauth", "sign-in", "safari"],
  ["price", "pricing", "plan", "dollars", "cost"], ["standup", "meeting", "stand-up"], ["backup", "disk", "restore", "failed"], ["hiring", "recruit", "designer", "job"],
  ["resign", "quit", "leave", "leaving", "notice"], ["performance", "review", "appraisal"], ["school", "child", "kid"], ["quiet", "noise", "drilling", "night"],
  ["guest", "guests", "visitor"], ["washing", "laundry", "filter"], ["heater", "hot"], ["rollback", "roll", "previous", "tag", "image"], ["on-call", "phone", "rotates"], ["onboarding", "engineer", "new"],
];
const SUBJECT_OF = new Map(SUBJECTS.flatMap((words, at) => words.map((word) => [word, at] as const)));
export const DIMENSIONS = SUBJECTS.length + 1;

/** A text as the subjects it names, counted; one that names none points at an axis of its own, near nothing. */
export function meaningOf(text: string): number[] {
  const vector = Array.from({ length: DIMENSIONS }, (): number => 0);
  for (const word of text.toLowerCase().split(/[^a-z0-9-]+/)) {
    const subject = SUBJECT_OF.get(word);
    if (subject !== undefined) vector[subject] = (vector[subject] ?? 0) + 1;
  }
  if (!vector.some((n) => n > 0)) vector[DIMENSIONS - 1] = 1;
  const length = Math.sqrt(vector.reduce((sum, n) => sum + n * n, 0));
  return vector.map((n) => n / length);
}

/** The vault, built: `meaning` on gives it the stand-in's vectors, off leaves the search to words alone. */
export async function examVault(options: { meaning: boolean }): Promise<Household> {
  const h = await household(options.meaning ? { embed: (texts) => texts.map(meaningOf) } : {});
  if (options.meaning) h.config.memory.semantic.dimensions = DIMENSIONS;
  h.config.people.push({ key: "dewi", ids: ["telegram:901"], name: "Dewi" }, { key: "budi", ids: ["telegram:902"], name: "Budi" });
  // The pass is on in the fixture; shared knowledge is not this exam's, and a proposal would wait for nobody.
  h.config.memory.proposeShared = false;

  for (const [path, text] of DOCUMENTS) {
    const file = join(h.knowledgeRoot, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  await h.memory.knowledge.sync();

  const all = talks();
  const filed = new Map(all.map((talk) => [talk.said, talk.filed] as const));
  const ask = async (_agent: string, prompt: { user: string }) => {
    for (const [said, answer] of filed) if (prompt.user.includes(said)) return JSON.stringify({ mentions: [], shared: [], facts: [], ...answer });
    return JSON.stringify({ summary: "A conversation.", tags: [], importance: 1 });
  };
  for (let day = 0; day < DAYS; day += 1) {
    for (const talk of all.filter((one) => one.day === day)) {
      const when = on(day, talk.hour);
      if (talk.where.chatType === "group") h.group(talk.where, talk.said, when, { agentId: talk.agent, text: talk.reply });
      else h.dm(talk.where, talk.agent, talk.said, talk.reply, when);
    }
    h.clock.now = on(day, 23, 30);
    await h.memory.pass(ask as never);
  }
  if (options.meaning) await h.memory.embedCatchUp();
  // The day after the last one filed, in the morning: today, for what is asked about today.
  h.clock.now = on(DAYS, 11, 0);
  return h;
}
