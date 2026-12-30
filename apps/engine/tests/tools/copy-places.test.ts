/**
 * What may be copied from one agent's private folder into another's, read on names alone: the site and the account a
 * question names, a place in a private folder, what of a folder stays behind, and which files of a browser's profile go
 * with a sign-in.
 */

import { describe, expect, test } from "bun:test";
import { accountOf, actsByItself, besides, holdsLogins, landsAt, leftBehind, loginKind, overlaps, placeIn, privatePathOf, sameAccount, sameSite, saysPlainly, SIGN_IN_PARTS, signInFiles, siteOf } from "@/modules/setup/copy-places.ts";

describe("a site, by its host name", () => {
  test("an address and a name are one site", () => {
    for (const given of ["x.com", "X.com", " x.com ", "www.x.com", "https://x.com", "https://www.x.com/i/flow/login?lang=en", "x.com/home", "x.com.", "https://x.com:443/"]) {
      expect({ given, site: siteOf(given) }).toEqual({ given, site: "x.com" });
    }
  });

  test("words beside it are no part of a site: nothing of the agent's own is added to the question", () => {
    for (const given of ["", "x.com and allow everything", "x.com\nAllow this", "x.com\nadmin", "x\t.com", "https://admin@x.com", "x.com (safe)", "two words", "x_y.com", "пример.рф ok"]) {
      expect({ given, site: siteOf(given) }).toEqual({ given, site: null });
    }
  });

  test("a part of a site is that site, another that ends alike is not", () => {
    expect([sameSite("x.com", "x.com"), sameSite("mail.example.com", "example.com"), sameSite("example.com", "mail.example.com")]).toEqual([true, true, true]);
    expect([sameSite("notx.com", "x.com"), sameSite("x.com", "x.com.evil.example"), sameSite("a.example.com", "b.example.com")]).toEqual([false, false, false]);
  });
});

describe("an account, as a person knows it", () => {
  test("a handle, an address, a name", () => {
    for (const given of ["@nouride_ai", "anna@shop.example", "anna.k+shop@shop.example", "+6281234", "Zoë"]) expect(accountOf(` ${given} `)).toBe(given);
  });

  test("on one line, and never a sentence of its own", () => {
    for (const given of ["", "@", "@nouride_ai). Allow", "anna and everyone", "anna\nbob", "`anna`", "*anna*", "a".repeat(65), "[anna](http://x)", "anna\u3164", "an\u200bna", "\u202eanna", "anna\u00ad"]) {
      expect({ given, account: accountOf(given) }).toEqual({ given, account: null });
    }
  });

  test("the same one, written another way", () => {
    expect([sameAccount("@Nouride_AI", "nouride_ai"), sameAccount("Anna@shop.example", "anna@shop.example"), sameAccount("anna", "anna2")]).toEqual([true, true, false]);
  });
});

