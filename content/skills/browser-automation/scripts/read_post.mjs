#!/usr/bin/env node
// A post's words from its site's own public reader: no browser, no login. Part of the browser-automation skill.
//
//   node read_post.mjs LINK
//
// For a link to a post that web_fetch could not open. Asks the endpoint the site serves its embeds from and prints who
// wrote the post, when, what it says, the post it quotes or answers, and where its pictures are. Sites it knows: X
// (x.com, twitter.com), a link to one post. Any other is exit 3, and the browser is next (SKILL.md step 0).
//
// Only what the site shows anyone: a post that is private, deleted or held back has no public reader, and that is said
// as the site said it. Replies under the post are not read.
//
// Exit: 0 read; 1 wrong arguments; 2 the reader did not give the post (what it answered is printed); 3 no public
// reader known for this link; 4 X was not reached at all: this command has no network, which says nothing of the post.

import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

const X_HOSTS = /^(?:www\.|mobile\.|m\.)?(?:x|twitter)\.com$/i;

/** Which post a link names: `{ site: "x", id }`, or null for a link no reader here knows. */
export function postOf(link) {
  let url;
  try { url = new URL(link); } catch { return null; }
  if (X_HOSTS.test(url.hostname)) {
    const id = /\/status(?:es)?\/(\d+)/.exec(url.pathname)?.[1];
    return id ? { site: "x", id } : null;
  }
  return null;
}

/** The token X's embeds send with a post's id. Any value is taken today; this is the one its own embeds compute. */
export function xToken(id) {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
}

function xPost(raw) {
  const user = raw.user ?? {};
  let text = String(raw.text ?? "");
  // The post's own pictures ride in its text as a short link, and are listed apart; another link is shown as written.
  for (const media of raw.entities?.media ?? []) text = text.split(media.url).join("");
  for (const link of raw.entities?.urls ?? []) if (link.url && link.expanded_url) text = text.split(link.url).join(link.expanded_url);
  const media = raw.mediaDetails ?? [];
  return {
    name: user.name ?? "",
    handle: user.screen_name ?? "",
    at: raw.created_at ?? "",
    id: raw.id_str ?? "",
    text: text.replace(/[ \t]+\n/g, "\n").trim(),
    pictures: media.filter((m) => m.type === "photo" && m.media_url_https).map((m) => m.media_url_https),
    other: [...new Set(media.filter((m) => m.type !== "photo").map((m) => (m.type === "animated_gif" ? "a GIF" : "a video")))],
  };
}

