/**
 * What a command printing credentials gives up (`printed.ts`), line by line: every value by its key, a private key
 * whole, then the shapes — and what stays so a person can still debug. `swap` here records each value and says a
 * numbered stand-in, so a test reads which value went and under which key.
 */

import { describe, expect, test } from "bun:test";
import { PrintedCredentials, plainValue, type PrintedKind, swapKeyBlocks } from "../src/printed.ts";

/** The `n`th handle `run` hands out — real handles, since a value that holds one is already swapped. */
const h = (n: number) => `$TMP_SECRET_${n.toString(16).toUpperCase().padStart(12, "0")}`;

/** The output through a fresh filter, fed in pieces of `step` characters, and what it swapped. */
function run(kind: PrintedKind, text: string, step = text.length || 1): { out: string; swapped: Array<[string, string]> } {
  const swapped: Array<[string, string]> = [];
  const swap = (value: string, key: string) => h(swapped.push([key, value]));
  const filter = new PrintedCredentials(kind, swap, (file) => /(^|\/)(\.env|\.vault-token|id_rsa)$/.test(file));
  let out = "";
  for (let at = 0; at < text.length; at += step) out += filter.push(text.slice(at, at + step));
  return { out: out + filter.end(), swapped };
}

const KEY_LINES = ["-----BEGIN OPENSSH PRIVATE KEY-----", "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW", "-----END OPENSSH PRIVATE KEY-----"];
const DOTENV = [
  "# nougate",
  'DB_URL="postgres://postgres:HarborLight2404@192.0.2.10:5432/nougate"',
  "PASSWORD=hunter2",
  "export API_TOKEN='abc def'",
  "PORT=5432",
  "NODE_ENV=production",
  "DEBUG=true",
  "EMPTY=",
  'QUOTED_EMPTY=""',
  "OTHER=${PASSWORD}",
  "  db_password = s3cret  ",
  ...KEY_LINES,
  "",
].join("\n");