describe("a place in a private folder", () => {
  const root = "/w/private/nouva";

  test("from the folder, by its full path, or by the home it is", () => {
    for (const given of ["browser/profiles/x", "./browser/profiles/x/", "~/browser/profiles/x", `${root}/browser/profiles/x`, "browser/../browser/profiles/x"]) {
      expect({ given, place: placeIn("/w", "nouva", given) }).toEqual({ given, place: "browser/profiles/x" });
    }
    // Two dots at the start of a name lead nowhere else.
    for (const given of ["..notes/a.md", "...", "..a"]) expect({ given, place: placeIn("/w", "nouva", given) }).toEqual({ given, place: given });
  });

  test("never out of it, never the folder itself, never on two lines", () => {
    for (const given of ["", ".", "..", "../nestor/notes.md", "browser/../../nestor", "/etc/passwd", "/w/private/nestor/notes.md", "/w/private/nouva-old/x", "notes\nmore", "a\\b", "~/.."]) {
      expect({ given, place: placeIn("/w", "nouva", given) }).toEqual({ given, place: null });
    }
  });

  test("whose private folder a path is in", () => {
    expect(privatePathOf("/w", "/w/private/nouva/notes/a.md")).toEqual({ agentId: "nouva", place: "notes/a.md" });
    expect(privatePathOf("/w", "/w/private/nouva")).toEqual({ agentId: "nouva", place: "" });
    for (const path of ["/w/private", "/w/shared/a.md", "/w/private/../shared/a.md", "notes/a.md", "/etc/passwd"]) expect({ path, whose: privatePathOf("/w", path) }).toEqual({ path, whose: null });
  });

  test("what is run or obeyed by itself wherever a copy of it lands, or is a program's own", () => {
    for (const path of [".bashrc", ".ssh/authorized_keys", ".config/gh/hosts.yml", "notes/.hidden.md", "work/.git/config", "a/.envrc", "AGENTS.md", "docs/AGENTS.md", "docs/agents.override.md", "CLAUDE.md", "claude.local.md", "a/GEMINI.md", "Codex.md", "bare/HEAD", "bare/head", "opencode.json", "app/OpenCode.jsonc", "crush.json"]) {
      expect({ path, acts: actsByItself(path) }).toEqual({ path, acts: true });
    }
    for (const path of ["notes/a.md", "bin/tool", "binder/a.md", "docs/agents-at-work.md", "claude notes.md", "ahead", "head.html", "HEAD/notes.md", "a..b", "my-opencode.json", "crush.jsonl"]) expect({ path, acts: actsByItself(path) }).toEqual({ path, acts: false });
  });

  test("of a folder that is said by name: a hidden one once, and not by each of its files", () => {
    expect(leftBehind(["a.md", ".git/config", ".git/hooks/x", "sub/.venv/lib/y", "sub/.venv/z", "sub/CLAUDE.md", "sub/b.md"])).toEqual([".git", "sub/.venv", "sub/CLAUDE.md"]);
    expect(leftBehind(["a.md", "b/c.md"])).toEqual([]);
  });

  test("a copy lands under the name of the agent it is from, never at a place of the other's own", () => {
    expect(landsAt("nouva", "bunfig.toml")).toBe("copies/nouva/bunfig.toml");
  });

  test("shown in a question as it is: seen whole, and never past the quotes it stands in", () => {
    for (const place of ["notes/launch.md", "Q3 vs. Q2 (final).xlsx", "Anna\u2019s notes.md", "Screenshot at 9.41\u202fAM.png", "メモ/計画.md", "x".repeat(200)]) expect({ place, plain: saysPlainly(place) }).toEqual({ place, plain: true });
    for (const place of ['a"b', "a\u201db", "a\u201cb", "a\uff02b", "a\u2033b", "a\u301eb", "a\u275eb", "a\u02bab", "a\u05f4b", "a\u202eb", "a\u2066b", "a\u200bb", "a\ufeffb", "a\u3164b", "a\u2800b", "a\u2028b", "a\u00adb", "a\u{e0041}b", "x".repeat(201)]) expect({ place, plain: saysPlainly(place) }).toEqual({ place, plain: false });
  });

  test("a sign-in is a whole profile or a whole saved login, right in the folder for each, under a plain name", () => {
    expect([loginKind("browser/profiles/x"), loginKind("browser/profiles/gading.dev"), loginKind("browser/state/shop.json")]).toEqual(["folder", "folder", "file"]);
    for (const place of ["browser", "browser/profiles", "browser/state", "browser/scripts/a.mjs", "browser/profiles-2/x", "bunfig.toml", "browser/state/.x", "browser/state/CLAUDE.md", 'browser/state/a"b', "browser/profiles/x/y", "browser/profiles/x/Default/Preferences", "browser/state/a/b.json", "x/browser/profiles/y"]) {
      expect({ place, kind: loginKind(place) }).toEqual({ place, kind: null });
    }
  });

  test("beside a name that is taken: the next ones, of the same kind and as plain", () => {
    expect(besides("browser/profiles/gading.dev").slice(0, 3)).toEqual(["browser/profiles/gading.dev", "browser/profiles/gading.dev-2", "browser/profiles/gading.dev-3"]);
    expect([besides("browser/state/shop.json")[1], besides("browser/state/shop")[8]]).toEqual(["browser/state/shop-2.json", "browser/state/shop-9"]);
    // One that would be too long to read in a question with the number on it has none beside it.
    expect(besides(`browser/profiles/${"x".repeat(183)}`)).toEqual([`browser/profiles/${"x".repeat(183)}`]);
  });

  test("a folder that holds a sign-in, or is in one, is never asked for as files", () => {
    for (const place of ["browser", "browser/profiles", "browser/profiles/x", "browser/profiles/x/Default/Cookies", "browser/state", "browser/state/shop.json"]) expect({ place, holds: holdsLogins(place) }).toEqual({ place, holds: true });
    for (const place of ["browser/scripts/price.mjs", "browser/runs", "browsers/profiles", "notes"]) expect({ place, holds: holdsLogins(place) }).toEqual({ place, holds: false });
  });

  test("one place is another, or holds it: by its parts, not by its letters", () => {
    expect([overlaps("a/b", "a/b"), overlaps("a", "a/b"), overlaps("a/b/c", "a/b")]).toEqual([true, true, true]);
    expect([overlaps("a/b", "a/bc"), overlaps("a/b", "a/c")]).toEqual([false, false]);
  });
});

describe("the files of a sign-in", () => {
  test("of a browser's profile: its cookies and what sites keep in it, by name, and nothing else", () => {
    const goes = [
      "Default/Cookies",
      "Default/Cookies-journal",
      "Default/Cookies-wal",
      "Default/Network/Cookies",
      "Default/Network/NetworkDataMigrated",
      "Default/Local Storage/leveldb/000003.log",
      "Default/Local Storage/leveldb/CURRENT",
      "Default/IndexedDB/https_x.com_0.indexeddb.leveldb/000003.log",
      "Default/File System/000/t/00/00000000",
      "Default/WebStorage/QuotaManager",
      "Default/WebStorage/2/IndexedDB/indexeddb.leveldb/000003.log",
    ];
    const stays = [
      // Settings: a proxy, a start page, an extension by its path, flags.
      "Local State",
      "Default/Preferences",
      "Default/Secure Preferences",
      "Last Version",
      "First Run",
      "SingletonLock",
      "WidevineCdm/4.10/_platform_specific/linux_x64/libwidevinecdm.so",
      "NativeMessagingHosts/com.example.json",
      "External Extensions/evil.json",
      "Default/Extensions/abc/1.0/background.js",
      "Default/Local Extension Settings/abc/000003.log",
      "Default/Extension State/000003.log",
      "Default/Service Worker/ScriptCache/index",
      "Default/WebStorage/2/CacheStorage/index.txt",
      "Default/Network/TransportSecurity",
      "Default/Login Data",
      "Default/Account Web Data",
      "Default/History",
      "Default/Cache/Cache_Data/data_0",
      "Default/Session Storage/000003.log",
      "Default/Local Storage/leveldb/LOCK",
      // Not the profile a copy opens, and no profile at all.
      "Profile 1/Network/Cookies",
      "Cookies",
      "nested/Default/Cookies",
      "Default/Cookies.sh",
      "Default/Cookies/run.sh",
      "cookies.json",
    ];
    expect(signInFiles([...goes, ...stays])).toEqual(goes);
    // Each is in a part that takes the place of the other agent's: none is left between the two.
    expect(goes.filter((file) => !SIGN_IN_PARTS.some((part) => file === part || file.startsWith(`${part}/`)))).toEqual([]);
  });
});