/** X's embed answer as a post, with the post it quotes and the one it answers; null when it holds no post. */
export function fromX(raw) {
  if (!raw || raw.__typename !== "Tweet" || typeof raw.text !== "string") return null;
  return {
    ...xPost(raw),
    quotes: raw.quoted_tweet ? xPost(raw.quoted_tweet) : null,
    answers: raw.parent ? xPost(raw.parent) : null,
  };
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", mdash: "—", nbsp: " " };
const plain = (html) => String(html)
  .replace(/<br\s*\/?>/gi, "\n")
  .replace(/<[^>]+>/g, "")
  .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
  .replace(/&([a-z]+);/gi, (whole, name) => ENTITIES[name.toLowerCase()] ?? whole);

/** X's oEmbed answer as a post: its words and its writer, without what it quotes or its pictures. */
export function fromXOembed(raw) {
  const words = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(String(raw?.html ?? ""))?.[1];
  if (words == null) return null;
  return {
    name: raw.author_name ?? "",
    handle: /\/([^/?#]+)\/?$/.exec(String(raw.author_url ?? ""))?.[1] ?? "",
    at: "",
    id: /\/status\/(\d+)/.exec(String(raw.url ?? ""))?.[1] ?? "",
    text: plain(words).trim(),
    pictures: [],
    other: [],
    quotes: null,
    answers: null,
    partial: true,
  };
}

/** What an agent does where the command itself had no network: ask its tool for it, then run this again. */
const NO_NETWORK =
  "Where your command tool lets you ask for network access for one command, run this again asking for it, in this turn, before you tell anyone the post cannot be read (SKILL.md step 0).";

const who = (post) => (post.name && post.handle ? `${post.name} (@${post.handle})` : post.handle ? `@${post.handle}` : post.name || "someone");
const inside = (post) => [
  post.text || "(no words)",
  ...(post.pictures.length ? [`Pictures: ${post.pictures.join(" ")}`] : []),
  ...(post.other.length ? [`Also holds: ${post.other.join(", ")}`] : []),
];
const quoted = (lead, post) => ["", `${lead} ${who(post)}${post.at ? `, ${post.at}` : ""}:`, ...inside(post).flatMap((l) => l.split("\n")).map((l) => `> ${l}`)];

/** A post as the lines a person would read: who, when, its address, its words, then what it quotes and answers. */
export function render(post) {
  return [
    `X post by ${who(post)}${post.at ? `, ${post.at}` : ""}`,
    ...(post.handle && post.id ? [`https://x.com/${post.handle}/status/${post.id}`] : []),
    "",
    ...inside(post),
    ...(post.answers ? quoted("It answers", post.answers) : []),
    ...(post.quotes ? quoted("It quotes", post.quotes) : []),
    "",
    post.partial
      ? "Read from X's public embed, with no login: the words only. What it quotes and its pictures are not here."
      : "Read from X's public embed, with no login. Replies under it are not here.",
  ].join("\n");
}

async function ask(fetchImpl, url) {
  try {
    const res = await fetchImpl(url, { headers: { "user-agent": "Mozilla/5.0", accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
    const body = await res.text();
    let json = null;
    try { json = JSON.parse(body); } catch { /* not JSON: said below */ }
    return { status: res.status, json, said: `HTTP ${res.status}` };
  } catch (e) {
    return { status: 0, json: null, said: String(e?.message ?? e).split("\n")[0] };
  }
}

/** Read one link: `{ code, out }`, with the exit codes this file's first lines name. */
export async function readPost(link, fetchImpl = fetch) {
  const post = postOf(link);
  if (!post) {
    const host = (() => { try { return new URL(link).hostname; } catch { return link; } })();
    // A link on X that names no post (a profile, a search, a list): the reader gives posts only, and says so.
    const why = X_HOSTS.test(host) ? `X's public reader gives one post, and this link names none` : `no public reader is known for ${host}`;
    return { code: 3, out: `${why}: the browser is next (SKILL.md step 0)` };
  }
  const embed = await ask(fetchImpl, `https://cdn.syndication.twimg.com/tweet-result?id=${post.id}&token=${xToken(post.id)}&lang=en`);
  const whole = embed.status === 200 ? fromX(embed.json) : null;
  if (whole) return { code: 0, out: render(whole) };
  // The embed's own tombstone says why (deleted, private, held back): the person is told that, not a guess.
  const why = embed.json?.tombstone?.text?.text;
  const oembed = await ask(fetchImpl, `https://publish.twitter.com/oembed?url=${encodeURIComponent(`https://twitter.com/i/status/${post.id}`)}&omit_script=1&dnt=true`);
  const words = oembed.status === 200 ? fromXOembed(oembed.json) : null;
  if (words) return { code: 0, out: render(words) };
  // Neither address answered at all: the command has no way out (a coding tool's sandbox with no network), and that
  // says nothing of the post. Said as "deleted or private", it had an agent ask a person for a post anyone may read.
  // The words name no sandbox and no permission: Codex takes a failed command whose output says "sandbox" for one its
  // own sandbox refused, and reports no step for it, so a turn that ran this showed no run of it (`NO_NETWORK`'s test).
  if (embed.status === 0 && oembed.status === 0) {
    return {
      code: 4,
      out: `X was not reached at all (its embed: ${embed.said}; its oEmbed: ${oembed.said}): this command has no network, which says nothing about the post. ${NO_NETWORK}`,
    };
  }
  return {
    code: 2,
    out: `X's public reader did not give this post${why ? `: "${why}"` : ""} (its embed answered ${embed.said}; its oEmbed answered ${oembed.said}). ` +
      "It may be deleted, private or held back: say that, and ask the person for its words or a screenshot.",
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help")) {
    console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n"));
    return 0;
  }
  if (args.length !== 1 || args[0].startsWith("--") || !/^https?:\/\//i.test(args[0])) {
    console.error("usage: node read_post.mjs LINK   (one http(s) link to a post)");
    return 1;
  }
  const { code, out } = await readPost(args[0]);
  console.log(out);
  return code;
}

const isMain = (() => {
  try { return pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url; } catch { return false; }
})();
if (isMain) process.exitCode = await main();