describe("a credential file", () => {
  const { out, swapped } = run("file", DOTENV);

  test("every value that is not plainly harmless goes, its key stays", () => {
    expect(out).toContain(`DB_URL="${h(1)}"`);
    expect(out).toContain(`PASSWORD=${h(2)}`);
    expect(out).toContain(`export API_TOKEN='${h(3)}'`);
    expect(out).toContain(`  db_password = ${h(4)}  `);
    expect(swapped.slice(0, 4)).toEqual([
      ["DB_URL", "postgres://postgres:HarborLight2404@192.0.2.10:5432/nougate"],
      ["PASSWORD", "hunter2"],
      ["API_TOKEN", "abc def"],
      ["db_password", "s3cret"],
    ]);
    for (const value of ["HarborLight2404", "hunter2", "abc def", "s3cret"]) expect(out).not.toContain(value);
  });

  test("a number, a yes, an environment word, an empty value and a reference stay, so debugging works", () => {
    for (const line of ["PORT=5432", "NODE_ENV=production", "DEBUG=true", "EMPTY=", 'QUOTED_EMPTY=""', "OTHER=${PASSWORD}", "# nougate"]) {
      expect(out).toContain(`${line}\n`);
    }
  });

  test("a private key goes whole, as one value, with its own lines", () => {
    expect(swapped.at(-1)).toEqual(["private key", KEY_LINES.join("\n")]);
    expect(out).toContain(`${h(5)}\n`);
    expect(out).not.toContain("BEGIN OPENSSH");
    expect(out.endsWith(`${h(5)}\n`)).toBe(true);
  });

  test("streamed a few characters at a time — a line and a key block split across pieces — it comes out the same", () => {
    for (const step of [1, 7, 64]) expect(run("file", DOTENV, step)).toEqual({ out, swapped });
  });

  test("a JSON login file: each string value by its key; numbers and nesting stay", () => {
    const json = '{\n  "type": "service_account",\n  "port": 5432,\n  "client_secret": "GOCSPX-abc",\n  "nested": {\n  "private_key": "-----BEGIN PRIVATE KEY-----\\nMIIEvQ\\n-----END PRIVATE KEY-----\\n"\n  }\n}\n';
    const { out: shown, swapped: taken } = run("file", json);
    expect(shown).toContain(`"type": "${h(1)}"`);
    expect(shown).toContain('"port": 5432');
    expect(shown).toContain(`"client_secret": "${h(2)}"`);
    expect(shown).toContain('"nested": {');
    // The key inside a JSON string goes as one value, its `\n`s read as the newlines they are — and once, not twice.
    expect(taken[2]).toEqual(["private key", "-----BEGIN PRIVATE KEY-----\nMIIEvQ\n-----END PRIVATE KEY-----"]);
    expect(taken).toHaveLength(3);
  });

  test(".npmrc, .netrc and .pgpass, by their own shapes", () => {
    expect(run("file", "//registry.npmjs.org/:_authToken=npm_abcdef\n").out).toBe(`//registry.npmjs.org/:_authToken=${h(1)}\n`);
    expect(run("file", "machine api.github.com login gading password ghp_secret123\n").out).toBe(`machine api.github.com login gading password ${h(1)}\n`);
    const pg = run("file", "192.0.2.10:5432:nougate:postgres:Harbor:With:Colon\n");
    expect(pg.out).toBe(`192.0.2.10:5432:nougate:postgres:${h(1)}\n`);
    expect(pg.swapped[0]![1]).toBe("Harbor:With:Colon");
  });

  test("a YAML file: `key: value`, not a URL's scheme or a block opener", () => {
    const { out: yaml } = run("file", "database:\n  password: hunter2\n  url: https://example.com\nlist: |\n");
    expect(yaml).toBe(`database:\n  password: ${h(1)}\n  url: ${h(2)}\nlist: |\n`);
    expect(run("file", "see https://example.com/docs\n").out).toBe("see https://example.com/docs\n");
  });

  test("behind what a program puts before a line: its number, its file, how it changed, that it ran, who wrote it; and coloured", () => {
    const { out, swapped } = run(
      "file",
      "     5\texport DOOR='hunter2'\n4-DOOR=hunter2\n12:DOOR=hunter2\napp/.env:5: export DOOR='hunter2'\n-DOOR=hunter2\n+export DOOR=hunter2\n> DOOR=hunter2\n++ export DOOR=hunter2\n^4f3a9c1d (Mira Lind 2026-03-02 09:14:07 +0000 5) export DOOR='hunter2'\n\u001b[31m-DO\u001b[1mOR\u001b[m=hunter2\n",
    );
    expect(out).toBe(
      `     5\texport DOOR='${h(1)}'\n4-DOOR=${h(2)}\n12:DOOR=${h(3)}\napp/.env:5: export DOOR='${h(4)}'\n-DOOR=${h(5)}\n+export DOOR=${h(6)}\n> DOOR=${h(7)}\n++ export DOOR=${h(8)}\n^4f3a9c1d (Mira Lind 2026-03-02 09:14:07 +0000 5) export DOOR='${h(9)}'\n-DOOR=${h(10)}\n`,
    );
    expect(new Set(swapped.map(([, value]) => value))).toEqual(new Set(["hunter2"]));
  });

  test("and there only what a shell sets, or what the key says is a credential: any file's lines are numbered so", () => {
    const other = '12:kind: Secret\n     7\t  name = "garden"\n3-  ports: ["8000:8000"]\n--color=always\n2026-03-02 09:14:07 level: info\n';
    expect(run("file", other)).toMatchObject({ out: other, swapped: [] });
    expect(run("file", '9:  password: hunter2\n     3\t  api_token = "k-123"\n').out).toBe(`9:  password: ${h(1)}\n     3\t  api_token = "${h(2)}"\n`);
    expect(run("script", "3: DOOR=open\n4: API_KEY=k-123\n").out).toBe(`3: DOOR=open\n4: API_KEY=${h(1)}\n`);
  });

  test("a certificate's base64 padding is not a key set to `=`", () => {
    expect(run("file", "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA==\n").swapped).toEqual([]);
  });
});

describe("however a line is written", () => {
  test("a value is taken without the blanks and the carriage return after it, and with one inside it", () => {
    expect(run("file", "PASSWORD=hunter2 \t\r\nPORT=5432\r\n")).toEqual({ out: `PASSWORD=${h(1)} \t\r\nPORT=5432\r\n`, swapped: [["PASSWORD", "hunter2"]] });
    expect(run("file", "TOKEN: first\rsecond\n")).toEqual({ out: `TOKEN: ${h(1)}\n`, swapped: [["TOKEN", "first\rsecond"]] });
  });

  test("a line of blanks and a text of key openings are gone through once", () => {
    const began = performance.now();
    // Each blank was tried as the end of the value: three seconds for this one line, with the daemon standing still.
    expect(run("file", `PASSWORD=a${" ".repeat(60_000)}b`).swapped).toEqual([["PASSWORD", `a${" ".repeat(60_000)}b`]]);
    const openings = "-----BEGIN PRIVATE KEY-----\n".repeat(40_000);
    expect(swapKeyBlocks(openings, () => "")).toBe(openings);
    expect(performance.now() - began).toBeLessThan(1_500);
  });

  test("a key's first line alone holds back no more than a key takes, each time", () => {
    const seen: number[] = [];
    const filter = new PrintedCredentials("file", (value) => `<${seen.push(value.length)}>`);
    // `head -1 id_rsa; yes`: every line after it was kept in memory for a last one that never came, 900 MB in three seconds.
    const after = "a line of what was printed next\n".repeat(50_000);
    const out = filter.push(`${KEY_LINES[0]}\n${after}${KEY_LINES[0]}\n${after}`) + filter.end();
    expect(out.startsWith("<1>\na line of what was printed next\n")).toBe(true);
    expect(out).toContain("\n<2>\na line of what was printed next\n");
    expect(seen.map((length) => Math.round(length / 1024))).toEqual([64, 64]);
    expect(out.length).toBeGreaterThan(2 * after.length - 150_000);
  });

  test("each key block goes by itself, and one that never ends stays for whoever reads on", () => {
    const block = KEY_LINES.join("\n");
    const seen: string[] = [];
    const out = swapKeyBlocks(`${KEY_LINES.at(-1)}\na\n${block}\nb ${block} c\n${KEY_LINES[0]}\nMIIE`, (one) => `<${seen.push(one)}>`);
    expect(out).toBe(`${KEY_LINES.at(-1)}\na\n<1>\nb <2> c\n${KEY_LINES[0]}\nMIIE`);
    expect(seen).toEqual([block, block]);
  });
});

describe("a search", () => {
  const found = (text: string) => {
    const swapped: [string, string][] = [];
    const filter = new PrintedCredentials("search", (value, key) => `${h(swapped.push([key, value]))}`, (file) => /(^|\/)(\.env|\.vault-token|id_rsa)$/.test(file));
    return { out: filter.push(text) + filter.end(), swapped };
  };

  test("a line it found in a credential file is that file's, however it is numbered, and the lines beside it", () => {
    expect(found("app/.env:DOOR=hunter2\n.env:3:DOOR=hunter2\n./.env:3:5:DOOR=hunter2\n.env-4-export GATE='two words'\n").out).toBe(
      `app/.env:DOOR=${h(1)}\n.env:3:DOOR=${h(2)}\n./.env:3:5:DOOR=${h(3)}\n.env-4-export GATE='${h(4)}'\n`,
    );
    expect(found(".env:1:PORT=8080\n.env:2:NODE_ENV=production\n.env:3:# a comment that is longer than sixteen\n.env:4\n").swapped).toEqual([]);
    expect(found(".env:7:HOOK_AT https://nova:Kx7-pear@192.0.2.10/a\n").swapped.map(([, value]) => value)).toEqual(["Kx7-pear"]);
  });

  test("a token kept bare goes, and so does each line of a key, with nothing after it swallowed", () => {
    const { out, swapped } = found(`.vault-token:hvs.CAESIJ4k2Zq9xW2v\nid_rsa:1:${KEY_LINES[0]}\nid_rsa:2:${KEY_LINES[1]}\nsrc/a.ts:1:after it\n`);
    expect(out).toBe(`.vault-token:${h(1)}\nid_rsa:1:${KEY_LINES[0]}\nid_rsa:2:${h(2)}\nsrc/a.ts:1:after it\n`);
    expect(swapped.map(([, value]) => value)).toEqual(["hvs.CAESIJ4k2Zq9xW2v", KEY_LINES[1]!]);
  });

  test("whatever the folders on the way are called, and however the name ends: with a NUL, or before the line beside a found one", () => {
    expect(found("./my app/.env:3:DOOR=hunter2\napp/(auth)/.env:DOOR=hunter2\n./it's here/.env-4-export GATE='two words'\na=b, c/id_rsa:2:" + KEY_LINES[1] + "\n").out).toBe(
      `./my app/.env:3:DOOR=${h(1)}\napp/(auth)/.env:DOOR=${h(2)}\n./it's here/.env-4-export GATE='${h(3)}'\na=b, c/id_rsa:2:${h(4)}\n`,
    );
    expect(found("app/.env\0DOOR=hunter2\na: b/.env\0" + "4:DOOR=hunter2\napp/.env:  4:\tDOOR=hunter2\nmy-3-app/.env-4-DOOR=hunter2\napp/.env-export GATE='two words'\n").out).toBe(
      `app/.env\0DOOR=${h(1)}\na: b/.env\0` + `4:DOOR=${h(2)}\napp/.env:  4:\tDOOR=${h(3)}\nmy-3-app/.env-4-DOOR=${h(4)}\napp/.env-export GATE='${h(5)}'\n`,
    );
  });

  test("and a line of text or code that only goes on like one stays: a volume, a sentence, a file with a longer name", () => {
    const other = "      - ./app/.env:/srv/garden/app/.env\nsee config/.env: the door is open\n.env-example:3:DOOR=fill-this-in\nid_rsa-notes.md:12:where-the-keys-are-kept\nid_rsa-where-the-keys-are-kept\n";
    expect(found(other)).toEqual({ out: other, swapped: [] });
  });

  test("with colours in it, which stay on every other line", () => {
    const [name, on, off] = ["\u001b[35m\u001b[K", "\u001b[01;31m\u001b[K", "\u001b[m\u001b[K"];
    expect(found(`${name}app/.env${off}\u001b[36m:${off}3\u001b[36m:${off}DO${on}OR${off}=hun${on}ter${off}2\n`)).toEqual({ out: `app/.env:3:DOOR=${h(1)}\n`, swapped: [["DOOR", "hunter2"]] });
    const other = `${name}src/a.ts${off}:3:const ${on}door${off} = "hunter2"\n${name}app/.env${off}:4:PORT=${on}80${off}80\n`;
    expect(found(other)).toEqual({ out: other, swapped: [] });
  });

  test("everything else it prints stays: other files, and code that speaks of an env", () => {
    const other = 'src/a.ts:12:  title: "hunter2",\npackage.json-3-  "name": "a-garden",\nconst AT = import.meta.env.AT || "https://192.0.2.10/a";\nKEY=value\n-----BEGIN PRIVATE KEY-----\n--\n';
    expect(found(other)).toEqual({ out: other, swapped: [] });
  });
});

describe("an environment dump", () => {
  test("`env` / `printenv`: KEY=value lines, read as a file's", () => {
    const { out, swapped } = run("env", "HOME=/root\nPATH=/usr/bin:/bin\nSHLVL=1\nAPP_HOME=/srv/app\nAPI_KEY=k-123\n");
    // What the shell sets for itself stays — a handle for HOME would mask every path under it — and everything else goes.
    expect(out).toBe(`HOME=/root\nPATH=/usr/bin:/bin\nSHLVL=1\nAPP_HOME=${h(1)}\nAPI_KEY=${h(2)}\n`);
    expect(swapped.map(([key]) => key)).toEqual(["APP_HOME", "API_KEY"]);
  });

  test("`docker inspect`: each `KEY=value` of the Env list; ids and other strings stay", () => {
    const inspect = '[\n  {\n    "Id": "4f3a9c",\n    "Config": {\n      "Env": [\n        "DB_PASSWORD=hunter2",\n        "PORT=80"\n      ]\n    }\n  }\n]\n';
    const { out, swapped } = run("docker-inspect", inspect);
    expect(out).toContain(`"DB_PASSWORD=${h(1)}"`);
    expect(out).toContain('"PORT=80"');
    expect(out).toContain('"Id": "4f3a9c"');
    expect(swapped).toEqual([["DB_PASSWORD", "hunter2"]]);
  });
});

describe("a Kubernetes Secret", () => {
  test("YAML: the values under data and stringData, nothing else — and the copy in the annotation", () => {
    const yaml = [
      "apiVersion: v1",
      "data:",
      "  password: aHVudGVyMg==",
      "  username: YWRtaW4=",
      "kind: Secret",
      "metadata:",
      "  annotations:",
      '    kubectl.kubernetes.io/last-applied-configuration: |',
      '      {"apiVersion":"v1","data":{"password":"aHVudGVyMg=="},"kind":"Secret"}',
      "  name: db",
      "stringData:",
      "  token: plain-token",
      "type: Opaque",
      "",
    ].join("\n");
    const { out, swapped } = run("kube-secret", yaml);
    expect(out).toContain(`  password: ${h(1)}\n  username: ${h(2)}\nkind: Secret\n`);
    expect(out).toContain(`{"apiVersion":"v1","data":{"password":"${h(3)}"},"kind":"Secret"}`);
    expect(out).toContain("  name: db\n");
    expect(out).toContain(`  token: ${h(4)}\ntype: Opaque\n`);
    expect(swapped.map(([, value]) => value)).toEqual(["aHVudGVyMg==", "YWRtaW4=", "aHVudGVyMg==", "plain-token"]);
  });

  test("JSON: the values inside the data object", () => {
    const json = '{\n    "apiVersion": "v1",\n    "data": {\n        "password": "aHVudGVyMg=="\n    },\n    "kind": "Secret"\n}\n';
    const { out, swapped } = run("kube-secret", json);
    expect(out).toContain(`"password": "${h(1)}"`);
    expect(out).toContain('"kind": "Secret"');
    expect(swapped).toHaveLength(1);
  });
});

describe("a template, and the shapes", () => {
  test("`.env.example` keeps its placeholders; only what has a secret's shape goes", () => {
    const { out, swapped } = run("template", "API_KEY=your-key-here\nDB_URL=postgres://user:pass2024x@db:5432/app\n");
    expect(out).toContain("API_KEY=your-key-here\n");
    expect(out).toContain(`DB_URL=postgres://user:${h(1)}@db:5432/app\n`);
    expect(swapped).toEqual([["a password in a URL", "pass2024x"]]);
  });

  test("a URL's password goes whatever its shape, on a line that is no assignment", () => {
    const { out } = run("env", "connecting to postgres://postgres:HarborLight2404@192.0.2.10:5432/nougate\n");
    expect(out).toBe(`connecting to postgres://postgres:${h(1)}@192.0.2.10:5432/nougate\n`);
  });
});

describe("plainValue", () => {
  test("what stays, and what does not", () => {
    for (const value of ["", "5432", "-1", "true", "OFF", "production", "warning", "${HOME}", "$HOME", "[REDACTED:TOKEN]", "$TMP_SECRET_0123456789AB", "=="]) expect(plainValue(value)).toBe(true);
    for (const value of ["hunter2", "abc", "1.5", "prod", "postgres://u:p@h/db", "null"]) expect(plainValue(value)).toBe(false);
  });
});

// A script that used a credential file printed the Google Doc it fetched: every string of it was held, and the agent's
// own replies came out masked where they said "Minggu 2–4".
describe("what a script that uses a credential file prints", () => {
  test("gives up only the values under a credential's key, and what the shapes find", () => {
    const doc = '{"title": "Proposal", "content": "Minggu 2–4: analisis kebutuhan", "access_token": "ya29.a0AfB_byC9xQ2", "refresh_token": "1//0gLm3Xz9"}\nPJ: Seluruh anggota\nDB_PASSWORD=hunter2\n';
    const { out, swapped } = run("script", doc);
    expect(out).toContain('"content": "Minggu 2–4: analisis kebutuhan"');
    expect(out).toContain('"title": "Proposal"');
    expect(out).toContain("PJ: Seluruh anggota");
    expect(swapped.map(([key]) => key)).toEqual(["access_token", "refresh_token", "DB_PASSWORD"]);
  });

  test("a file it prints is still read whole: every value goes", () => {
    expect(run("file", 'PJ: Seluruh anggota\n').swapped.map(([key]) => key)).toEqual(["PJ"]);
  });
});
